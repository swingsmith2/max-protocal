import hre from "hardhat";
import * as dotenv from "dotenv";

const { ethers } = hre;

dotenv.config();

async function main() {
  console.log("🔄 更新 Pair 地址...\n");

  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();

  const tokenAddress = process.env.TOKEN_ADDRESS || process.argv[2];
  const pairAddress = process.env.PAIR_ADDRESS || process.argv[3];

  if (!tokenAddress || !pairAddress) {
    console.error("❌ 错误: 请提供 TOKEN_ADDRESS 和 PAIR_ADDRESS");
    console.log("   用法: npx hardhat run scripts/updatePair.ts --network <network> <tokenAddress> <pairAddress>");
    process.exit(1);
  }

  console.log("📋 更新信息:");
  console.log("  网络:", network.name);
  console.log("  Token地址:", tokenAddress);
  console.log("  Pair地址:", pairAddress);
  console.log("");

  const token = await ethers.getContractAt("MAXToken", tokenAddress);

  // 检查当前pair地址
  const currentPair = await token.pair();
  console.log("当前Pair地址:", currentPair);

  if (currentPair.toLowerCase() === pairAddress.toLowerCase()) {
    console.log("✅ Pair地址已是最新，无需更新");
    return;
  }

  // 注意：如果pair在initialize中设置，可能需要重新初始化
  // 或者添加一个setter函数
  console.log("⚠️  注意: MAXToken 的 pair 在 initialize 函数中设置");
  console.log("   如果 pair 地址不正确，需要:");
  console.log("   1. 在合约中添加 setPair 函数，或");
  console.log("   2. 重新部署合约");

  // 检查pair是否有效
  try {
    const pair = await ethers.getContractAt("IPancakePair", pairAddress);
    const token0 = await pair.token0();
    const token1 = await pair.token1();
    console.log("\n✅ Pair验证:");
    console.log("   Token0:", token0);
    console.log("   Token1:", token1);
  } catch (error: any) {
    console.log("   ❌ Pair验证失败:", error.message);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

