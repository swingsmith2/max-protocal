// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IMAXLiquidityVault {
    function lpShares(address user) external view returns (uint256);
    function totalLPShares() external view returns (uint256);
    function getPendingMiningReward(address user) external view returns (uint256);
}

