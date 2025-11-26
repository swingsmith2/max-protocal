import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

async function main() {
    console.log("🔍 详细调试 user2 deposit...\n");
    
    const [deployer, projectWallet, user1, user2] = await ethers.getSigners();
    
    const filePath = path.join(__dirname, "../deployments/localhost-addresses.json");
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    
    const tokenAddress = data.contracts.MAXToken;
    const vaultAddress = data.contracts.MAXLiquidityVault;
    const usdtAddress = data.addresses.USDT;
    const routerAddress = data.addresses.ROUTER;
    const pairAddress = data.contracts.PancakeSwapPair;
    
    const token = await ethers.getContractAt("MAXToken", tokenAddress);
    const vault = await ethers.getContractAt("MAXLiquidityVault", vaultAddress);
    const usdt = await ethers.getContractAt("MockUSDT", usdtAddress);
    const router = await ethers.getContractAt("IPancakeRouter", routerAddress);
    const pair = await ethers.getContractAt("IPancakePair", pairAddress);
    
    // 检查当前状态
    console.log("📊 当前 Pair 状态:");
    const reserves = await pair.getReserves();
    const token0 = await pair.token0();
    const usdtIsToken0 = token0.toLowerCase() === usdtAddress.toLowerCase();
    const usdtReserve = usdtIsToken0 ? reserves[0] : reserves[1];
    const maxReserve = usdtIsToken0 ? reserves[1] : reserves[0];
    console.log("  USDT储备:", ethers.formatUnits(usdtReserve, 6));
    console.log("  MAX储备:", ethers.formatEther(maxReserve));
    console.log("  token0:", token0);
    console.log("  USDT地址:", usdtAddress);
    console.log("  MAX地址:", tokenAddress);
    
    console.log("\n📊 Vault 状态:");
    const vaultUSDT = await usdt.balanceOf(vaultAddress);
    const vaultMAX = await token.balanceOf(vaultAddress);
    console.log("  USDT:", ethers.formatUnits(vaultUSDT, 6));
    console.log("  MAX:", ethers.formatEther(vaultMAX));
    
    console.log("\n📊 授权状态:");
    const usdtAllowance = await usdt.allowance(vaultAddress, routerAddress);
    const maxAllowance = await token.allowance(vaultAddress, routerAddress);
    console.log("  Vault -> Router USDT:", ethers.formatUnits(usdtAllowance, 6));
    console.log("  Vault -> Router MAX:", ethers.formatEther(maxAllowance));
    
    // 测试 getAmountsOut
    console.log("\n📊 测试 getAmountsOut:");
    const testPath = [usdtAddress, tokenAddress];
    const testAmount = ethers.parseUnits("2500", 6); // 模拟 deposit 中的 swap
    try {
        const amounts = await router.getAmountsOut(testAmount, testPath);
        console.log("  输入:", ethers.formatUnits(testAmount, 6), "USDT");
        console.log("  输出:", ethers.formatEther(amounts[1]), "MAX");
    } catch (e: any) {
        console.log("  ❌ getAmountsOut 失败:", e.message);
    }
    
    // 给 user2 一些 USDT
    const depositAmount = ethers.parseUnits("10000", 6);
    await usdt.connect(deployer).mint(user2.address, depositAmount * BigInt(2));
    
    // 授权
    await usdt.connect(user2).approve(vaultAddress, depositAmount);
    
    console.log("\n🚀 尝试 user2 deposit 10000 USDT...");
    try {
        // 使用 staticCall 来模拟调用，不实际执行
        await vault.connect(user2).deposit.staticCall(depositAmount);
        console.log("   ✅ staticCall 成功，尝试实际执行...");
        
        const tx = await vault.connect(user2).deposit(depositAmount);
        const receipt = await tx.wait();
        console.log("   ✅ 实际执行成功!");
    } catch (error: any) {
        console.log("   ❌ 失败:", error.message);
        if (error.data) {
            console.log("   错误数据:", error.data);
        }
    }
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
