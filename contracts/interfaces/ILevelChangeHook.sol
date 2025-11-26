// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface ILevelChangeHook {
    function onLevelChange(address user, uint8 oldLevel, uint8 newLevel) external;
}

