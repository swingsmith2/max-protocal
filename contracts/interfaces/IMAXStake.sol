// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IMAXStake {
    function stakedAmount(address user) external view returns (uint256);
    function totalStaked() external view returns (uint256);
    function getPendingReward(address user) external view returns (uint256);
    
    function addReward(uint256 amount, string memory source) external;
}

