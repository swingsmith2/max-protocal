// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./MAXAdmin.sol";
import "./interfaces/ILevelChangeHook.sol";

contract MAXReferral is MAXAdmin {
    // 绑定关系
    mapping(address => address) public parent; // 用户 => 上级
    mapping(address => address[]) public children; // 用户 => 直推列表
    mapping(address => bool) public hasParent; // 是否已绑定上级
    
    // 授权调用者
    mapping(address => bool) public authorizedCaller; // 授权的外部合约地址
    
    // 团队业绩（单位：USDT，6位小数）
    mapping(address => uint256) public personalPerformance; // 个人业绩（按入金100%计算，6位小数）
    // 双区系统：找出所有直推中业绩最大的作为大区，其他直推业绩总和为小区
    // 每个直推的业绩 = 直推个人业绩 + 直推的下级业绩（递归）
    // 存储每个直推的团队业绩（包括直推自己和其所有下级的总业绩）
    mapping(address => mapping(address => uint256)) public directChildTeamPerformance; // 上级 => 直推 => 团队业绩（直推个人+下级）
    
    // 等级定义
    enum Level { NONE, M1, M2, M3, M4, M5 }
    mapping(address => Level) public userLevel;
    
    // 等级奖励比例
    uint256[6] public levelRewardRates = [0, 6, 5, 4, 3, 2]; // NONE, M1-M5 对应百分比
    
    // 等级升级条件（单位：USDT，6位小数）
    uint256[6] public levelThresholds = [
        0,           // NONE
        3000e18,      // M1: 3千U
        10000e18,     // M2: 1万U
        50000e18,     // M3: 5万U
        200000e18,    // M4: 20万U
        1000000e18    // M5: 100万U
    ];
    
    // 事件
    event BindSuccess(address indexed inviter, address indexed invitee);
    event PerformanceUpdated(address indexed user, uint256 amount, bool isAdd);
    event LevelUpgraded(address indexed user, Level oldLevel, Level newLevel);
    event Initialized(address[] authorizedCallers);
    event AuthorizedCallerUpdated(address indexed caller, bool authorized);
    event LevelChangeHookUpdated(address indexed hook);
    
    bool private _initialized;
    address public levelChangeHook;
    
    constructor(address _projectWallet) MAXAdmin(_projectWallet) {
        authorizedCaller[owner] = true;
    }
    
    // 初始化设置（部署后调用）
    function initialize(address[] calldata _authorizedCallers, address _levelChangeHook) external onlyOwner {
        require(!_initialized, "MAXReferral: already initialized");
        
        // 设置授权调用者
        for (uint i = 0; i < _authorizedCallers.length; i++) {
            require(_authorizedCallers[i] != address(0), "MAXReferral: zero address");
            authorizedCaller[_authorizedCallers[i]] = true;
        }
        
        if (_levelChangeHook != address(0)) {
            levelChangeHook = _levelChangeHook;
            emit LevelChangeHookUpdated(_levelChangeHook);
        }
        
        _initialized = true;
        emit Initialized(_authorizedCallers);
    }
    
    // 设置授权调用者（用于后续添加或移除）
    function setAuthorizedCaller(address caller, bool authorized) external onlyOwner {
        authorizedCaller[caller] = authorized;
        emit AuthorizedCallerUpdated(caller, authorized);
    }
    
    function setLevelChangeHook(address hook) external onlyOwner {
        levelChangeHook = hook;
        emit LevelChangeHookUpdated(hook);
    }
    
    function _notifyLevelChange(address user, Level oldLevel, Level newLevel) internal {
        if (levelChangeHook != address(0) && oldLevel != newLevel) {
            try ILevelChangeHook(levelChangeHook).onLevelChange(user, uint8(oldLevel), uint8(newLevel)) {} catch {}
        }
    }
    
    // 绑定关系（通过代币转账触发，首次转账0.001个币即绑定）
    function bind(address inviter, address invitee) external {
        require(inviter != address(0), "MAXReferral: inviter is zero");
        require(invitee != address(0), "MAXReferral: invitee is zero");
        require(inviter != invitee, "MAXReferral: cannot bind self");
        require(!hasParent[invitee], "MAXReferral: already has parent");
        // 只允许owner或授权的合约调用（如MAXToken）
        require(msg.sender == owner || authorizedCaller[msg.sender], "MAXReferral: unauthorized");
        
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
            // 更新当前用户的直推（prev）的团队业绩
            // 如果 prev 是 current 的直推，则更新 directChildTeamPerformance[current][prev]
            address[] memory directChildren = children[current];
            for (uint i = 0; i < directChildren.length; i++) {
                if (directChildren[i] == prev) {
                    // prev 是 current 的直推，更新该直推的团队业绩
                    directChildTeamPerformance[current][prev] += amount;
                    break;
                }
            }
            
            prev = current;
            current = parent[current];
            depth++;
        }
        
        emit PerformanceUpdated(user, amount, true);
        
        // 检查并升级等级（需要检查所有上级）
        address checkUser = user;
        depth = 0;
        while (checkUser != address(0) && depth < 20) {
            _checkAndUpgradeLevel(checkUser);
            checkUser = parent[checkUser];
            depth++;
        }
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
            // 更新当前用户的直推（prev）的团队业绩
            address[] memory directChildren = children[current];
            for (uint i = 0; i < directChildren.length; i++) {
                if (directChildren[i] == prev) {
                    // prev 是 current 的直推，减少该直推的团队业绩
                    if (directChildTeamPerformance[current][prev] > amount) {
                        directChildTeamPerformance[current][prev] -= amount;
                    } else {
                        directChildTeamPerformance[current][prev] = 0;
                    }
                    break;
                }
            }
            
            prev = current;
            current = parent[current];
            depth++;
        }
        
        emit PerformanceUpdated(user, amount, false);
        
        // 检查并降级（需要检查所有上级）
        address checkUser = user;
        depth = 0;
        while (checkUser != address(0) && depth < 20) {
            _checkAndDowngradeLevel(checkUser);
            checkUser = parent[checkUser];
            depth++;
        }
    }
    
    // 计算小区业绩：找出所有直推中业绩最大的作为大区，其他直推业绩总和为小区
    // 每个直推的业绩 = 直推个人业绩 + 直推的下级业绩（递归）
    function _calculateMinTeamPerformance(address user) internal view returns (uint256) {
        address[] memory directChildren = children[user];
        
        if (directChildren.length == 0) {
            return 0; // 没有直推，小区业绩为0
        }
        
        // 计算所有直推的团队业绩（包括直推自己和其下级）
        uint256 totalPerformance = 0;
        uint256 maxPerformance = 0;
        
        for (uint i = 0; i < directChildren.length; i++) {
            address child = directChildren[i];
            // 直推的团队业绩 = 直推个人业绩 + 直推的团队业绩（递归，包括所有下级）
            uint256 childTeamPerf = personalPerformance[child] + directChildTeamPerformance[user][child];
            totalPerformance += childTeamPerf;
            
            if (childTeamPerf > maxPerformance) {
                maxPerformance = childTeamPerf;
            }
        }
        
        // 小区业绩 = 所有直推业绩总和 - 最大业绩
        if (totalPerformance > maxPerformance) {
            return totalPerformance - maxPerformance;
        } else {
            return 0;
        }
    }
    
    // 检查并升级等级
    function _checkAndUpgradeLevel(address user) internal {
        Level currentLevel = userLevel[user];
        uint256 minTeamPerformance = _calculateMinTeamPerformance(user);
        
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
            _notifyLevelChange(user, oldLevel, newLevel);
        }
    }
    
    // 检查并降级
    function _checkAndDowngradeLevel(address user) internal {
        Level currentLevel = userLevel[user];
        if (currentLevel == Level.NONE) return;
        
        uint256 minTeamPerformance = _calculateMinTeamPerformance(user);
        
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
            _notifyLevelChange(user, oldLevel, newLevel);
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
    // 规则：找出所有直推中业绩最大的作为大区，其他直推业绩总和为小区
    // 每个直推的业绩 = 直推个人业绩 + 直推的下级业绩（递归）
    function getMinTeamPerformance(address user) external view returns (uint256) {
        return _calculateMinTeamPerformance(user);
    }
    
    // 获取大区业绩（所有直推中业绩最大的）
    function getMaxTeamPerformance(address user) external view returns (uint256) {
        address[] memory directChildren = children[user];
        
        if (directChildren.length == 0) {
            return 0;
        }
        
        uint256 maxPerformance = 0;
        for (uint i = 0; i < directChildren.length; i++) {
            address child = directChildren[i];
            uint256 childTeamPerf = personalPerformance[child] + directChildTeamPerformance[user][child];
            if (childTeamPerf > maxPerformance) {
                maxPerformance = childTeamPerf;
            }
        }
        
        return maxPerformance;
    }
    
    // 获取指定直推的团队业绩
    function getDirectChildTeamPerformance(address user, address child) external view returns (uint256) {
        return directChildTeamPerformance[user][child];
    }
}

