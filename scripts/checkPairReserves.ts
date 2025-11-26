import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

async function main() {
    const filePath = path.join(__dirname, "../deployments/localhost-addresses.json");
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    
    const tokenAddress = data.contracts.MAXToken;
    const usdtAddress = data.addresses.USDT;
    const pairAddress = data.contracts.PancakeSwapPair;
    
    const token = await ethers.getContractAt("MAXToken", tokenAddress);
    const usdt = await ethers.getContractAt("MockUSDT", usdtAddress);
    const pair = await ethers.getContractAt("IPancakePair", pairAddress);
    
    console.log("📊 Pair 信息:");
    const token0 = await pair.token0();
    const token1 = await pair.token1();
    console.log("  token0:", token0);
    console.log("  token1:", token1);
    console.log("  MAX地址:", tokenAddress);
    console.log("  USDT地址:", usdtAddress);
    
    const reserves = await pair.getReserves();
    console.log("\n📊 储备量 (原始):");
    console.log("  reserve0:", reserves[0].toString());
    console.log("  reserve1:", reserves[1].toString());
    
    // 判断哪个是 USDT
    const usdtIsToken0 = token0.toLowerCase() === usdtAddress.toLowerCase();
    console.log("\n📊 USDT 是 token0?", usdtIsToken0);
    
    if (usdtIsToken0) {
        console.log("  USDT储备 (6位小数):", ethers.formatUnits(reserves[0], 6));
        console.log("  MAX储备 (18位小数):", ethers.formatEther(reserves[1]));
    } else {
        console.log("  MAX储备 (18位小数):", ethers.formatEther(reserves[0]));
        console.log("  USDT储备 (6位小数):", ethers.formatUnits(reserves[1], 6));
    }
    
    // 检查 Pair 中的实际余额
    console.log("\n📊 Pair 实际余额:");
    const pairMAX = await token.balanceOf(pairAddress);
    const pairUSDT = await usdt.balanceOf(pairAddress);
    console.log("  MAX:", ethers.formatEther(pairMAX));
    console.log("  USDT:", ethers.formatUnits(pairUSDT, 6));
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
