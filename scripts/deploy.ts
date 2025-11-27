import hre from "hardhat";
import * as dotenv from "dotenv";

const { ethers } = hre;

dotenv.config();

const USDT_DECIMALS = 18;

// BSC链地址配置
const BSC_ADDRESSES = {
    // 本地网络地址（从 uniswap-v2 部署获取）
    localnet: {
        USDT: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512", // MockUSDT (本地部署)
        ROUTER: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9", // UniswapV2Router02 (本地部署)
        FACTORY: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0", // UniswapV2Factory (本地部署)
    },
    // 测试网地址
    testnet: {
        USDT: "0x337610d27c682E347C9cD60BD4b3b107C9d34dDd", // BSC Testnet USDT
        ROUTER: "0xD99D1c33F9fC3444f8101754aBC46c52416550D1", // PancakeSwap Router V2 Testnet
        FACTORY: "0x6725F303b657a9451d8BA641348b6761A6CC7a17", // PancakeSwap Factory Testnet
    },
    // 主网地址
    mainnet: {
        USDT: "0x55d398326f99059fF775485246999027B3197955", // BSC Mainnet USDT
        ROUTER: "0x10ED43C718714eb63d5aA57B78B54704E256024E", // PancakeSwap Router V2 Mainnet
        FACTORY: "0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73", // PancakeSwap Factory Mainnet
    },
};

// 代币分配配置
const TOKEN_DISTRIBUTION = {
    NFT_PRIVATE_SALE_Cnt: ethers.parseEther("1050000"), // 105万给NFT私募
    PROJECT_WALLET_Cnt: ethers.parseEther("19950000"), // 1995万给项目方
    TOTAL_SUPPLY: ethers.parseEther("21000000"), // 总供应量2100万
};

