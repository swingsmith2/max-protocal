# 部署脚本说明

本目录包含 MAX 协议合约的部署和管理脚本。

## 脚本列表

### 1. deploy.ts - 主部署脚本
完整部署所有合约并完成初始化。

**使用方法:**
```bash
# 设置环境变量
export PRIVATE_KEY=your_private_key
export PROJECT_WALLET=your_project_wallet_address

# 部署到测试网
npx hardhat run scripts/deploy.ts --network bscTestnet

# 部署到主网
npx hardhat run scripts/deploy.ts --network bsc
```

**功能:**
- 部署所有核心合约（MAXReferral, MAXToken, MAXNFT, MAXStake, MAXLiquidityVault, MAXExplorerView）
- 创建 PancakeSwap Pair（如果不存在）
- 初始化合约关联
- 设置授权调用者
- 分配代币（105万给NFT，1995万给项目方）
- 开启入金开关
- 保存部署信息到 `deployments/` 目录

**环境变量:**
- `PRIVATE_KEY`: 部署账户私钥
- `PROJECT_WALLET`: 项目方钱包地址（可选，默认使用部署账户）
- `DEPLOY_MOCK_USDT`: 设置为 `true` 时部署 Mock USDT（用于测试）
- `USDT_ADDRESS`: 自定义 USDT 地址（如果设置了，会使用此地址而不是配置中的地址）

**Mock USDT 说明:**
- 在 `hardhat` 本地网络，默认会自动部署 Mock USDT
- 在测试网/主网，需要设置 `DEPLOY_MOCK_USDT=true` 才会部署
- Mock USDT 会自动铸造 10 亿 USDT 给部署者
- Mock USDT 提供 `mint()` 函数，任何人都可以铸造（仅用于测试）

### 2. addInitialLiquidity.ts - 添加初始流动性
为 PancakeSwap 添加初始流动性以创建交易对。

**使用方法:**
```bash
# 设置环境变量
export TOKEN_ADDRESS=0x...  # MAX Token 地址
export USDT_ADDRESS=0x...  # USDT 地址（如果使用 Mock USDT，需要设置）
export USDT_AMOUNT=100000   # USDT 数量（可选，默认10万）
export TOKEN_AMOUNT=1000000 # MAX 数量（可选，默认100万）

# 或使用命令行参数
npx hardhat run scripts/addInitialLiquidity.ts --network bscTestnet \
  -- 0xTokenAddress 0xUSDTAddress 100000 1000000
```

**功能:**
- 授权 USDT 和 MAX Token
- 添加流动性到 PancakeSwap
- 输出 Pair 地址

**注意:**
- 需要确保账户有足够的 USDT 和 MAX Token
- 添加流动性后会自动创建 Pair

### 3. verify.ts - 验证合约配置
验证已部署合约的配置是否正确。

**使用方法:**
```bash
# 设置环境变量
export TOKEN_ADDRESS=0x...
export REFERRAL_ADDRESS=0x...
export NFT_ADDRESS=0x...
export STAKE_ADDRESS=0x...
export VAULT_ADDRESS=0x...

# 或使用命令行参数
npx hardhat run scripts/verify.ts --network bscTestnet \
  -- 0xToken 0xReferral 0xNFT 0xStake 0xVault
```

**功能:**
- 验证所有合约的基本配置
- 检查合约关联关系
- 显示关键参数

### 4. updatePair.ts - 更新 Pair 地址
更新 MAXToken 合约中的 Pair 地址。

**使用方法:**
```bash
export TOKEN_ADDRESS=0x...
export PAIR_ADDRESS=0x...

npx hardhat run scripts/updatePair.ts --network bscTestnet \
  -- 0xToken 0xPair
```

**注意:**
- 如果 Pair 地址在 `initialize` 中设置，可能需要修改合约添加 setter 函数

## 部署流程

### 完整部署流程

1. **准备环境**
   ```bash
   # 安装依赖
   npm install
   
   # 配置 .env 文件
   PRIVATE_KEY=your_private_key
   PROJECT_WALLET=your_project_wallet
   BSC_TESTNET_RPC=https://data-seed-prebsc-1-s1.binance.org:8545/
   BSC_MAINNET_RPC=https://bsc-dataseed.binance.org
   BSCSCAN_KEY=your_bscscan_api_key
   ```

2. **编译合约**
   ```bash
   npx hardhat compile
   ```

3. **部署合约**
   ```bash
   # 测试网部署
   npx hardhat run scripts/deploy.ts --network bscTestnet
   
   # 主网部署（谨慎操作）
   npx hardhat run scripts/deploy.ts --network bsc
   ```

4. **添加初始流动性**（如果 Pair 不存在）
   ```bash
   export TOKEN_ADDRESS=<部署得到的Token地址>
   npx hardhat run scripts/addInitialLiquidity.ts --network bscTestnet
   ```

5. **验证部署**
   ```bash
   npx hardhat run scripts/verify.ts --network bscTestnet
   ```

6. **验证合约**（可选，需要 BSCSCAN_KEY）
   ```bash
   npx hardhat verify --network bscTestnet <合约地址> <构造函数参数>
   ```

## 部署顺序

合约部署必须按照以下顺序进行：

1. **MAXReferral** - 推荐关系合约
2. **MAXToken** - 代币合约
3. **MAXNFT** - NFT合约（依赖Token）
4. **MAXStake** - 质押合约（依赖Token）
5. **MAXLiquidityVault** - 流动性池合约（依赖所有其他合约）
6. **MAXExplorerView** - 查询接口合约（依赖所有合约）

## 重要注意事项

1. **Pair 创建**: 如果 Pair 不存在，需要先添加流动性来创建。部署脚本会检测并提示。

2. **代币分配**: 
   - 105万 MAX 分配给 NFT 合约（私募）
   - 1995万 MAX 分配给项目方（建池子使用）

3. **授权设置**: 
   - MAXLiquidityVault 需要授权调用 MAXReferral
   - 所有合约需要授权 Router 使用 USDT 和 MAX Token

4. **入金开关**: 部署后默认关闭，部署脚本会自动开启。

5. **安全提醒**: 
   - 主网部署前务必在测试网充分测试
   - 保存好所有私钥和部署信息
   - 验证所有合约地址和配置

## 部署后检查清单

- [ ] 所有合约部署成功
- [ ] Pair 地址正确设置
- [ ] 代币分配正确（105万 + 1995万 = 2100万）
- [ ] 授权设置正确
- [ ] 入金开关已开启
- [ ] 合约关联关系正确
- [ ] 在区块浏览器验证合约

## 故障排除

### Pair 不存在
如果部署时 Pair 不存在：
1. 运行 `addInitialLiquidity.ts` 添加流动性
2. 获取 Pair 地址
3. 更新 MAXToken 的 pair 地址（如需要）

### 授权失败
如果授权失败：
1. 检查账户余额是否充足
2. 检查代币地址是否正确
3. 确认 Router 地址正确

### 初始化失败
如果初始化失败：
1. 检查所有合约地址是否正确
2. 确认合约已成功部署
3. 检查网络连接

## 支持

如有问题，请检查：
- Hardhat 配置是否正确
- 网络 RPC 是否可用
- 账户余额是否充足
- 合约代码是否有错误

