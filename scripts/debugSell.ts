import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

async function main() {
    console.log("🔍 调试卖出问题...\n");
    
    const [deployer, projectWallet, user1] = await ethers.getSigners();
    
    const filePath = path.join(__dirname, "../deployments/localhost-addresses.json");
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    
    const tokenAddress = data.contracts.MAXToken;
    const usdtAddress = data.addresses.USDT;
    const routerAddress = data.addresses.ROUTER;
    const pairAddress = data.contracts.PancakeSwapPair;
    
    const token = await ethers.getContractAt("MAXToken", tokenAddress);
    const usdt = await ethers.getContractAt("MockUSDT", usdtAddress);
    const router = await ethers.getContractAt("IPancakeRouter", routerAddress);
    const pair = await ethers.getContractAt("IPancakePair", pairAddress);
    
    console.log("📊 Pair 状态:");
    const reserves = await pair.getReserves();
    const token0 = await pair.token0();
    const usdtIsToken0 = token0.toLowerCase() === usdtAddress.toLowerCase();
    console.log("  token0:", token0);
    console.log("  reserve0:", reserves[0].toString());
    console.log("  reserve1:", reserves[1].toString());
    
    if (usdtIsToken0) {
        console.log("  USDT储备:", ethers.formatUnits(reserves[0], 6));
        console.log("  MAX储备:", ethers.formatEther(reserves[1]));
    } else {
        console.log("  MAX储备:", ethers.formatEther(reserves[0]));
        console.log("  USDT储备:", ethers.formatUnits(reserves[1], 6));
    }
    
    // 测试 getAmountsOut (MAX -> USDT)
    console.log("\n📊 测试 getAmountsOut (MAX -> USDT):");
    const sellPath = [tokenAddress, usdtAddress];
    const sellAmount = ethers.parseEther("10000"); // 10000 MAX
    
    try {
        const amounts = await router.getAmountsOut(sellAmount, sellPath);
        console.log("  输入:", ethers.formatEther(sellAmount), "MAX");
        console.log("  输出:", ethers.formatUnits(amounts[1], 6), "USDT");
    } catch (e: any) {
        console.log("  ❌ getAmountsOut 失败:", e.message);
    }
    
    // 测试较小金额
    console.log("\n📊 测试较小金额 (100 MAX):");
    const smallAmount = ethers.parseEther("100");
    try {
        const amounts = await router.getAmountsOut(smallAmount, sellPath);
        console.log("  输入:", ethers.formatEther(smallAmount), "MAX");
        console.log("  输出:", ethers.formatUnits(amounts[1], 6), "USDT");
    } catch (e: any) {
        console.log("  ❌ getAmountsOut 失败:", e.message);
    }
    
    // 检查 user1 的余额
    console.log("\n📊 User1 余额:");
    const user1MAX = await token.balanceOf(user1.address);
    const user1USDT = await usdt.balanceOf(user1.address);
    console.log("  MAX:", ethers.formatEther(user1MAX));
    console.log("  USDT:", ethers.formatUnits(user1USDT, 6));
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
