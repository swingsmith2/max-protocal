# MAX协议智能合约

## 合约文件结构

### 核心合约
1. **MAXAdmin.sol** - 管理员和配置管理合约
   - 管理owner、项目方地址
   - 管理各种开关（如入金开关）

2. **MAXReferral.sol** - 推荐关系管理合约
   - 管理上下级绑定关系
   - 管理团队业绩和等级系统（M1-M5）
   - 处理业绩增加/减少

3. **MAXToken.sol** - 代币合约
   - ERC20代币，总量2100万
   - 只能卖不能买（合约入金除外）
   - 卖出时收取10%滑点（5%销毁，3%NFT分红，2%质押奖励）
   - 首次转账0.001个币绑定推荐关系

4. **MAXNFT.sol** - NFT合约
   - 210张NFT，每张1000 USDT
   - 每张NFT每月释放10%代币（5000枚MAX，10个月释放完）
   - 接收滑点和入金的代币奖励，按NFT持有数量加权分配

5. **MAXLiquidityVault.sol** - 流动性池管理合约
   - 处理入金（50%组LP，5%NFT，12%销毁，8%直推，5%间推，20%等级奖励）
   - 管理合约内LP（可移除，获得100%U，MAX销毁）
   - 每日抽底池3%（1.5%销毁，1.2%挖矿，0.3%质押）
   - 挖矿收益按LP数量加权分配

6. **MAXStake.sol** - 质押合约
   - 质押MAX代币
   - 接收滑点和抽底池的奖励，按质押数量加权分配
   - 支持领取奖励或直接加仓质押

7. **MAXExplorerView.sol** - 区块浏览器查询接口
   - 提供完整的账户信息查询功能

### 接口文件
- **interfaces/IPancakeRouter.sol** - PancakeSwap路由接口
- **interfaces/IPancakeFactory.sol** - PancakeSwap工厂接口
- **interfaces/IPancakePair.sol** - PancakeSwap交易对接口

## 部署顺序

1. 部署 **MAXAdmin**（传入项目方地址）
2. 部署 **MAXReferral**（传入项目方地址）
3. 部署 **MAXToken**（传入项目方地址、PancakeSwap Router地址）
4. 部署 **MAXNFT**（传入项目方地址、MAXToken地址、USDT地址）
5. 部署 **MAXStake**（传入项目方地址、MAXToken地址、MAXLiquidityVault地址）
6. 部署 **MAXLiquidityVault**（传入项目方地址、MAXToken地址、MAXReferral地址、MAXNFT地址、MAXStake地址、USDT地址、Router地址、Pair地址）
7. 部署 **MAXExplorerView**（传入所有合约地址）
8. 调用 **MAXToken.initialize()** 设置所有合约地址
9. 初始化代币分配：
   - 105万给NFT合约（私募）
   - 1995万给项目方地址（建池子使用）

## 关键功能说明

### 绑定关系
- 通过代币首次转账0.001个币绑定上下级关系
- 如果下级已绑定，不会再次绑定

### 入金流程
1. 用户调用 `MAXLiquidityVault.deposit(amountUSDT)`
2. 需要先授权USDT给合约
3. 分配逻辑：
   - 50%添加LP（锁在合约内）
   - 5%购买MAX给NFT用户分
   - 12%购买MAX打黑洞销毁
   - 8%购买MAX给直推上级
   - 5%购买MAX给间推上级
   - 20%购买MAX给等级奖励（M1-M5均分）

### 卖出限制
- 只能卖不能买（合约内部地址除外）
- 卖出时自动收取10%滑点并分配

### NFT私募
- 调用 `MAXNFT.buy(amount)` 购买
- 需要先授权USDT
- 每张NFT每月释放10%代币（5000枚，10个月）

### 挖矿机制
- 每日0点后第一个触发的人执行结算
- 抽取池子3%，分配挖矿产出和质押奖励
- 用户需要手动调用 `claimMining()` 领取

### 质押机制
- 调用 `MAXStake.stake(amount)` 质押
- 或直接给合约转账MAX代币（自动质押）
- 调用 `claim()` 领取奖励
- 调用 `claimAndStake()` 领取并加仓

## 注意事项

1. 所有合约部署后需要正确初始化
2. 需要设置正确的PancakeSwap地址（BSC链）
3. 黑洞地址使用：`0x000000000000000000000000000000000000dEaD`
4. 入金开关默认关闭，需要管理员开启
5. 合约内的LP移除会销毁对应数量的MAX代币
6. NFT代币释放需要触发（交易、转账等）

