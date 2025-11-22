// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./MAXAdmin.sol";
import "./interfaces/IMAXToken.sol";
import "./interfaces/IMAXLiquidityVault.sol";

contract MAXStake is MAXAdmin {
    using SafeERC20 for IERC20;
    
    IMAXToken public token;
    IMAXLiquidityVault public liquidityVault;
    
    // 初始化标志（用于解决循环依赖）
    bool private _liquidityVaultInitialized;
    
    // 质押信息
    mapping(address => uint256) public stakedAmount; // 用户质押数量
    uint256 public totalStaked; // 总质押数量
    
    // 奖励信息（累积奖励池）
    uint256 public totalRewardPool; // 总奖励池（来自滑点和抽底池）
    uint256 public accRewardPerShare; // 累积每份额奖励
    
    // 用户奖励信息
    // userRewardDebt: 用户已结算的奖励份额（用于计算新增奖励，不是真正的债务）
    // 计算公式：userRewardDebt = 用户质押数量 * accRewardPerShare / 1e18
    // 新增奖励 = (用户质押数量 * accRewardPerShare / 1e18) - userRewardDebt
    mapping(address => uint256) public userRewardDebt;
    mapping(address => uint256) public pendingReward; // 待领取奖励
    
    // 事件
    event Staked(address indexed user, uint256 amount);
    event Unstaked(address indexed user, uint256 amount);
    event RewardClaimed(address indexed user, uint256 amount);
    event RewardAdded(uint256 amount, string source);
    
    constructor(
        address _projectWallet,
        address _token,
        address _liquidityVault
    ) MAXAdmin(_projectWallet) {
        token = IMAXToken(_token);
        // 如果传入零地址，稍后通过 initializeLiquidityVault 设置
        if (_liquidityVault != address(0)) {
            liquidityVault = IMAXLiquidityVault(_liquidityVault);
            _liquidityVaultInitialized = true;
        }
    }
    
    /**
     * @dev 初始化流动性池地址（解决循环依赖）
     * 只能调用一次，只能由 owner 调用
     * @param _liquidityVault 流动性池地址
     */
    function initializeLiquidityVault(address _liquidityVault) external onlyOwner {
        require(_liquidityVault != address(0), "MAXStake: zero address");
        require(!_liquidityVaultInitialized, "MAXStake: already initialized");
        require(address(liquidityVault) == address(0), "MAXStake: already set");
        
        liquidityVault = IMAXLiquidityVault(_liquidityVault);
        _liquidityVaultInitialized = true;
    }
    
    // 质押MAX代币
    function stake(uint256 amount) external {
        require(amount > 0, "MAXStake: amount must be greater than 0");
        
        // 更新奖励
        _updateReward(msg.sender);
        
        // 转账代币
        token.transferFrom(msg.sender, address(this), amount);
        
        // 更新质押信息
        stakedAmount[msg.sender] += amount;
        totalStaked += amount;
        
        // 更新奖励债务
        userRewardDebt[msg.sender] = (stakedAmount[msg.sender] * accRewardPerShare) / 1e18;
        
        emit Staked(msg.sender, amount);
    }
    
    // 通过转账质押（如果给合约转账能质押）
    function _handleTransfer(address from, uint256 amount) internal {
        if (from != address(0) && amount > 0) {
            _updateReward(from);
            
            stakedAmount[from] += amount;
            totalStaked += amount;
            
            userRewardDebt[from] = (stakedAmount[from] * accRewardPerShare) / 1e18;
            
            emit Staked(from, amount);
        }
    }
    
    // 取回质押
    function unstake(uint256 amount) external {
        require(stakedAmount[msg.sender] >= amount, "MAXStake: insufficient staked");
        
        // 更新奖励
        _updateReward(msg.sender);
        
        // 更新质押信息
        stakedAmount[msg.sender] -= amount;
        totalStaked -= amount;
        
        // 更新奖励债务
        userRewardDebt[msg.sender] = (stakedAmount[msg.sender] * accRewardPerShare) / 1e18;
        
        // 转账代币
        token.transfer(msg.sender, amount);
        
        emit Unstaked(msg.sender, amount);
    }
    
    // 领取奖励
    function claim() external {
        _updateReward(msg.sender);
        
        uint256 reward = pendingReward[msg.sender];
        if (reward > 0) {
            pendingReward[msg.sender] = 0;
            token.transfer(msg.sender, reward);
            emit RewardClaimed(msg.sender, reward);
        }
    }
    
    // 领取并加仓质押
    function claimAndStake() external {
        _updateReward(msg.sender);
        
        uint256 reward = pendingReward[msg.sender];
        if (reward > 0) {
            pendingReward[msg.sender] = 0;
            
            // 直接加仓质押
            stakedAmount[msg.sender] += reward;
            totalStaked += reward;
            
            userRewardDebt[msg.sender] = (stakedAmount[msg.sender] * accRewardPerShare) / 1e18;
            
            emit Staked(msg.sender, reward);
            emit RewardClaimed(msg.sender, reward);
        }
    }
    
    // 更新奖励（来自滑点和抽底池）
    function addReward(uint256 amount, string memory source) external {
        require(
            msg.sender == address(token) || 
            msg.sender == address(liquidityVault) || 
            msg.sender == owner,
            "MAXStake: unauthorized"
        );
        
        if (totalStaked > 0) {
            accRewardPerShare += (amount * 1e18) / totalStaked;
        }
        
        totalRewardPool += amount;
        emit RewardAdded(amount, source);
    }
    
    // 更新用户奖励
    function _updateReward(address user) internal {
        if (stakedAmount[user] > 0) {
            uint256 pending = (stakedAmount[user] * accRewardPerShare) / 1e18 - userRewardDebt[user];
            if (pending > 0) {
                pendingReward[user] += pending;
            }
        }
    }
    
    // 触发更新奖励（通过交易、转账等触发）
    function triggerUpdate() external {
        _updateReward(msg.sender);
    }
    
    // 查询待领取奖励
    function getPendingReward(address user) external view returns (uint256) {
        if (stakedAmount[user] == 0) {
            return pendingReward[user];
        }
        
        uint256 currentReward = (stakedAmount[user] * accRewardPerShare) / 1e18 - userRewardDebt[user];
        return pendingReward[user] + currentReward;
    }
}

