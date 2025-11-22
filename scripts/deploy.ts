import hre from "hardhat";
import * as dotenv from "dotenv";

const { ethers } = hre;

dotenv.config();

// BSC链地址配置
const BSC_ADDRESSES = {
  // 测试网地址
  testnet: {
    USDT: "0x337610d27c682E347C9cD60BD4b3b107C9d34dDd", // BSC Testnet USDT
    ROUTER: "0xD99D1c33F9fC3444f8101754aBC46c52416550D1", // PancakeSwap Router V2 Testnet
    FACTORY: "0x6725F303b657a9451d8BA641348b6761A6CC7a17", // PancakeSwap Factory Testnet
  },
  // 主网地址
  mainnet: {
    USDT: "0x55d398326f99059fF775485246999027B3197955", // BSC Mainnet USDT
    ROUTER: "0x10ED43C718714eb63d5aA57B78B54704E256024E", // PancakeSwap Router V2 Mainnet
    FACTORY: "0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73", // PancakeSwap Factory Mainnet
  },
};

// 代币分配配置
const TOKEN_DISTRIBUTION = {
  NFT_PRIVATE_SALE: ethers.parseEther("1050000"), // 105万给NFT私募
  PROJECT_WALLET: ethers.parseEther("19950000"), // 1995万给项目方
  TOTAL_SUPPLY: ethers.parseEther("21000000"), // 总供应量2100万
};

