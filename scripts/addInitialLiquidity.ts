import hre from "hardhat";
import * as dotenv from "dotenv";

const { ethers } = hre;

dotenv.config();

// 是否部署 Mock USDT（用于测试）
const DEPLOY_MOCK_USDT = process.env.DEPLOY_MOCK_USDT === "true";

// BSC链地址配置
const BSC_ADDRESSES = {
  testnet: {
    USDT: "0x337610d27c682E347C9cD60BD4b3b107C9d34dD",
    ROUTER: "0xD99D1c33F9fC3444f8101754aBC46c52416550D1",
  },
  mainnet: {
    USDT: "0x55d398326f99059fF775485246999027B3197955",
    ROUTER: "0x10ED43C718714eb63d5aA57B78B54704E256024E",
  },
};

async function main() {
  console.log("💧 添加初始流动性...\n");

  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const isTestnet = network.chainId === BigInt(97);

  const addresses = isTestnet ? BSC_ADDRESSES.testnet : BSC_ADDRESSES.mainnet;

  // 从环境变量或命令行参数获取合约地址
  const tokenAddress = process.env.TOKEN_ADDRESS || process.argv[2];
  const usdtAddressFromArg = process.env.USDT_ADDRESS || process.argv[3];
  const usdtAmount = process.env.USDT_AMOUNT || process.argv[4] || "100000"; // 默认10万USDT
  const tokenAmount = process.env.TOKEN_AMOUNT || process.argv[5] || "1000000"; // 默认100万MAX

  // 0. 部署 Mock USDT（如果需要）
  let usdtAddress = usdtAddressFromArg || addresses.USDT;
  let mockUSDT: any = null;
  
  if (DEPLOY_MOCK_USDT || (network.name === "hardhat" && !usdtAddressFromArg)) {
    console.log("0️⃣  部署 Mock USDT...");
    const MockUSDT = await ethers.getContractFactory("MockUSDT");
    mockUSDT = await MockUSDT.deploy();
    await mockUSDT.waitForDeployment();
    usdtAddress = await mockUSDT.getAddress();
    const usdtBalance = await mockUSDT.balanceOf(deployer.address);
    console.log("   ✅ Mock USDT 部署成功:", usdtAddress);
    // MockUSDT 使用 6 位小数，所以使用 parseUnits 而不是 formatEther
    console.log("   💰 Mock USDT 余额:", ethers.formatUnits(usdtBalance, 6), "USDT\n");
  }

  if (!tokenAddress) {
    console.error("❌ 错误: 请提供 TOKEN_ADDRESS 环境变量或作为第一个参数");
    process.exit(1);
  }

  console.log("📋 配置信息:");
  console.log("  网络:", network.name);
  console.log("  Token地址:", tokenAddress);
  console.log("  USDT地址:", usdtAddress, DEPLOY_MOCK_USDT || mockUSDT ? "(Mock)" : "");
  console.log("  Router地址:", addresses.ROUTER);
  console.log("  USDT数量:", usdtAmount);
  console.log("  MAX数量:", tokenAmount);
  console.log("");

  // 获取合约实例
  const token = await ethers.getContractAt("MAXToken", tokenAddress);
  const usdt = await ethers.getContractAt("IERC20", usdtAddress);
  const router = await ethers.getContractAt("IPancakeRouter", addresses.ROUTER);

  // 检查余额
  const usdtBalance = await usdt.balanceOf(deployer.address);
  const tokenBalance = await token.balanceOf(deployer.address);

  // 检查 USDT 是否为 Mock USDT（6位小数）
  let usdtDecimals = 18;
  try {
    const usdtDecimalsValue = await usdt.decimals();
    usdtDecimals = Number(usdtDecimalsValue);
  } catch (e) {
    // 如果无法获取 decimals，默认使用 18
  }

  console.log("💰 账户余额:");
  console.log("  USDT余额:", ethers.formatUnits(usdtBalance, usdtDecimals));
  console.log("  MAX余额:", ethers.formatEther(tokenBalance));
  console.log("");

  const usdtAmountWei = ethers.parseUnits(usdtAmount, usdtDecimals);
  const tokenAmountWei = ethers.parseEther(tokenAmount);

  if (usdtBalance < usdtAmountWei) {
    console.error("❌ 错误: USDT余额不足");
    process.exit(1);
  }

  if (tokenBalance < tokenAmountWei) {
    console.error("❌ 错误: MAX代币余额不足");
    process.exit(1);
  }

  // 授权
  console.log("1️⃣  授权 USDT...");
  const usdtApproveTx = await usdt.approve(addresses.ROUTER, usdtAmountWei);
  await usdtApproveTx.wait();
  console.log("   ✅ USDT 授权成功");

  console.log("\n2️⃣  授权 MAX Token...");
  const tokenApproveTx = await token.approve(addresses.ROUTER, tokenAmountWei);
  await tokenApproveTx.wait();
  console.log("   ✅ MAX Token 授权成功");

  // 添加流动性
  console.log("\n3️⃣  添加流动性...");
  const deadline = Math.floor(Date.now() / 1000) + 60 * 20; // 20分钟后过期

  try {
      const addLiquidityTx = await router.addLiquidity(
      usdtAddress,
      tokenAddress,
      usdtAmountWei,
      tokenAmountWei,
      (usdtAmountWei * BigInt(95)) / BigInt(100), // 5% 滑点容忍
      (tokenAmountWei * BigInt(95)) / BigInt(100), // 5% 滑点容忍
      deployer.address,
      deadline
    );

    const receipt = await addLiquidityTx.wait();
    console.log("   ✅ 流动性添加成功");
    console.log("   交易哈希:", receipt?.hash);

        // 获取Pair地址
        const factory = await ethers.getContractAt(
          ["function getPair(address tokenA, address tokenB) external view returns (address pair)"],
          await router.factory()
        );
        const pairAddress = await factory.getPair(usdtAddress, tokenAddress);
    console.log("   Pair地址:", pairAddress);

    console.log("\n✅ 初始流动性添加完成！");
    console.log("\n📌 请更新 MAXToken 的 pair 地址:");
    console.log(`   await token.initialize("${pairAddress}", ...)`);
  } catch (error: any) {
    console.error("❌ 添加流动性失败:", error.message);
    if (error.data) {
      console.error("   错误数据:", error.data);
    }
    process.exit(1);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

