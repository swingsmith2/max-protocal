// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IMAXNFT {
    function balanceOf(address owner) external view returns (uint256);
    function ownerOf(uint256 tokenId) external view returns (address);
    function totalSupply() external view returns (uint256);
    function userNFTs(address holder) external view returns (uint256[] memory);
    
    function getClaimableAmount(address holder) external view returns (uint256);
    function triggerRelease(address holder) external;
    function distributeReward(uint256 amount) external;
}

