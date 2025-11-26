import hre from "hardhat";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

async function main() {
    console.log("🔍 检查内部合约设置...\n");
    
    const filePath = path.join(__dirname, "../deployments/localhost-addresses.json");
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    
    const tokenAddress = data.contracts.MAXToken;
    const vaultAddress = data.contracts.MAXLiquidityVault;
    const routerAddress = data.addresses.ROUTER;
    const pairAddress = data.contracts.PancakeSwapPair;
    
    const token = await ethers.getContractAt("MAXToken", tokenAddress);
    
    console.log("📋 地址:");
    console.log("  Token:", tokenAddress);
    console.log("  Vault:", vaultAddress);
    console.log("  Router:", routerAddress);
    console.log("  Pair:", pairAddress);
    console.log("");
    
    console.log("🔐 isInternalContract 状态:");
    console.log("  Vault:", await token.isInternalContract(vaultAddress));
    console.log("  Router:", await token.isInternalContract(routerAddress));
    console.log("  Pair:", await token.isInternalContract(pairAddress));
    console.log("  Token:", await token.isInternalContract(tokenAddress));
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
