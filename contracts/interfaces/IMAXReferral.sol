// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IMAXReferral {
    enum Level { NONE, M1, M2, M3, M4, M5 }
    
    function parent(address user) external view returns (address);
    function hasParent(address user) external view returns (bool);
    function getChildren(address user) external view returns (address[] memory);
    function getChildrenCount(address user) external view returns (uint256);
    function personalPerformance(address user) external view returns (uint256);
    function leftTeamPerformance(address user) external view returns (uint256);
    function rightTeamPerformance(address user) external view returns (uint256);
    function userLevel(address user) external view returns (Level);
    function getMinTeamPerformance(address user) external view returns (uint256);
    
    function bind(address inviter, address invitee) external;
    function addPerformance(address user, uint256 amount) external;
    function subtractPerformance(address user, uint256 amount) external;
    function setAuthorizedCaller(address caller, bool authorized) external;
}

