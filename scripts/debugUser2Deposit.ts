import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

async function main() {
    console.log("🔍 调试 user2 deposit...\n");
    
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
    console.log("📊 当前状态:");
    const reserves = await pair.getReserves();
    console.log("  Pair reserve0:", ethers.formatUnits(reserves[0], 18));
    console.log("  Pair reserve1:", ethers.formatUnits(reserves[1], 6));
    
    const vaultUSDT = await usdt.balanceOf(vaultAddress);
    const vaultMAX = await token.balanceOf(vaultAddress);
    console.log("  Vault USDT:", ethers.formatUnits(vaultUSDT, 6));
    console.log("  Vault MAX:", ethers.formatEther(vaultMAX));
    
    // 给 user2 一些 USDT
    const depositAmount = ethers.parseUnits("10000", 6);
    await usdt.connect(deployer).mint(user2.address, depositAmount * BigInt(2));
    
    const user2USDT = await usdt.balanceOf(user2.address);
    console.log("  User2 USDT:", ethers.formatUnits(user2USDT, 6));
    
    // 授权
    await usdt.connect(user2).approve(vaultAddress, depositAmount);
    
    // 尝试 deposit
    console.log("\n🚀 尝试 user2 deposit 10000 USDT...");
    try {
        const tx = await vault.connect(user2).deposit(depositAmount);
        const receipt = await tx.wait();
        console.log("   ✅ 成功!");
    } catch (error: any) {
        console.log("   ❌ 失败:", error.message);
        
        // 检查 Vault 状态
        console.log("\n📊 失败后状态:");
        const vaultUSDT2 = await usdt.balanceOf(vaultAddress);
        const vaultMAX2 = await token.balanceOf(vaultAddress);
        console.log("  Vault USDT:", ethers.formatUnits(vaultUSDT2, 6));
        console.log("  Vault MAX:", ethers.formatEther(vaultMAX2));
    }
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
