// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IMAXToken {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function burn(uint256 amount) external;
    function burnFrom(address account, uint256 amount) external;
    
    function pair() external view returns (address);
    function isInternalContract(address account) external view returns (bool);
}

