import hre from "hardhat";
import * as dotenv from "dotenv";

const { ethers } = hre;

dotenv.config();

// BSC链地址配置
const BSC_ADDRESSES = {
    // 本地网络地址（从 uniswap-v2 部署获取）
    localnet: {
        USDT: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512", // MockUSDT (本地部署)
        ROUTER: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9", // UniswapV2Router02 (本地部署)
        FACTORY: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0", // UniswapV2Factory (本地部署)
        MAXToken: "0x0000000000000000000000000000000000000000", // MAXToken (本地部署)
    },
    // 测试网地址
    testnet: {
        USDT: "0x337610d27c682E347C9cD60BD4b3b107C9d34dD",
        ROUTER: "0xD99D1c33F9fC3444f8101754aBC46c52416550D1",
        FACTORY: "0x6725F303b657a9451d8BA641348b6761A6CC7a17", // PancakeSwap Factory Testnet
        MAXToken: "0x0000000000000000000000000000000000000000", // MAXToken (需要部署后更新)
    },
    // 主网地址
    mainnet: {
        USDT: "0x55d398326f99059fF775485246999027B3197955",
        ROUTER: "0x10ED43C718714eb63d5aA57B78B54704E256024E",
        FACTORY: "0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73", // PancakeSwap Factory Mainnet
        MAXToken: "0x0000000000000000000000000000000000000000", // MAXToken (需要部署后更新)
    },
};

async function main() {
    console.log("💧 添加初始流动性...\n");

    const [deployer] = await ethers.getSigners();
    const network = await ethers.provider.getNetwork();
    const chainId = network.chainId;
    const networkName = network.name.toLowerCase();

    // 判断网络类型
    const isLocalnet = networkName === "hardhat" || networkName === "localhost" || chainId === BigInt(1337) || chainId === BigInt(31337);
    const isTestnet = chainId === BigInt(97);

    // 获取网络地址配置
    let addresses;
    if (isLocalnet) {
        addresses = BSC_ADDRESSES.localnet;
    } else if (isTestnet) {
        addresses = BSC_ADDRESSES.testnet;
    } else {
        addresses = BSC_ADDRESSES.mainnet;
    }

    // 从配置、环境变量或命令行参数获取合约地址（优先级：配置 > 环境变量 > 命令行参数）
    const tokenAddressFromConfig = addresses.MAXToken && addresses.MAXToken !== ethers.ZeroAddress ? addresses.MAXToken : null;
    const tokenAddress = tokenAddressFromConfig || process.env.TOKEN_ADDRESS || process.argv[2];

    const usdtAddressFromArg = process.env.USDT_ADDRESS || process.argv[3];
    const usdtAmount = process.env.USDT_AMOUNT || process.argv[4] || "100000"; // 默认10万USDT
    const tokenAmount = process.env.TOKEN_AMOUNT || process.argv[5] || "1000000"; // 默认100万MAX

    // 获取 USDT 地址（优先级：环境变量/命令行参数 > 配置）
    const usdtAddress = usdtAddressFromArg || addresses.USDT;

    if (!tokenAddress || tokenAddress === ethers.ZeroAddress) {
        console.error("❌ 错误: 请提供 TOKEN_ADDRESS");
        console.error("   方式1: 在配置文件中设置 MAXToken 地址");
        console.error("   方式2: 设置环境变量 TOKEN_ADDRESS");
        console.error("   方式3: 作为第一个命令行参数传入");
        process.exit(1);
    }

    console.log("📋 配置信息:");
    console.log("  网络:", network.name);
    console.log("  Token地址:", tokenAddress, tokenAddressFromConfig ? "(来自配置)" : "");
    console.log("  USDT地址:", usdtAddress, usdtAddressFromArg ? "(自定义)" : "(来自配置)");
    console.log("  Router地址:", addresses.ROUTER, "(来自配置)");
    if (addresses.FACTORY) {
        console.log("  Factory地址:", addresses.FACTORY, "(来自配置)");
    }
    console.log("  USDT数量:", usdtAmount);
    console.log("  MAX数量:", tokenAmount);
    console.log("");

    // 获取合约实例
    const token = await ethers.getContractAt("MAXToken", tokenAddress);
    const usdt = await ethers.getContractAt("IERC20", usdtAddress);
    const router = await ethers.getContractAt("IPancakeRouter", addresses.ROUTER);

    // 检查余额
    const usdtBalance = await usdt.balanceOf(deployer.address);
    const tokenBalance = await token.balanceOf(deployer.address);

    // 检查 USDT 的小数位数（USDT 通常为 6 位小数）
    let usdtDecimals = 18;
    try {
        const usdtDecimalsValue = await usdt.decimals();
        usdtDecimals = Number(usdtDecimalsValue);
    } catch (e) {
        // 如果无法获取 decimals，默认使用 18
    }

    console.log("💰 账户余额:");
    console.log("  USDT余额:", ethers.formatUnits(usdtBalance, usdtDecimals));
    console.log("  MAX余额:", ethers.formatEther(tokenBalance));
    console.log("");

    const usdtAmountWei = ethers.parseUnits(usdtAmount, usdtDecimals);
    const tokenAmountWei = ethers.parseEther(tokenAmount);

    if (usdtBalance < usdtAmountWei) {
        console.error("❌ 错误: USDT余额不足");
        process.exit(1);
    }

    if (tokenBalance < tokenAmountWei) {
        console.error("❌ 错误: MAX代币余额不足");
        process.exit(1);
    }

    // 授权
    console.log("1️⃣  授权 USDT...");
    const usdtApproveTx = await usdt.approve(addresses.ROUTER, usdtAmountWei);
    await usdtApproveTx.wait();
    console.log("   ✅ USDT 授权成功");

    console.log("\n2️⃣  授权 MAX Token...");
    const tokenApproveTx = await token.approve(addresses.ROUTER, tokenAmountWei);
    await tokenApproveTx.wait();
    console.log("   ✅ MAX Token 授权成功");

    // 添加流动性
    console.log("\n3️⃣  添加流动性...");
    const deadline = Math.floor(Date.now() / 1000) + 60 * 20; // 20分钟后过期

    try {
        const addLiquidityTx = await router.addLiquidity(
            usdtAddress,
            tokenAddress,
            usdtAmountWei,
            tokenAmountWei,
            (usdtAmountWei * BigInt(95)) / BigInt(100), // 5% 滑点容忍
            (tokenAmountWei * BigInt(95)) / BigInt(100), // 5% 滑点容忍
            deployer.address,
            deadline
        );

        const receipt = await addLiquidityTx.wait();
        console.log("   ✅ 流动性添加成功");
        console.log("   交易哈希:", receipt?.hash);

        // 获取Pair地址（优先使用配置中的 FACTORY，否则从 Router 获取）
        const factoryAddress = addresses.FACTORY || await router.factory();
        const factory = await ethers.getContractAt(
            ["function getPair(address tokenA, address tokenB) external view returns (address pair)"],
            factoryAddress
        );
        const pairAddress = await factory.getPair(usdtAddress, tokenAddress);
        console.log("   Pair地址:", pairAddress);

        console.log("\n✅ 初始流动性添加完成！");
        console.log("\n📌 请更新 MAXToken 的 pair 地址:");
        console.log(`   await token.initialize("${pairAddress}", ...)`);
    } catch (error: any) {
        console.error("❌ 添加流动性失败:", error.message);
        if (error.data) {
            console.error("   错误数据:", error.data);
        }
        process.exit(1);
    }
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });

