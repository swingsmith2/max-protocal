# 质押奖励分配机制说明

## 核心概念

### 1. `accRewardPerShare`（累积每份额奖励）

这是一个全局变量，记录**每个质押份额应得的累积奖励**。

**计算公式：**
```solidity
accRewardPerShare += (新增奖励 * 1e18) / 总质押数量
```

**示例：**
- 总质押：1000 MAX
- 新增奖励：100 MAX
- `accRewardPerShare` 增加：`(100 * 1e18) / 1000 = 0.1e18`

### 2. `userRewardDebt`（用户奖励债务）

**这不是真正的债务！** 而是一个**记账标记**，记录用户已经"结算"过的奖励份额。

**含义：**
- 记录用户当前质押数量对应的"已结算奖励份额"
- 用于计算用户的新增奖励

**计算公式：**
```solidity
userRewardDebt = 用户质押数量 * accRewardPerShare / 1e18
```

### 3. 奖励计算逻辑

**用户应得的总奖励：**
```solidity
总应得奖励 = 用户质押数量 * accRewardPerShare / 1e18
```

**用户的新增奖励（待领取）：**
```solidity
新增奖励 = 总应得奖励 - userRewardDebt
```

## 工作流程示例

### 场景1：用户首次质押

1. **初始状态：**
   - `accRewardPerShare = 0`
   - 用户质押：100 MAX
   - `userRewardDebt = 100 * 0 / 1e18 = 0`

2. **有奖励进入：**
   - 总质押：1000 MAX（包括用户的100）
   - 新增奖励：100 MAX
   - `accRewardPerShare += (100 * 1e18) / 1000 = 0.1e18`

3. **用户领取奖励：**
   - 总应得：`100 * 0.1e18 / 1e18 = 10 MAX`
   - 新增奖励：`10 - 0 = 10 MAX`
   - 更新 `userRewardDebt = 10`（标记已结算）
   - 用户获得：10 MAX

### 场景2：用户加仓质押

1. **当前状态：**
   - `accRewardPerShare = 0.1e18`
   - 用户已质押：100 MAX
   - `userRewardDebt = 10`（已结算过）

2. **用户加仓 50 MAX：**
   - 先更新奖励（领取之前的10 MAX）
   - 质押数量变为：150 MAX
   - 更新 `userRewardDebt = 150 * 0.1e18 / 1e18 = 15`
   - 标记：新增的50 MAX对应的5 MAX奖励已结算

3. **又有新奖励进入：**
   - 新增奖励：200 MAX
   - 总质押：1500 MAX
   - `accRewardPerShare += (200 * 1e18) / 1500 = 0.1333...e18`

4. **用户再次领取：**
   - 总应得：`150 * 0.2333e18 / 1e18 = 35 MAX`
   - 新增奖励：`35 - 15 = 20 MAX`
   - 用户获得：20 MAX

## 为什么叫"债务"（Debt）？

这个术语来自 DeFi 协议（如 MasterChef），虽然叫"债务"，但实际上是：

1. **记账标记**：记录用户已经结算过的奖励份额
2. **防止重复计算**：确保奖励不会被重复分配
3. **公平分配**：每个质押份额都能获得对应时间段的奖励

## 关键点

1. **不是真正的债务**：用户不需要偿还任何东西
2. **只是记账**：用于计算用户的新增奖励
3. **每次操作都更新**：质押、取回、领取时都会更新
4. **公平分配**：确保奖励按质押份额和时间公平分配

## 代码逻辑

```solidity
// 更新用户奖励
function _updateReward(address user) internal {
    if (stakedAmount[user] > 0) {
        // 计算总应得奖励
        uint256 totalReward = (stakedAmount[user] * accRewardPerShare) / 1e18;
        
        // 计算新增奖励（总应得 - 已结算）
        uint256 pending = totalReward - userRewardDebt[user];
        
        if (pending > 0) {
            pendingReward[user] += pending;
        }
    }
}

// 质押时更新债务
function stake(uint256 amount) external {
    _updateReward(msg.sender);  // 先结算之前的奖励
    
    stakedAmount[msg.sender] += amount;
    
    // 更新债务：标记当前质押数量对应的奖励已结算
    userRewardDebt[msg.sender] = (stakedAmount[msg.sender] * accRewardPerShare) / 1e18;
}
```

## 总结

`userRewardDebt` 是一个**记账机制**，用于：
- 记录用户已结算的奖励份额
- 计算用户的新增奖励
- 确保奖励公平分配，不重复计算

虽然叫"债务"，但用户不需要偿还，这只是 DeFi 协议中的标准术语。

