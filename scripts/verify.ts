import hre from "hardhat";
import * as dotenv from "dotenv";

const { ethers } = hre;

dotenv.config();

async function main() {
  console.log("🔍 验证合约配置...\n");

  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();

  // 从环境变量获取合约地址
  const tokenAddress = process.env.TOKEN_ADDRESS || process.argv[2];
  const referralAddress = process.env.REFERRAL_ADDRESS || process.argv[3];
  const nftAddress = process.env.NFT_ADDRESS || process.argv[4];
  const stakeAddress = process.env.STAKE_ADDRESS || process.argv[5];
  const vaultAddress = process.env.VAULT_ADDRESS || process.argv[6];

  if (!tokenAddress) {
    console.error("❌ 错误: 请提供合约地址");
    process.exit(1);
  }

  console.log("📋 验证信息:");
  console.log("  网络:", network.name);
  console.log("  验证账户:", deployer.address);
  console.log("");

  // 获取合约实例
  const token = await ethers.getContractAt("MAXToken", tokenAddress);
  const referral = referralAddress
    ? await ethers.getContractAt("MAXReferral", referralAddress)
    : null;
  const nft = nftAddress ? await ethers.getContractAt("MAXNFT", nftAddress) : null;
  const stake = stakeAddress ? await ethers.getContractAt("MAXStake", stakeAddress) : null;
  const vault = vaultAddress ? await ethers.getContractAt("MAXLiquidityVault", vaultAddress) : null;

  console.log("1️⃣  验证 MAXToken...");
  try {
    const name = await token.name();
    const symbol = await token.symbol();
    const totalSupply = await token.totalSupply();
    const pair = await token.pair();
    const projectWallet = await token.projectWallet();

    console.log("   ✅ Token名称:", name);
    console.log("   ✅ Token符号:", symbol);
    console.log("   ✅ 总供应量:", ethers.formatEther(totalSupply));
    console.log("   ✅ Pair地址:", pair);
    console.log("   ✅ 项目方地址:", projectWallet);

    if (referralAddress) {
      const referralContract = await token.referral();
      console.log("   ✅ Referral地址:", referralContract);
      if (referralContract.toLowerCase() !== referralAddress.toLowerCase()) {
        console.log("   ⚠️  警告: Referral地址不匹配");
      }
    }
  } catch (error: any) {
    console.log("   ❌ 验证失败:", error.message);
  }

  if (referral) {
    console.log("\n2️⃣  验证 MAXReferral...");
    try {
      const projectWallet = await referral.projectWallet();
      const isAuthorized = await referral.authorizedCaller(vaultAddress || ethers.ZeroAddress);
      console.log("   ✅ 项目方地址:", projectWallet);
      console.log("   ✅ Vault授权状态:", isAuthorized);
    } catch (error: any) {
      console.log("   ❌ 验证失败:", error.message);
    }
  }

  if (nft) {
    console.log("\n3️⃣  验证 MAXNFT...");
    try {
      const name = await nft.name();
      const symbol = await nft.symbol();
      const totalSupply = await nft.totalSupply();
      const maxSupply = await nft.MAX_SUPPLY();
      const price = await nft.PRICE();

      console.log("   ✅ NFT名称:", name);
      console.log("   ✅ NFT符号:", symbol);
      console.log("   ✅ 当前供应量:", totalSupply.toString());
      console.log("   ✅ 最大供应量:", maxSupply.toString());
      console.log("   ✅ NFT价格:", ethers.formatEther(price), "USDT");
    } catch (error: any) {
      console.log("   ❌ 验证失败:", error.message);
    }
  }

  if (stake) {
    console.log("\n4️⃣  验证 MAXStake...");
    try {
      const totalStaked = await stake.totalStaked();
      console.log("   ✅ 总质押量:", ethers.formatEther(totalStaked));
    } catch (error: any) {
      console.log("   ❌ 验证失败:", error.message);
    }
  }

  if (vault) {
    console.log("\n5️⃣  验证 MAXLiquidityVault...");
    try {
      const totalLPShares = await vault.totalLPShares();
      const dailyDrawdownRate = await vault.dailyDrawdownRate();
      const depositSwitch = await vault.switches(
        ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"))
      );

      console.log("   ✅ 总LP份额:", ethers.formatEther(totalLPShares));
      console.log("   ✅ 每日抽底池比例:", dailyDrawdownRate.toString(), "(基础10000)");
      console.log("   ✅ 入金开关:", depositSwitch ? "开启" : "关闭");
    } catch (error: any) {
      console.log("   ❌ 验证失败:", error.message);
    }
  }

  console.log("\n✅ 验证完成！");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

