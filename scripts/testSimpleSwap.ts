import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

async function main() {
    console.log("🔍 测试简单 swap...\n");
    
    const [deployer] = await ethers.getSigners();
    
    const filePath = path.join(__dirname, "../deployments/localhost-addresses.json");
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    
    const tokenAddress = data.contracts.MAXToken;
    const vaultAddress = data.contracts.MAXLiquidityVault;
    const usdtAddress = data.addresses.USDT;
    const routerAddress = data.addresses.ROUTER;
    
    const token = await ethers.getContractAt("MAXToken", tokenAddress);
    const usdt = await ethers.getContractAt("MockUSDT", usdtAddress);
    const router = await ethers.getContractAt("IPancakeRouter", routerAddress);
    
    // 给 deployer 一些 USDT
    await usdt.connect(deployer).mint(deployer.address, ethers.parseUnits("10000", 6));
    
    // 授权
    await usdt.connect(deployer).approve(routerAddress, ethers.parseUnits("10000", 6));
    
    console.log("📊 swap 前状态:");
    console.log("  Deployer USDT:", ethers.formatUnits(await usdt.balanceOf(deployer.address), 6));
    console.log("  Deployer MAX:", ethers.formatEther(await token.balanceOf(deployer.address)));
    
    // 尝试 swap
    const swapAmount = ethers.parseUnits("1000", 6);
    const path_swap = [usdtAddress, tokenAddress];
    
    console.log("\n🚀 尝试 swap 1000 USDT -> MAX...");
    try {
        const tx = await router.connect(deployer).swapExactTokensForTokens(
            swapAmount,
            0, // 不设置最小输出
            path_swap,
            deployer.address,
            Math.floor(Date.now() / 1000) + 300
        );
        await tx.wait();
        console.log("   ✅ swap 成功!");
        console.log("  Deployer USDT:", ethers.formatUnits(await usdt.balanceOf(deployer.address), 6));
        console.log("  Deployer MAX:", ethers.formatEther(await token.balanceOf(deployer.address)));
    } catch (error: any) {
        console.log("   ❌ swap 失败:", error.message);
    }
    
    // 尝试 swap 到 Vault
    console.log("\n🚀 尝试 swap 1000 USDT -> MAX (到 Vault)...");
    try {
        const tx = await router.connect(deployer).swapExactTokensForTokens(
            swapAmount,
            0,
            path_swap,
            vaultAddress,
            Math.floor(Date.now() / 1000) + 300
        );
        await tx.wait();
        console.log("   ✅ swap 成功!");
        console.log("  Vault MAX:", ethers.formatEther(await token.balanceOf(vaultAddress)));
    } catch (error: any) {
        console.log("   ❌ swap 失败:", error.message);
    }
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
