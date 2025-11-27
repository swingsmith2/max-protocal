// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "./MAXAdmin.sol";
import "./interfaces/IMAXReferral.sol";
import "./interfaces/IMAXNFT.sol";
import "./interfaces/IMAXStake.sol";
import "./interfaces/IPancakePair.sol";

contract MAXToken is ERC20, MAXAdmin {
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;
    
    IMAXReferral public referral;
    address public pair; // PancakeSwap pair地址
    address public router; // PancakeSwap router地址
    address public nftContract; // NFT合约地址
    address public liquidityVault; // 流动性池合约地址
    address public stakeContract; // 质押合约地址
    
    // 白名单（合约内部地址可以买入）
    mapping(address => bool) public isInternalContract;
    
    // 绑定金额（0.001个币）
    uint256 public constant BIND_AMOUNT = 1e15; // 0.001 * 1e18
    
    // 总供应量（2100万）
    uint256 public constant TOTAL_SUPPLY = 21_000_000 * 10**18;
    
    // 是否已初始化供应量
    bool private _minted;
    
    // 事件
    event PairSet(address indexed pair);
    event SellFeeDistributed(uint256 burnAmount, uint256 nftReward, uint256 stakeReward);
    event InternalContractUpdated(address indexed contractAddr, bool isInternal);
    event InitialMint(address indexed to, uint256 amount);
    
    // 初始化标志
    bool private _initialized;
    
    constructor(
        address _projectWallet
    ) ERC20("MAX Token", "MAX") MAXAdmin(_projectWallet) {
        // 设置内部合约白名单
        isInternalContract[address(this)] = true;
        isInternalContract[msg.sender] = true;
        isInternalContract[_projectWallet] = true;
    }
    
    // 初始化设置（部署后调用）
    function initialize(
        address _router,
        address _pair,
        address _referral,
        address _nftContract,
        address _liquidityVault,
        address _stakeContract,
        address _projectWallet
    ) external onlyOwner {
        require(!_initialized, "MAXToken: already initialized");
        require(_router != address(0), "MAXToken: zero router address");
        require(_pair != address(0), "MAXToken: zero pair address");
        require(_referral != address(0), "MAXToken: zero referral address");
        require(_nftContract != address(0), "MAXToken: zero nft contract address");
        require(_liquidityVault != address(0), "MAXToken: zero liquidity vault address");
        require(_stakeContract != address(0), "MAXToken: zero stake contract address");
        require(_projectWallet != address(0), "MAXToken: zero project wallet address");
        
        router = _router;
        pair = _pair;
        referral = IMAXReferral(_referral);
        nftContract = _nftContract;
        liquidityVault = _liquidityVault;
        stakeContract = _stakeContract;
        
        // 设置内部合约白名单
        isInternalContract[_liquidityVault] = true;
        isInternalContract[_nftContract] = true;
        isInternalContract[stakeContract] = true;
        isInternalContract[router] = true;
        isInternalContract[pair] = true;
        
        // 初始铸造代币
        _minted = true;
        _initialized = true;
        
        // 105万给NFT私募
        uint256 nftAmount = 1_050_000 * 10**18;
        // 1995万给项目方
        uint256 projectAmount = 19_950_000 * 10**18;
        
        // 铸造代币
        _mint(_nftContract, nftAmount);
        _mint(_projectWallet, projectAmount);
        
        emit InitialMint(_nftContract, nftAmount);
        emit InitialMint(_projectWallet, projectAmount);
        emit PairSet(_pair);
    }
    
    // 设置内部合约
    function setInternalContract(address contractAddr, bool isInternal) external onlyOwner {
        isInternalContract[contractAddr] = isInternal;
        emit InternalContractUpdated(contractAddr, isInternal);
    }
    
    // 重写transfer，实现只能卖不能买的逻辑和绑定关系
    function _update(address from, address to, uint256 amount) internal override {
        // 检测是否是买入（从pair买入代币）
        if (from == pair && !isInternalContract[to]) {
            // 如果不是内部合约，禁止买入
            revert("MAXToken: buying is not allowed");
        }
        
        // 检测是否是首次转账绑定关系
        if (from != address(0) && to != address(0) && amount == BIND_AMOUNT && address(referral) != address(0)) {
            // 检查to是否已有上级
            if (!referral.hasParent(to) && referral.parent(to) == address(0)) {
                // 绑定关系：from是上级，to是下级
                // 需要通过owner调用或修改referral合约允许token合约调用
                try referral.bind(from, to) {} catch {}
            }
        }
        
        // 检测是否是卖出（向pair卖出代币）
        if (to == pair && !isInternalContract[from]) {
            // 收取10%滑点
            uint256 fee = amount * 10 / 100;
            uint256 transferAmount = amount - fee;
            
            // 分配滑点
            _distributeSellFee(from, fee);
            
            // 转账剩余金额
            super._update(from, to, transferAmount);
        } else {
            // 正常转账
            super._update(from, to, amount);
        }
    }
    
    // 分配卖出滑点（fee 是原始金额的 10%）
    function _distributeSellFee(address from, uint256 fee) internal {
        // 5%打黑洞销毁（fee 的 50%，即原始金额的 5%）
        uint256 burnAmount = fee * 5 / 10;
        super._update(from, DEAD, burnAmount);
        
        // 3%给NFT用户分（fee 的 30%，即原始金额的 3%）
        uint256 nftReward = fee * 3 / 10;
        if (nftReward > 0 && nftContract != address(0)) {
            super._update(from, nftContract, nftReward);
            // 调用NFT合约分配方法
            IMAXNFT(nftContract).distributeReward(nftReward);
        }
        
        // 2%给质押用户分（fee 的 20%，即原始金额的 2%）
        uint256 stakeReward = fee * 2 / 10;
        if (stakeReward > 0 && stakeContract != address(0)) {
            super._update(from, stakeContract, stakeReward);
            // 调用质押合约分配方法
            IMAXStake(stakeContract).addReward(stakeReward, "SELL_FEE");
        }
        
        emit SellFeeDistributed(burnAmount, nftReward, stakeReward);
    }
    
    // 销毁代币
    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }
    
    // 批量销毁
    function burnFrom(address account, uint256 amount) external {
        _spendAllowance(account, msg.sender, amount);
        _burn(account, amount);
    }
    
}

