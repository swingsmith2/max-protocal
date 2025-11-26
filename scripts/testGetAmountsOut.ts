import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

async function main() {
    console.log("🔍 测试 getAmountsOut...\n");
    
    const filePath = path.join(__dirname, "../deployments/localhost-addresses.json");
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    
    const tokenAddress = data.contracts.MAXToken;
    const usdtAddress = data.addresses.USDT;
    const routerAddress = data.addresses.ROUTER;
    const factoryAddress = data.addresses.FACTORY;
    const pairAddress = data.contracts.PancakeSwapPair;
    
    console.log("📋 地址:");
    console.log("  Router:", routerAddress);
    console.log("  Factory:", factoryAddress);
    console.log("  Pair (实际):", pairAddress);
    console.log("  MAX:", tokenAddress);
    console.log("  USDT:", usdtAddress);
    
    const router = await ethers.getContractAt("IPancakeRouter", routerAddress);
    const factory = await ethers.getContractAt("IPancakeFactory", factoryAddress);
    
    // 检查 Factory 返回的 Pair 地址
    const pairFromFactory = await factory.getPair(tokenAddress, usdtAddress);
    console.log("  Pair (Factory):", pairFromFactory);
    console.log("  Pair 匹配?", pairFromFactory.toLowerCase() === pairAddress.toLowerCase());
    
    // 测试 getAmountsOut
    const sellAmount = ethers.parseEther("10000");
    const path_sell = [tokenAddress, usdtAddress];
    
    console.log("\n📊 测试 getAmountsOut:");
    console.log("  amountIn:", sellAmount.toString());
    console.log("  path:", path_sell);
    
    try {
        const amounts = await router.getAmountsOut(sellAmount, path_sell);
        console.log("  ✅ 成功!");
        console.log("  amounts:", amounts.map(a => a.toString()));
    } catch (e: any) {
        console.log("  ❌ 失败:", e.message);
    }
    
    // 检查 Pair 储备量
    const pair = await ethers.getContractAt("IPancakePair", pairAddress);
    const reserves = await pair.getReserves();
    console.log("\n📊 Pair 储备量:");
    console.log("  reserve0:", reserves[0].toString());
    console.log("  reserve1:", reserves[1].toString());
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
