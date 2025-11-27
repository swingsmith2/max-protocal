// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./MAXAdmin.sol";
import "./interfaces/IMAXToken.sol";

contract MAXNFT is ERC721Enumerable, MAXAdmin {
    using SafeERC20 for IERC20;
    
    IMAXToken public token;
    IERC20 public usdt;
    
    uint256 public constant MAX_SUPPLY = 210; // 210张NFT
    uint256 public constant PRICE = 1000e18; // 1000 USDT
    uint256 public constant RELEASE_PER_NFT = 5000e18; // 每张NFT 5000枚MAX代币
    uint256 public constant RELEASE_MONTHS = 10; // 10个月释放完
    uint256 public constant RELEASE_INTERVAL = 30 days; // 每30天释放一次
    uint256 public constant RELEASE_RATE = 10; // 每月释放10%
    
    // NFT信息
    struct NFTInfo {
        uint256 mintTime; // 铸造时间
        uint8 claimedEpochs; // 已释放的期数（0-10）
    }
    
    mapping(uint256 => NFTInfo) public nftInfo;
    
    // 用户持有的NFT列表
    mapping(address => uint256[]) public userNFTs;
    mapping(uint256 => uint256) private _userNFTIndex;
    
    // 待分配的代币池（来自滑点和入金）
    uint256 public pendingTokenReward;
    
    // 授权调用者（允许调用 distributeReward）
    mapping(address => bool) public authorizedCaller;
    
    // 事件
    event NFTMinted(address indexed to, uint256 indexed tokenId, uint256 amount);
    event TokenReleased(address indexed holder, uint256 amount, uint256 epochs);
    event RewardDistributed(address indexed holder, uint256 amount);
    event AuthorizedCallerUpdated(address indexed caller, bool authorized);
    
    // 初始化标志
    bool private _initialized;
    
    constructor(
        address _projectWallet
    ) ERC721("MAX NFT", "MAXNFT") MAXAdmin(_projectWallet) {
    }
    
    // 初始化设置（部署后调用）
    function initialize(
        address _token,
        address _usdt,
        address[] calldata _authorizedCallers
    ) external onlyOwner {
        require(!_initialized, "MAXNFT: already initialized");
        require(_token != address(0), "MAXNFT: zero token address");
        require(_usdt != address(0), "MAXNFT: zero usdt address");
        
        token = IMAXToken(_token);
        usdt = IERC20(_usdt);
        authorizedCaller[owner] = true; // owner 默认授权
        
        // 设置授权调用者
        for (uint i = 0; i < _authorizedCallers.length; i++) {
            require(_authorizedCallers[i] != address(0), "MAXNFT: zero address");
            authorizedCaller[_authorizedCallers[i]] = true;
        }
        
        _initialized = true;
    }
    
    // 设置授权调用者
    function setAuthorizedCaller(address caller, bool authorized) external onlyOwner {
        authorizedCaller[caller] = authorized;
        emit AuthorizedCallerUpdated(caller, authorized);
    }
    
    // 购买NFT
    function buy(uint256 amount) external {
        require(amount > 0, "MAXNFT: amount must be greater than 0");
        require(totalSupply() + amount <= MAX_SUPPLY, "MAXNFT: exceeds max supply");
        
        uint256 totalPrice = PRICE * amount;
        usdt.safeTransferFrom(msg.sender, address(this), totalPrice);
        
        // 铸造NFT
        for (uint256 i = 0; i < amount; i++) {
            uint256 tokenId = totalSupply() + 1;
            _safeMint(msg.sender, tokenId);
            
            nftInfo[tokenId] = NFTInfo({
                mintTime: block.timestamp,
                claimedEpochs: 0
            });
            
            _addNFTToUser(msg.sender, tokenId);
            
            emit NFTMinted(msg.sender, tokenId, PRICE);
        }
        
        // 将USDT转到项目方地址
        usdt.safeTransfer(projectWallet, totalPrice);
    }
    
    // 触发释放（通过交易、转账代币、转账NFT等方式触发）
    function triggerRelease(address holder) public {
        uint256[] memory nfts = userNFTs[holder];
        require(nfts.length > 0, "MAXNFT: no NFTs");
        
        uint256 totalRelease = 0;
        uint256 totalEpochsClaimed = 0;
        
        for (uint256 i = 0; i < nfts.length; i++) {
            uint256 tokenId = nfts[i];
            NFTInfo storage info = nftInfo[tokenId];
            
            // 计算可以释放的期数
            uint256 elapsed = block.timestamp - info.mintTime;
            uint256 availableEpochs = elapsed / RELEASE_INTERVAL;
            
            if (availableEpochs > RELEASE_MONTHS) {
                availableEpochs = RELEASE_MONTHS;
            }
            
            uint8 epochsToClaim = uint8(availableEpochs) - info.claimedEpochs;
            
            if (epochsToClaim > 0) {
                // 计算释放数量
                uint256 releaseAmount = (RELEASE_PER_NFT * RELEASE_RATE / 100) * epochsToClaim;
                totalRelease += releaseAmount;
                totalEpochsClaimed += epochsToClaim;
                
                info.claimedEpochs += epochsToClaim;
            }
        }
        
        if (totalRelease > 0) {
            // 从合约余额中释放
            require(token.balanceOf(address(this)) >= totalRelease, "MAXNFT: insufficient balance");
            token.transfer(holder, totalRelease);
            
            emit TokenReleased(holder, totalRelease, totalEpochsClaimed);
        }
    }
    
    // 分配奖励（来自滑点和入金）
    function distributeReward(uint256 amount) external {
        require(
            msg.sender == address(token) || 
            msg.sender == owner || 
            authorizedCaller[msg.sender],
            "MAXNFT: unauthorized"
        );
        
        // 按NFT持有数量加权分配
        uint256 totalNFTs = totalSupply();
        if (totalNFTs == 0) {
            // 如果没有NFT，奖励转到项目方
            if (amount > 0 && token.balanceOf(address(this)) >= amount) {
                token.transfer(projectWallet, amount);
            }
            return;
        }
        
        // 收集所有持有者及其NFT数量
        address[] memory holders = new address[](totalNFTs);
        uint256 uniqueHolders = 0;
        
        // 遍历所有NFT，统计每个持有者的NFT数量
        for (uint256 i = 1; i <= totalNFTs; i++) {
            address holder = ownerOf(i);
            if (holder != address(0)) {
                // 检查是否已记录
                bool found = false;
                for (uint256 j = 0; j < uniqueHolders; j++) {
                    if (holders[j] == holder) {
                        found = true;
                        break;
                    }
                }
                if (!found) {
                    holders[uniqueHolders] = holder;
                    uniqueHolders++;
                }
            }
        }
        
        // 计算总NFT数量（用于加权）
        uint256 totalWeight = 0;
        uint256[] memory weights = new uint256[](uniqueHolders);
        for (uint256 i = 0; i < uniqueHolders; i++) {
            uint256 nftCount = balanceOf(holders[i]);
            weights[i] = nftCount;
            totalWeight += nftCount;
        }
        
        if (totalWeight == 0) return;
        
        // 按权重分配
        uint256 distributed = 0;
        for (uint256 i = 0; i < uniqueHolders; i++) {
            uint256 holderReward = (amount * weights[i]) / totalWeight;
            if (holderReward > 0 && token.balanceOf(address(this)) >= holderReward) {
                token.transfer(holders[i], holderReward);
                distributed += holderReward;
                emit RewardDistributed(holders[i], holderReward);
            }
        }
        
        // 剩余转到项目方（由于整数除法可能有余数）
        uint256 remaining = amount - distributed;
        if (remaining > 0 && token.balanceOf(address(this)) >= remaining) {
            token.transfer(projectWallet, remaining);
        }
    }
    
    // 查询用户可释放的代币数量
    function getClaimableAmount(address holder) external view returns (uint256) {
        uint256[] memory nfts = userNFTs[holder];
        if (nfts.length == 0) return 0;
        
        uint256 totalRelease = 0;
        
        for (uint256 i = 0; i < nfts.length; i++) {
            uint256 tokenId = nfts[i];
            NFTInfo memory info = nftInfo[tokenId];
            
            uint256 elapsed = block.timestamp - info.mintTime;
            uint256 availableEpochs = elapsed / RELEASE_INTERVAL;
            
            if (availableEpochs > RELEASE_MONTHS) {
                availableEpochs = RELEASE_MONTHS;
            }
            
            uint8 epochsToClaim = uint8(availableEpochs) - info.claimedEpochs;
            
            if (epochsToClaim > 0) {
                uint256 releaseAmount = (RELEASE_PER_NFT * RELEASE_RATE / 100) * epochsToClaim;
                totalRelease += releaseAmount;
            }
        }
        
        return totalRelease;
    }
    
    // 重写transfer，触发释放
    function _update(address to, uint256 tokenId, address auth) internal virtual override returns (address) {
        address from = super._update(to, tokenId, auth);
        
        if (from != address(0) && to != address(0)) {
            // 触发原持有者释放
            triggerRelease(from);
            
            // 更新用户NFT列表
            _removeNFTFromUser(from, tokenId);
            _addNFTToUser(to, tokenId);
        }
        
        return from;
    }
    
    function _addNFTToUser(address user, uint256 tokenId) internal {
        uint256 existingIndex = _userNFTIndex[tokenId];
        if (userNFTs[user].length > 0 && existingIndex < userNFTs[user].length && userNFTs[user][existingIndex] == tokenId) {
            return;
        }
        
        uint256 index = userNFTs[user].length;
        _userNFTIndex[tokenId] = index;
        userNFTs[user].push(tokenId);
    }
    
    function _removeNFTFromUser(address user, uint256 tokenId) internal {
        uint256 length = userNFTs[user].length;
        require(length > 0, "MAXNFT: empty NFT list");
        uint256 index = _userNFTIndex[tokenId];
        require(index < length && userNFTs[user][index] == tokenId, "MAXNFT: token not tracked");
        
        uint256 lastTokenId = userNFTs[user][length - 1];
        userNFTs[user][index] = lastTokenId;
        _userNFTIndex[lastTokenId] = index;
        userNFTs[user].pop();
        delete _userNFTIndex[tokenId];
    }
}

