// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./MAXAdmin.sol";

contract MAXReferral is MAXAdmin {
    // 绑定关系
    mapping(address => address) public parent; // 用户 => 上级
    mapping(address => address[]) public children; // 用户 => 直推列表
    mapping(address => bool) public hasParent; // 是否已绑定上级
    
    // 授权调用者
    mapping(address => bool) public authorizedCaller; // 授权的外部合约地址
    
    // 团队业绩
    mapping(address => uint256) public personalPerformance; // 个人业绩（按入金100%计算）
    // 双区系统：用于计算小区业绩（小区业绩 = min(左区业绩, 右区业绩)）
    mapping(address => uint256) public leftTeamPerformance; // 左区业绩（第一个子节点及其下级）
    mapping(address => uint256) public rightTeamPerformance; // 右区业绩（其他子节点及其下级）
    
    // 等级定义
    enum Level { NONE, M1, M2, M3, M4, M5 }
    mapping(address => Level) public userLevel;
    
    // 等级奖励比例
    uint256[6] public levelRewardRates = [0, 6, 5, 4, 3, 2]; // NONE, M1-M5 对应百分比
    
    // 等级升级条件（单位：USDT，18位小数）
    uint256[6] public levelThresholds = [
        0,           // NONE
        3000e18,     // M1: 3千U
        10000e18,    // M2: 1万U
        50000e18,    // M3: 5万U
        200000e18,   // M4: 20万U
        1000000e18   // M5: 100万U
    ];
    
    // 事件
    event BindSuccess(address indexed inviter, address indexed invitee);
    event PerformanceUpdated(address indexed user, uint256 amount, bool isAdd);
    event LevelUpgraded(address indexed user, Level oldLevel, Level newLevel);
    
    constructor(address _projectWallet) MAXAdmin(_projectWallet) {
        authorizedCaller[owner] = true;
    }
    
    // 设置授权调用者
    function setAuthorizedCaller(address caller, bool authorized) external onlyOwner {
        authorizedCaller[caller] = authorized;
    }
    
    // 绑定关系（通过代币转账触发，首次转账0.001个币即绑定）
    function bind(address inviter, address invitee) external {
        require(inviter != address(0), "MAXReferral: inviter is zero");
        require(invitee != address(0), "MAXReferral: invitee is zero");
        require(inviter != invitee, "MAXReferral: cannot bind self");
        require(!hasParent[invitee], "MAXReferral: already has parent");
        // 允许token合约调用
        require(msg.sender == address(this) || msg.sender == owner || msg.sender == tx.origin, "MAXReferral: unauthorized");
        
        parent[invitee] = inviter;
        children[inviter].push(invitee);
        hasParent[invitee] = true;
        
        emit BindSuccess(inviter, invitee);
    }
    
    // 更新业绩（入金时调用）
    function addPerformance(address user, uint256 amount) public {
        require(msg.sender == owner || authorizedCaller[msg.sender], "MAXReferral: unauthorized");
        require(user != address(0), "MAXReferral: zero address");
        
        personalPerformance[user] += amount;
        
        // 更新上级团队业绩
        address current = parent[user];
        address prev = user;
        uint256 depth = 0;
        
        while (current != address(0) && depth < 20) { // 限制深度防止gas溢出
            // 判断子节点属于哪个区（用于计算小区业绩）
            // 规则：第一个子节点为左区，其他子节点为右区
            // 小区业绩 = min(左区业绩, 右区业绩)，用于等级升级判断
            address[] memory directChildren = children[current];
            bool isLeft = false;
            for (uint i = 0; i < directChildren.length; i++) {
                if (directChildren[i] == prev) {
                    isLeft = (i == 0); // 第一个子节点为左区，其他为右区
                    break;
                }
            }
            
            if (isLeft) {
                leftTeamPerformance[current] += amount;
            } else {
                rightTeamPerformance[current] += amount;
            }
            
            prev = current;
            current = parent[current];
            depth++;
        }
        
        emit PerformanceUpdated(user, amount, true);
        
        // 检查并升级等级
        _checkAndUpgradeLevel(user);
    }
    
    // 减少业绩（移除LP时调用）
    function subtractPerformance(address user, uint256 amount) public {
        require(msg.sender == owner || authorizedCaller[msg.sender], "MAXReferral: unauthorized");
        require(user != address(0), "MAXReferral: zero address");
        
        if (personalPerformance[user] > amount) {
            personalPerformance[user] -= amount;
        } else {
            personalPerformance[user] = 0;
        }
        
        // 更新上级团队业绩
        address current = parent[user];
        address prev = user;
        uint256 depth = 0;
        
        while (current != address(0) && depth < 20) {
            // 判断子节点属于哪个区（用于计算小区业绩）
            // 规则：第一个子节点为左区，其他子节点为右区
            // 小区业绩 = min(左区业绩, 右区业绩)，用于等级升级判断
            address[] memory directChildren = children[current];
            bool isLeft = false;
            for (uint i = 0; i < directChildren.length; i++) {
                if (directChildren[i] == prev) {
                    isLeft = (i == 0); // 第一个子节点为左区，其他为右区
                    break;
                }
            }
            
            if (isLeft) {
                if (leftTeamPerformance[current] > amount) {
                    leftTeamPerformance[current] -= amount;
                } else {
                    leftTeamPerformance[current] = 0;
                }
            } else {
                if (rightTeamPerformance[current] > amount) {
                    rightTeamPerformance[current] -= amount;
                } else {
                    rightTeamPerformance[current] = 0;
                }
            }
            
            prev = current;
            current = parent[current];
            depth++;
        }
        
        emit PerformanceUpdated(user, amount, false);
        
        // 检查并降级
        _checkAndDowngradeLevel(user);
    }
    
    // 检查并升级等级
    function _checkAndUpgradeLevel(address user) internal {
        Level currentLevel = userLevel[user];
        uint256 minTeamPerformance = leftTeamPerformance[user] < rightTeamPerformance[user] 
            ? leftTeamPerformance[user] 
            : rightTeamPerformance[user];
        
        Level newLevel = currentLevel;
        for (uint i = 5; i >= 1; i--) {
            if (minTeamPerformance >= levelThresholds[i]) {
                newLevel = Level(i);
                break;
            }
        }
        
        if (newLevel > currentLevel) {
            Level oldLevel = currentLevel;
            userLevel[user] = newLevel;
            emit LevelUpgraded(user, oldLevel, newLevel);
        }
    }
    
    // 检查并降级
    function _checkAndDowngradeLevel(address user) internal {
        Level currentLevel = userLevel[user];
        if (currentLevel == Level.NONE) return;
        
        uint256 minTeamPerformance = leftTeamPerformance[user] < rightTeamPerformance[user] 
            ? leftTeamPerformance[user] 
            : rightTeamPerformance[user];
        
        Level newLevel = Level.NONE;
        for (uint i = 5; i >= 1; i--) {
            if (minTeamPerformance >= levelThresholds[i]) {
                newLevel = Level(i);
                break;
            }
        }
        
        if (newLevel < currentLevel) {
            Level oldLevel = currentLevel;
            userLevel[user] = newLevel;
            emit LevelUpgraded(user, oldLevel, newLevel);
        }
    }
    
    // 获取直推用户数量
    function getChildrenCount(address user) external view returns (uint256) {
        return children[user].length;
    }
    
    // 获取直推用户列表
    function getChildren(address user) external view returns (address[] memory) {
        return children[user];
    }
    
    // 获取小区业绩
    function getMinTeamPerformance(address user) external view returns (uint256) {
        return leftTeamPerformance[user] < rightTeamPerformance[user] 
            ? leftTeamPerformance[user] 
            : rightTeamPerformance[user];
    }
}