async function main() {
    console.log("🚀 开始部署 MAX 协议合约...\n");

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

    console.log("📋 部署信息:");
    console.log("  网络:", network.name);
    console.log("  链ID:", chainId.toString());
    console.log("  网络类型:", isLocalnet ? "本地网络" : isTestnet ? "测试网" : "主网");
    console.log("  部署账户:", deployer.address);
    console.log("  账户余额:", ethers.formatEther(await ethers.provider.getBalance(deployer.address)), "BNB\n");
    const projectWallet = process.env.PROJECT_WALLET || deployer.address;
    const usdtAddress = process.env.USDT_ADDRESS || addresses.USDT;

    console.log("📝 使用配置:");
    console.log("  USDT地址:", usdtAddress);
    console.log("  Router地址:", addresses.ROUTER);
    console.log("  Factory地址:", addresses.FACTORY);
    console.log("  项目方地址:", projectWallet);
    console.log("  USDT精度:", USDT_DECIMALS, "位");
    console.log("");

    // 1. 部署 MAXReferral
    console.log("1️⃣  部署 MAXReferral...");
    const MAXReferral = await ethers.getContractFactory("MAXReferral");
    const referral = await MAXReferral.deploy(projectWallet);
    await referral.waitForDeployment();
    const referralAddress = await referral.getAddress();
    console.log("   ✅ MAXReferral 部署成功:", referralAddress);

    // 2. 部署 MAXToken
    console.log("\n2️⃣  部署 MAXToken...");
    const MAXToken = await ethers.getContractFactory("MAXToken");
    const token = await MAXToken.deploy(projectWallet);
    await token.waitForDeployment();
    const tokenAddress = await token.getAddress();
    console.log("   ✅ MAXToken 部署成功:", tokenAddress);

    // 3. 创建 PancakeSwap Pair
    console.log("\n3️⃣  创建 PancakeSwap Pair...");
    let pairAddress = ethers.ZeroAddress;

    // 获取 Factory 实例
    const factory = await ethers.getContractAt(
        ["function getPair(address tokenA, address tokenB) external view returns (address pair)",
            "function createPair(address tokenA, address tokenB) external returns (address pair)"],
        addresses.FACTORY
    );

    // 尝试获取已存在的 Pair
    if (!isLocalnet) {
        pairAddress = await factory.getPair(usdtAddress, tokenAddress);
    }

    if (pairAddress === ethers.ZeroAddress) {
        // if (isLocalnet) {
        // 本地网络：自动创建 Pair
        console.log("   📦 本地网络：自动创建 Pair...");
        try {
            const createPairTx = await factory.createPair(usdtAddress, tokenAddress);
            await createPairTx.wait();
            pairAddress = await factory.getPair(usdtAddress, tokenAddress);
            if (pairAddress !== ethers.ZeroAddress) {
                console.log("   ✅ Pair 创建成功:", pairAddress);
            } else {
                console.log("   ⚠️  Pair 创建失败，将使用零地址，稍后需要添加流动性");
            }
        } catch (error: any) {
            console.log("   ⚠️  Pair 创建失败:", error.message);
            console.log("   📌 将使用零地址，稍后需要添加流动性来创建 Pair");
        }
        // } else {
        //     // 非本地网络：提示需要先添加流动性
        //     console.log("   ⚠️  Pair 不存在，需要先添加流动性来创建");
        //     console.log("   📌 请先调用 addInitialLiquidity 来创建 Pair");
        //     console.log("   ⚠️  注意：如果 Pair 不存在，MAXLiquidityVault 和 MAXToken 将使用零地址");
        //     console.log("   ⚠️  创建 Pair 后，需要重新部署或更新这些合约的 pair 地址");
        // }
    } else {
        console.log("   ✅ Pair 已存在:", pairAddress);
    }

    // 4. 部署 MAXNFT
    console.log("\n4️⃣  部署 MAXNFT...");
    const MAXNFT = await ethers.getContractFactory("MAXNFT");
    const nft = await MAXNFT.deploy(projectWallet);
    await nft.waitForDeployment();
    const nftAddress = await nft.getAddress();
    console.log("   ✅ MAXNFT 部署成功:", nftAddress);

    // 5. 部署 MAXStake
    console.log("\n5️⃣  部署 MAXStake...");
    const MAXStake = await ethers.getContractFactory("MAXStake");
    const stake = await MAXStake.deploy(projectWallet);
    await stake.waitForDeployment();
    const stakeAddress = await stake.getAddress();
    console.log("   ✅ MAXStake 部署成功:", stakeAddress);

    // 6. 部署 MAXLiquidityVault
    console.log("\n6️⃣  部署 MAXLiquidityVault...");
    const MAXLiquidityVault = await ethers.getContractFactory("MAXLiquidityVault");
    const vault = await MAXLiquidityVault.deploy(projectWallet);
    await vault.waitForDeployment();
    const vaultAddress = await vault.getAddress();
    console.log("   ✅ MAXLiquidityVault 部署成功:", vaultAddress);

    // 7. 初始化所有合约（解决循环依赖）
    console.log("\n7️⃣  初始化所有合约...");

    // 检查 pair 地址，如果为零则无法初始化
    if (pairAddress === ethers.ZeroAddress) {
        console.error("   ❌ 错误: Pair 地址为零，无法初始化合约");
        console.error("   📌 解决方案:");
        console.error("      1. 如果是本地网络，请确保 Factory 地址正确，Pair 会自动创建");
        console.error("      2. 如果是测试网/主网，请先运行 addInitialLiquidity.ts 创建 Pair");
        console.error("      3. 或者手动调用 Factory.createPair() 创建 Pair");
        throw new Error("Pair 地址为零，无法初始化合约");
    }

    // 7.1 初始化 MAXReferral（设置授权调用者：MAXToken 和 MAXLiquidityVault）
    console.log("   7.1 初始化 MAXReferral...");
    const initReferralTx = await referral.initialize([tokenAddress, vaultAddress], vaultAddress);
    await initReferralTx.wait();
    console.log("   ✅ MAXReferral 初始化成功");
    console.log("   ✅ 已授权 MAXToken 调用 MAXReferral.bind");
    console.log("   ✅ 已授权 MAXLiquidityVault 调用 MAXReferral");

    // 7.2 初始化 MAXNFT（设置授权调用者：MAXLiquidityVault）
    console.log("   7.2 初始化 MAXNFT...");
    const initNFTTx = await nft.initialize(tokenAddress, usdtAddress, [vaultAddress]);
    await initNFTTx.wait();
    console.log("   ✅ MAXNFT 初始化成功");
    console.log("   ✅ 已授权 MAXLiquidityVault 调用 MAXNFT");

    // 7.3 初始化 MAXStake
    console.log("   7.3 初始化 MAXStake...");
    const initStakeTx = await stake.initialize(tokenAddress, vaultAddress);
    await initStakeTx.wait();
    console.log("   ✅ MAXStake 初始化成功");

    // 7.4 初始化 MAXLiquidityVault
    console.log("   7.4 初始化 MAXLiquidityVault...");
    const initVaultTx = await vault.initialize(
        tokenAddress,
        referralAddress,
        nftAddress,
        stakeAddress,
        usdtAddress,
        addresses.ROUTER,
        pairAddress
    );
    await initVaultTx.wait();
    console.log("   ✅ MAXLiquidityVault 初始化成功");

    // 7.5 初始化 MAXToken（包含初始铸造）
    console.log("   7.5 初始化 MAXToken（包含初始铸造）...");
    console.log("       - 设置合约地址");
    console.log("       - 铸造105万给NFT合约");
    console.log("       - 铸造1995万给项目方");
    const initTokenTx = await token.initialize(
        addresses.ROUTER,
        pairAddress,
        referralAddress,
        nftAddress,
        vaultAddress,
        stakeAddress,
        projectWallet
    );
    await initTokenTx.wait();
    console.log("   ✅ MAXToken 初始化成功");
    console.log("   ✅ 已铸造", ethers.formatEther(TOKEN_DISTRIBUTION.NFT_PRIVATE_SALE_Cnt), "MAX 给 NFT 合约");
    console.log("   ✅ 已铸造", ethers.formatEther(TOKEN_DISTRIBUTION.PROJECT_WALLET_Cnt), "MAX 给项目方");

    // 11. 部署 MAXExplorerView
    console.log("\n1️⃣1️⃣  部署 MAXExplorerView...");
    const MAXExplorerView = await ethers.getContractFactory("MAXExplorerView");
    const explorerView = await MAXExplorerView.deploy(
        tokenAddress,
        nftAddress,
        vaultAddress,
        stakeAddress,
        referralAddress
    );
    await explorerView.waitForDeployment();
    const explorerViewAddress = await explorerView.getAddress();
    console.log("   ✅ MAXExplorerView 部署成功:", explorerViewAddress);

    // 12. 开启入金开关
    console.log("\n1️⃣2️⃣  开启入金开关...");
    const depositSwitchKey = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
    const switchTx = await vault.setSwitch(depositSwitchKey, true);
    await switchTx.wait();
    console.log("   ✅ 入金开关已开启");

    // 输出部署摘要
    console.log("\n" + "=".repeat(60));
    console.log("📊 部署摘要");
    console.log("=".repeat(60));
    console.log("MAXReferral:      ", referralAddress);
    console.log("MAXToken:         ", tokenAddress);
    console.log("MAXNFT:           ", nftAddress);
    console.log("MAXStake:         ", stakeAddress);
    console.log("MAXLiquidityVault: ", vaultAddress);
    console.log("MAXExplorerView:  ", explorerViewAddress);
    console.log("PancakeSwap Pair: ", pairAddress !== ethers.ZeroAddress ? pairAddress : "需要创建");
    console.log("=".repeat(60));

    // 保存部署地址到文件
    const deploymentInfo = {
        network: network.name,
        chainId: network.chainId.toString(),
        deployer: deployer.address,
        projectWallet: projectWallet,
        contracts: {
            MAXReferral: referralAddress,
            MAXToken: tokenAddress,
            MAXNFT: nftAddress,
            MAXStake: stakeAddress,
            MAXLiquidityVault: vaultAddress,
            MAXExplorerView: explorerViewAddress,
            PancakeSwapPair: pairAddress !== ethers.ZeroAddress ? pairAddress : "需要创建",
        },
        addresses: {
            USDT: usdtAddress,
            ROUTER: addresses.ROUTER,
            FACTORY: addresses.FACTORY,
            USDT_DECIMALS,
        },
        tokenDistribution: {
            NFT_PRIVATE_SALE: TOKEN_DISTRIBUTION.NFT_PRIVATE_SALE_Cnt.toString(),
            PROJECT_WALLET: TOKEN_DISTRIBUTION.PROJECT_WALLET_Cnt.toString(),
            TOTAL_SUPPLY: TOKEN_DISTRIBUTION.TOTAL_SUPPLY.toString(),
        },
    };

    const fs = require("fs");
    const path = require("path");
    const deploymentPath = path.join(__dirname, `../deployments/${network.name}-addresses.json`);
    fs.mkdirSync(path.dirname(deploymentPath), { recursive: true });
    fs.writeFileSync(deploymentPath, JSON.stringify(deploymentInfo, null, 2));
    console.log("\n💾 部署信息已保存到:", deploymentPath);

    console.log("\n✅ 部署完成！");
    console.log("\n📌 后续步骤:");
    if (pairAddress === ethers.ZeroAddress) {
        console.log("   ⚠️  重要：Pair 地址为零，需要完成以下步骤：");
        console.log("   1. 运行 addInitialLiquidity.ts 添加初始流动性创建 Pair");
        console.log("   2. 获取 Pair 地址后，需要更新以下合约：");
        console.log("      - MAXLiquidityVault: pair 在构造函数中设置，无法更新，需要重新部署");
        console.log("      - MAXToken: pair 在 initialize 中设置，无法更新，需要重新部署");
        console.log("   3. 或者：先创建 Pair，然后再运行此部署脚本");
    } else {
        console.log("   1. ✅ Pair 已存在，所有合约已正确配置");
        console.log("   2. 验证所有合约的配置是否正确");
        console.log("   3. 在区块浏览器上验证合约");
    }
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });

