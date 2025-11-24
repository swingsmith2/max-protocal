// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./interfaces/IMAXToken.sol";
import "./interfaces/IMAXNFT.sol";
import "./interfaces/IMAXLiquidityVault.sol";
import "./interfaces/IMAXStake.sol";
import "./interfaces/IMAXReferral.sol";

contract MAXExplorerView {
    IMAXToken public token;
    IMAXNFT public nft;
    IMAXLiquidityVault public vault;
    IMAXStake public stake;
    IMAXReferral public referral;
    
    struct AccountInfo {
        uint256 lpAmount; // LP数量
        address parent; // 上级地址
        address[] children; // 直推用户列表
        uint256 pendingMiningReward; // 待领取挖矿收益
        uint256 pendingStakeReward; // 待领取质押奖励
        uint256 stakedAmount; // 质押数量
        uint256 nftCount; // NFT持有数量
        uint256 claimableNFTToken; // NFT可释放代币数量
        uint256 personalPerformance; // 个人业绩
        IMAXReferral.Level level; // 等级
        uint256 minTeamPerformance; // 小区业绩
    }
    
    constructor(
        address _token,
        address _nft,
        address _vault,
        address _stake,
        address _referral
    ) {
        token = IMAXToken(_token);
        nft = IMAXNFT(_nft);
        vault = IMAXLiquidityVault(_vault);
        stake = IMAXStake(_stake);
        referral = IMAXReferral(_referral);
    }
    
    // 查询账户完整信息
    function getAccountInfo(address user) external view returns (AccountInfo memory info) {
        info.lpAmount = vault.lpShares(user);
        info.parent = referral.parent(user);
        info.children = referral.getChildren(user);
        info.pendingMiningReward = vault.getPendingMiningReward(user);
        info.pendingStakeReward = stake.getPendingReward(user);
        info.stakedAmount = stake.stakedAmount(user);
        info.nftCount = nft.balanceOf(user);
        info.claimableNFTToken = nft.getClaimableAmount(user);
        info.personalPerformance = referral.personalPerformance(user);
        info.level = referral.userLevel(user);
        info.minTeamPerformance = referral.getMinTeamPerformance(user);
    }
    
    // 查询LP数量
    function getLPAmount(address user) external view returns (uint256) {
        return vault.lpShares(user);
    }
    
    // 查询上级
    function getParent(address user) external view returns (address) {
        return referral.parent(user);
    }
    
    // 查询直推用户
    function getChildren(address user) external view returns (address[] memory) {
        return referral.getChildren(user);
    }
    
    // 查询直推用户数量
    function getChildrenCount(address user) external view returns (uint256) {
        return referral.getChildrenCount(user);
    }
    
    // 查询未领取挖矿收益
    function getPendingMiningReward(address user) external view returns (uint256) {
        return vault.getPendingMiningReward(user);
    }
    
    // 查询未领取质押奖励
    function getPendingStakeReward(address user) external view returns (uint256) {
        return stake.getPendingReward(user);
    }
    
    // 查询质押数量
    function getStakedAmount(address user) external view returns (uint256) {
        return stake.stakedAmount(user);
    }
    
    // 查询NFT持有数量
    function getNFTCount(address user) external view returns (uint256) {
        return nft.balanceOf(user);
    }
    
    // 查询NFT可释放代币数量
    function getClaimableNFTToken(address user) external view returns (uint256) {
        return nft.getClaimableAmount(user);
    }
    
    // 查询个人业绩
    function getPersonalPerformance(address user) external view returns (uint256) {
        return referral.personalPerformance(user);
    }
    
    // 查询等级
    function getUserLevel(address user) external view returns (IMAXReferral.Level) {
        return referral.userLevel(user);
    }
    
    // 查询小区业绩
    function getMinTeamPerformance(address user) external view returns (uint256) {
        return referral.getMinTeamPerformance(user);
    }
    
    // 查询团队业绩（返回小区业绩和大区业绩，单位：USDT，6位小数）
    function getTeamPerformance(address user) external view returns (uint256 min, uint256 max) {
        return (referral.getMinTeamPerformance(user), referral.getMaxTeamPerformance(user));
    }
}

