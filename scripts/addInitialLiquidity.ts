import hre from "hardhat";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

const { ethers } = hre;

dotenv.config();

const USDT_DECIMALS = 18;

/**
 * 从部署文件中读取地址
 * @param networkName 网络名称
 * @returns 地址对象或 null
 */
function loadAddressesFromFile(networkName: string): any {
    try {
        const filePath = path.join(__dirname, `../deployments/${networkName}-addresses.json`);
        if (fs.existsSync(filePath)) {
            const fileContent = fs.readFileSync(filePath, 'utf8');
            return JSON.parse(fileContent);
        }
    } catch (error) {
        // 文件不存在或解析失败，返回 null
    }
    return null;
}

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

    // 尝试从部署文件读取地址
    const deployedAddresses = loadAddressesFromFile(network.name);
    const addressesFromFile = deployedAddresses ? {
        MAXToken: deployedAddresses.contracts?.MAXToken,
        USDT: deployedAddresses.addresses?.USDT,
        ROUTER: deployedAddresses.addresses?.ROUTER,
        FACTORY: deployedAddresses.addresses?.FACTORY,
    } : null;

    // 获取网络地址配置（作为后备）
    let addresses;
    if (isLocalnet) {
        addresses = BSC_ADDRESSES.localnet;
    } else if (isTestnet) {
        addresses = BSC_ADDRESSES.testnet;
    } else {
        addresses = BSC_ADDRESSES.mainnet;
    }

    // 从文件、配置、环境变量或命令行参数获取合约地址
    // 优先级：文件 > 配置 > 环境变量 > 命令行参数
    const tokenAddress = addressesFromFile?.MAXToken ||
        (addresses.MAXToken && addresses.MAXToken !== ethers.ZeroAddress ? addresses.MAXToken : null) ||
        process.env.TOKEN_ADDRESS ||
        process.argv[2];

    const usdtAddressFromArg = process.env.USDT_ADDRESS || process.argv[3];
    const usdtAmount = process.env.USDT_AMOUNT || process.argv[4] || "100000"; // 默认10万USDT（18位小数）
    const tokenAmount = process.env.TOKEN_AMOUNT || process.argv[5] || "1000000"; // 默认100万MAX

    // 获取 USDT 地址（优先级：环境变量/命令行参数 > 文件 > 配置）
    const usdtAddress = usdtAddressFromArg || addressesFromFile?.USDT || addresses.USDT;

    // 获取 Router 地址（优先级：文件 > 配置）
    const routerAddress = addressesFromFile?.ROUTER || addresses.ROUTER;

    // 获取 Factory 地址（优先级：文件 > 配置）
    const factoryAddress = addressesFromFile?.FACTORY || addresses.FACTORY;

    if (!tokenAddress || tokenAddress === ethers.ZeroAddress) {
        console.error("❌ 错误: 请提供 TOKEN_ADDRESS");
        console.error("   方式1: 在配置文件中设置 MAXToken 地址");
        console.error("   方式2: 设置环境变量 TOKEN_ADDRESS");
        console.error("   方式3: 作为第一个命令行参数传入");
        process.exit(1);
    }

    console.log("📋 配置信息:");
    console.log("  网络:", network.name);

    // 显示地址来源
    let tokenSource = "";
    if (addressesFromFile?.MAXToken && addressesFromFile.MAXToken === tokenAddress) {
        tokenSource = "(来自部署文件)";
    } else if (addresses.MAXToken && addresses.MAXToken === tokenAddress) {
        tokenSource = "(来自配置)";
    } else if (process.env.TOKEN_ADDRESS === tokenAddress) {
        tokenSource = "(来自环境变量)";
    } else {
        tokenSource = "(来自命令行参数)";
    }

    let usdtSource = "";
    if (usdtAddressFromArg) {
        usdtSource = "(自定义)";
    } else if (addressesFromFile?.USDT && addressesFromFile.USDT === usdtAddress) {
        usdtSource = "(来自部署文件)";
    } else {
        usdtSource = "(来自配置)";
    }

    console.log("  Token地址:", tokenAddress, tokenSource);
    console.log("  USDT地址:", usdtAddress, usdtSource);
    console.log("  Router地址:", routerAddress, addressesFromFile?.ROUTER ? "(来自部署文件)" : "(来自配置)");
    if (factoryAddress) {
        console.log("  Factory地址:", factoryAddress, addressesFromFile?.FACTORY ? "(来自部署文件)" : "(来自配置)");
    }
    console.log("  USDT数量:", usdtAmount);
    console.log("  MAX数量:", tokenAmount);
    console.log("");

    // 获取合约实例
    const token = await ethers.getContractAt("MAXToken", tokenAddress);
    const usdt = await ethers.getContractAt("MockUSDT", usdtAddress);
    const router = await ethers.getContractAt("IPancakeRouter", routerAddress);

    // 检查余额
    const usdtBalance = await usdt.balanceOf(deployer.address);
    const tokenBalance = await token.balanceOf(deployer.address);

    // 检查 USDT 的小数位数（当前协议统一使用 18 位小数）
    let usdtDecimals = USDT_DECIMALS;
    try {
        const usdtDecimalsValue = await usdt.decimals();
        usdtDecimals = Number(usdtDecimalsValue);
        if (usdtDecimals !== USDT_DECIMALS) {
            console.warn(`⚠️  检测到 USDT 精度为 ${usdtDecimals}，将按照 ${USDT_DECIMALS} 处理`);
            usdtDecimals = USDT_DECIMALS;
        }
    } catch (e) {
        // 如果无法获取 decimals，默认使用 18
        usdtDecimals = USDT_DECIMALS;
    }

    console.log("💰 账户余额:");
    console.log("  USDT余额:", ethers.formatUnits(usdtBalance, usdtDecimals), `(精度: ${usdtDecimals})`);
    console.log("  MAX余额:", ethers.formatEther(tokenBalance));
    console.log("");

    const usdtAmountWei = ethers.parseUnits(usdtAmount, usdtDecimals);
    const tokenAmountWei = ethers.parseEther(tokenAmount);

    if (usdtBalance < usdtAmountWei) {
        // 如果是本地网络，尝试使用 mint 函数增加余额
        if (isLocalnet) {
            console.log("⚠️  USDT余额不足，尝试在本地网络自动 mint...");
            try {
                // 检查是否是 MockUSDT（有 mint 函数）
                const usdtContract = await ethers.getContractAt(
                    ["function mint(address to, uint256 amount) external"],
                    usdtAddress
                );

                // 计算需要 mint 的数量（至少是所需数量的 2 倍，确保有足够余额）
                const mintAmount = usdtAmountWei * BigInt(2);
                const mintTx = await (usdtContract as any).mint(deployer.address, mintAmount);
                await mintTx.wait();

                const newBalance = await usdt.balanceOf(deployer.address);
                console.log("   ✅ 已自动 mint USDT");
                console.log("   💰 新余额:", ethers.formatUnits(newBalance, usdtDecimals), "USDT");

                if (newBalance < usdtAmountWei) {
                    console.error("❌ 错误: mint 后 USDT 余额仍然不足");
                    process.exit(1);
                }
            } catch (error: any) {
                console.error("❌ 错误: USDT余额不足，且无法自动 mint");
                console.error("   原因:", error.message);
                console.error("   解决方案:");
                console.error("   1. 确保运行脚本的账户是部署 MockUSDT 的账户");
                console.error("   2. 或手动调用 MockUSDT.mint() 给当前账户 mint USDT");
                console.error("   3. 或从部署账户转账 USDT 到当前账户");
                process.exit(1);
            }
        } else {
            console.error("❌ 错误: USDT余额不足");
            console.error("   当前余额:", ethers.formatUnits(usdtBalance, usdtDecimals), "USDT");
            console.error("   所需余额:", ethers.formatUnits(usdtAmountWei, usdtDecimals), "USDT");
            process.exit(1);
        }
    }

    if (tokenBalance < tokenAmountWei) {
        console.error("❌ 错误: MAX代币余额不足");
        process.exit(1);
    }

    // 授权
    console.log("1️⃣  授权 USDT...");
    const usdtApproveTx = await usdt.approve(routerAddress, usdtAmountWei);
    await usdtApproveTx.wait();
    console.log("   ✅ USDT 授权成功");

    console.log("\n2️⃣  授权 MAX Token...");
    const tokenApproveTx = await token.approve(routerAddress, tokenAmountWei);
    await tokenApproveTx.wait();
    console.log("   ✅ MAX Token 授权成功");

    // 添加流动性
    console.log("\n3️⃣  添加流动性...");
    const deadline = Math.floor(Date.now() / 1000) + 60 * 20; // 20分钟后过期

    try {
        const addLiquidityTx = await (router as any).connect(deployer).addLiquidity(
            usdtAddress,
            tokenAddress,
            usdtAmountWei,
            tokenAmountWei,
            (usdtAmountWei * BigInt(80)) / BigInt(100), // 20% 滑点容忍
            (tokenAmountWei * BigInt(80)) / BigInt(100), // 20% 滑点容忍
            deployer.address,
            deadline
        );

        const receipt = await addLiquidityTx.wait();
        console.log("   ✅ 流动性添加成功");
        console.log("   交易哈希:", receipt?.hash);

        // 获取Pair地址（优先使用文件/配置中的 FACTORY，否则从 Router 获取）
        const finalFactoryAddress = factoryAddress || await router.factory();
        const factory = await ethers.getContractAt(
            ["function getPair(address tokenA, address tokenB) external view returns (address pair)"],
            finalFactoryAddress
        );
        const pairAddress = await factory.getPair(usdtAddress, tokenAddress);
        console.log("   Pair地址:", pairAddress);

        //现在的储备量
        const pair = await ethers.getContractAt("IPancakePair", pairAddress);
        const { reserve0, reserve1 } = await pair.getReserves();
        const token0 = await pair.token0();
        const token1 = await pair.token1();
        const usdtIsToken0 = token0.toLowerCase() === usdtAddress.toLowerCase();
        const usdtReserve = usdtIsToken0 ? reserve0 : reserve1;
        const maxReserve = usdtIsToken0 ? reserve1 : reserve0;
        console.log("   USDT储备量:", ethers.formatUnits(usdtReserve, usdtDecimals));
        console.log("   MAX储备量:", ethers.formatEther(maxReserve));
        console.log("\n✅ 初始流动性添加完成！");
        console.log("\n📌 注意：如果 MAXToken 尚未初始化，请运行部署脚本的初始化步骤");
        console.log("   或手动调用 token.initialize() 设置 pair 地址");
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