async function main() {
  console.log("🚀 开始部署 MAX 协议合约...\n");

  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const isTestnet = network.chainId === BigInt(97);

  console.log("📋 部署信息:");
  console.log("  网络:", network.name);
  console.log("  链ID:", network.chainId.toString());
  console.log("  部署账户:", deployer.address);
  console.log("  账户余额:", ethers.formatEther(await ethers.provider.getBalance(deployer.address)), "BNB\n");

  // 获取网络地址配置
  const addresses = isTestnet ? BSC_ADDRESSES.testnet : BSC_ADDRESSES.mainnet;
  const projectWallet = process.env.PROJECT_WALLET || deployer.address;
  const usdtAddress = process.env.USDT_ADDRESS || addresses.USDT;

  console.log("📝 使用配置:");
  console.log("  USDT地址:", usdtAddress);
  console.log("  Router地址:", addresses.ROUTER);
  console.log("  Factory地址:", addresses.FACTORY);
  console.log("  项目方地址:", projectWallet);
  console.log("");

  // 1. 部署 MAXReferral
  console.log("1️⃣  部署 MAXReferral...");
  const MAXReferral = await ethers.getContractFactory("MAXReferral");
  const referral = await MAXReferral.deploy(projectWallet);
  await referral.waitForDeployment();
  const referralAddress = await referral.getAddress();
  console.log("   ✅ MAXReferral 部署成功:", referralAddress);

  // 2. 部署 MAXToken
  console.log("\n2️⃣  部署 MAXToken...");
  const MAXToken = await ethers.getContractFactory("MAXToken");
  const token = await MAXToken.deploy(projectWallet, addresses.ROUTER);
  await token.waitForDeployment();
  const tokenAddress = await token.getAddress();
  console.log("   ✅ MAXToken 部署成功:", tokenAddress);

  // 3. 创建 PancakeSwap Pair
  console.log("\n3️⃣  创建 PancakeSwap Pair...");
  let pairAddress = ethers.ZeroAddress;
  
  // 如果使用真实网络，尝试获取 Pair
  if (network.name !== "hardhat") {
    const factory = await ethers.getContractAt(
      ["function getPair(address tokenA, address tokenB) external view returns (address pair)"],
      addresses.FACTORY
    );
    pairAddress = await factory.getPair(usdtAddress, tokenAddress);
  }
  
  if (pairAddress === ethers.ZeroAddress) {
    // 如果pair不存在，需要先创建（通常通过添加流动性自动创建）
    console.log("   ⚠️  Pair 不存在，需要先添加流动性来创建");
    console.log("   📌 请先调用 addInitialLiquidity 来创建 Pair");
  } else {
    console.log("   ✅ Pair 已存在:", pairAddress);
  }

  // 4. 部署 MAXNFT
  console.log("\n4️⃣  部署 MAXNFT...");
  const MAXNFT = await ethers.getContractFactory("MAXNFT");
  const nft = await MAXNFT.deploy(projectWallet, tokenAddress, usdtAddress);
  await nft.waitForDeployment();
  const nftAddress = await nft.getAddress();
  console.log("   ✅ MAXNFT 部署成功:", nftAddress);

  // 5. 部署 MAXStake（先使用零地址作为liquidityVault，稍后更新）
  console.log("\n5️⃣  部署 MAXStake...");
  const MAXStake = await ethers.getContractFactory("MAXStake");
  const stake = await MAXStake.deploy(projectWallet, tokenAddress, ethers.ZeroAddress);
  await stake.waitForDeployment();
  const stakeAddress = await stake.getAddress();
  console.log("   ✅ MAXStake 部署成功:", stakeAddress);
  console.log("   📝 liquidityVault 使用零地址，将在部署 MAXLiquidityVault 后更新");

  // 6. 部署 MAXLiquidityVault（先使用零地址作为stakeContract，稍后更新）
  console.log("\n6️⃣  部署 MAXLiquidityVault...");
  // 如果pair不存在，使用零地址，稍后更新
  const pairForVault = pairAddress !== ethers.ZeroAddress ? pairAddress : ethers.ZeroAddress;
  
  const MAXLiquidityVault = await ethers.getContractFactory("MAXLiquidityVault");
  const vault = await MAXLiquidityVault.deploy(
    projectWallet,
    tokenAddress,
    referralAddress,
    nftAddress,
    ethers.ZeroAddress, // 先使用零地址，稍后更新
    usdtAddress,
    addresses.ROUTER,
    pairForVault
  );
  await vault.waitForDeployment();
  const vaultAddress = await vault.getAddress();
  console.log("   ✅ MAXLiquidityVault 部署成功:", vaultAddress);
  console.log("   📝 stakeContract 使用零地址，将在下一步更新");

  // 7. 初始化循环依赖的地址（使用 Initializable）
  console.log("\n7️⃣  初始化循环依赖的地址（使用 Initializable）...");
  
  // 7.1 初始化 MAXLiquidityVault 的 stakeContract
  console.log("   7.1 初始化 MAXLiquidityVault 的 stakeContract...");
  const initStakeTx = await vault.initializeStakeContract(stakeAddress);
  await initStakeTx.wait();
  console.log("   ✅ MAXLiquidityVault.stakeContract 已初始化:", stakeAddress);
  
  // 7.2 初始化 MAXStake 的 liquidityVault
  console.log("   7.2 初始化 MAXStake 的 liquidityVault...");
  const initVaultTx = await stake.initializeLiquidityVault(vaultAddress);
  await initVaultTx.wait();
  console.log("   ✅ MAXStake.liquidityVault 已初始化:", vaultAddress);

  // 8. 初始化 MAXToken（包含初始铸造）
  console.log("\n8️⃣  初始化 MAXToken（包含初始铸造）...");
  console.log("   8.1 设置合约地址...");
  console.log("   8.2 铸造105万给NFT合约...");
  console.log("   8.3 铸造1995万给项目方...");
  const initTx = await token.initialize(
    pairForVault,
    referralAddress,
    nftAddress,
    vaultAddress,
    stakeAddress,
    projectWallet
  );
  await initTx.wait();
  console.log("   ✅ MAXToken 初始化成功");
  console.log("   ✅ 已铸造", ethers.formatEther(TOKEN_DISTRIBUTION.NFT_PRIVATE_SALE), "MAX 给 NFT 合约");
  console.log("   ✅ 已铸造", ethers.formatEther(TOKEN_DISTRIBUTION.PROJECT_WALLET), "MAX 给项目方");

  // 9. 设置授权调用者
  console.log("\n9️⃣  设置授权调用者...");
  const authTx1 = await referral.setAuthorizedCaller(vaultAddress, true);
  await authTx1.wait();
  console.log("   ✅ 已授权 MAXLiquidityVault 调用 MAXReferral");

  // 11. 部署 MAXExplorerView
  console.log("\n1️⃣1️⃣  部署 MAXExplorerView...");
  const MAXExplorerView = await ethers.getContractFactory("MAXExplorerView");
  const explorerView = await MAXExplorerView.deploy(
    tokenAddress,
    nftAddress,
    vaultAddress,
    stakeAddress,
    referralAddress
  );
  await explorerView.waitForDeployment();
  const explorerViewAddress = await explorerView.getAddress();
  console.log("   ✅ MAXExplorerView 部署成功:", explorerViewAddress);

  // 12. 开启入金开关
  console.log("\n1️⃣2️⃣  开启入金开关...");
  const depositSwitchKey = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
  const switchTx = await vault.setSwitch(depositSwitchKey, true);
  await switchTx.wait();
  console.log("   ✅ 入金开关已开启");

  // 输出部署摘要
  console.log("\n" + "=".repeat(60));
  console.log("📊 部署摘要");
  console.log("=".repeat(60));
  console.log("MAXReferral:      ", referralAddress);
  console.log("MAXToken:         ", tokenAddress);
  console.log("MAXNFT:           ", nftAddress);
  console.log("MAXStake:         ", stakeAddress);
  console.log("MAXLiquidityVault: ", vaultAddress);
  console.log("MAXExplorerView:  ", explorerViewAddress);
  console.log("PancakeSwap Pair: ", pairAddress !== ethers.ZeroAddress ? pairAddress : "需要创建");
  console.log("=".repeat(60));

  // 保存部署地址到文件
  const deploymentInfo = {
    network: network.name,
    chainId: network.chainId.toString(),
    deployer: deployer.address,
    projectWallet: projectWallet,
    contracts: {
      MAXReferral: referralAddress,
      MAXToken: tokenAddress,
      MAXNFT: nftAddress,
      MAXStake: stakeAddress,
      MAXLiquidityVault: vaultAddress,
      MAXExplorerView: explorerViewAddress,
      PancakeSwapPair: pairAddress !== ethers.ZeroAddress ? pairAddress : "需要创建",
    },
    addresses: {
      USDT: usdtAddress,
      ROUTER: addresses.ROUTER,
      FACTORY: addresses.FACTORY,
    },
    tokenDistribution: {
      NFT_PRIVATE_SALE: TOKEN_DISTRIBUTION.NFT_PRIVATE_SALE.toString(),
      PROJECT_WALLET: TOKEN_DISTRIBUTION.PROJECT_WALLET.toString(),
      TOTAL_SUPPLY: TOKEN_DISTRIBUTION.TOTAL_SUPPLY.toString(),
    },
  };

  const fs = require("fs");
  const path = require("path");
  const deploymentPath = path.join(__dirname, `../deployments/${network.name}-${Date.now()}.json`);
  fs.mkdirSync(path.dirname(deploymentPath), { recursive: true });
  fs.writeFileSync(deploymentPath, JSON.stringify(deploymentInfo, null, 2));
  console.log("\n💾 部署信息已保存到:", deploymentPath);

  console.log("\n✅ 部署完成！");
  console.log("\n📌 后续步骤:");
  console.log("   1. 如果 Pair 不存在，需要先添加初始流动性创建 Pair");
  console.log("   2. 更新 MAXToken 的 pair 地址（如果之前使用零地址）");
  console.log("   3. 验证所有合约的配置是否正确");
  console.log("   4. 在区块浏览器上验证合约");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

