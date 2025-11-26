import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

async function main() {
    console.log("🔍 调试 deposit 问题...\n");

    const [deployer] = await ethers.getSigners();
    
    // 加载部署地址
    const filePath = path.join(__dirname, "../deployments/localhost-addresses.json");
    if (!fs.existsSync(filePath)) {
        console.error("❌ 部署地址文件不存在");
        process.exit(1);
    }
    
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    
    const tokenAddress = data.contracts.MAXToken;
    const vaultAddress = data.contracts.MAXLiquidityVault;
    const usdtAddress = data.addresses.USDT;
    const routerAddress = data.addresses.ROUTER;
    const pairAddress = data.contracts.PancakeSwapPair;
    
    console.log("📋 合约地址:");
    console.log("  Token:", tokenAddress);
    console.log("  Vault:", vaultAddress);
    console.log("  USDT:", usdtAddress);
    console.log("  Router:", routerAddress);
    console.log("  Pair:", pairAddress);
    console.log("");
    
    // 获取合约实例
    const token = await ethers.getContractAt("MAXToken", tokenAddress);
    const vault = await ethers.getContractAt("MAXLiquidityVault", vaultAddress);
    const usdt = await ethers.getContractAt("MockUSDT", usdtAddress);
    const router = await ethers.getContractAt("IPancakeRouter", routerAddress);
    const pair = await ethers.getContractAt("IPancakePair", pairAddress);
    
    // 检查 Pair 储备量
    console.log("💧 Pair 储备量:");
    const reserves = await pair.getReserves();
    const token0 = await pair.token0();
    const token1 = await pair.token1();
    
    console.log("  token0:", token0);
    console.log("  token1:", token1);
    console.log("  reserve0:", reserves[0].toString());
    console.log("  reserve1:", reserves[1].toString());
    
    const usdtIsToken0 = token0.toLowerCase() === usdtAddress.toLowerCase();
    const usdtReserve = usdtIsToken0 ? reserves[0] : reserves[1];
    const maxReserve = usdtIsToken0 ? reserves[1] : reserves[0];
    
    console.log("  USDT储备:", ethers.formatUnits(usdtReserve, 6));
    console.log("  MAX储备:", ethers.formatEther(maxReserve));
    console.log("");
    
    // 检查 Vault 余额
    console.log("🏦 Vault 余额:");
    const vaultUSDT = await usdt.balanceOf(vaultAddress);
    const vaultMAX = await token.balanceOf(vaultAddress);
    console.log("  USDT:", ethers.formatUnits(vaultUSDT, 6));
    console.log("  MAX:", ethers.formatEther(vaultMAX));
    console.log("");
    
    // 测试 getAmountsOut
    console.log("🧪 测试 getAmountsOut:");
    const testAmount = ethers.parseUnits("100", 6); // 100 USDT
    const path_usdt_max = [usdtAddress, tokenAddress];
    
    try {
        const amounts = await router.getAmountsOut(testAmount, path_usdt_max);
        console.log("  输入:", ethers.formatUnits(testAmount, 6), "USDT");
        console.log("  输出:", ethers.formatEther(amounts[1]), "MAX");
    } catch (error: any) {
        console.log("  ❌ getAmountsOut 失败:", error.message);
    }
    
    // 检查 Vault 是否已初始化
    console.log("\n🔧 Vault 状态:");
    const vaultToken = await vault.token();
    const vaultRouter = await vault.router();
    const vaultPair = await vault.pair();
    console.log("  token:", vaultToken);
    console.log("  router:", vaultRouter);
    console.log("  pair:", vaultPair);
    
    // 检查 Vault 对 Router 的授权
    console.log("\n🔐 授权状态:");
    const usdtAllowance = await usdt.allowance(vaultAddress, routerAddress);
    const maxAllowance = await token.allowance(vaultAddress, routerAddress);
    console.log("  Vault -> Router USDT授权:", ethers.formatUnits(usdtAllowance, 6));
    console.log("  Vault -> Router MAX授权:", ethers.formatEther(maxAllowance));
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
