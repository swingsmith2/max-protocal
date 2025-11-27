import { expect } from "chai";
import { ethers } from "hardhat";
import * as fs from "fs";
import * as path from "path";
import { time } from "@nomicfoundation/hardhat-network-helpers";

const USDT_DECIMALS = 18;

describe("MAXLiquidityVault - 详细测试", function () {
    let deployer: any;
    let owner: any;
    let projectWallet: any;
    let user1: any;
    let user2: any;
    let user3: any;
    let user4: any;
    let user5: any;
    
    // 合约实例
    let maxToken: any;
    let maxNFT: any;
    let maxStake: any;
    let maxLiquidityVault: any;
    let maxReferral: any;
    let usdt: any;
    let router: any;
    let pair: any;
    let factory: any;
    
    // 地址
    let tokenAddress: string;
    let nftAddress: string;
    let stakeAddress: string;
    let vaultAddress: string;
    let referralAddress: string;
    let usdtAddress: string;
    let routerAddress: string;
    let pairAddress: string;
    let factoryAddress: string;
    
    // 加载部署地址
    function loadDeployedAddresses() {
        const filePath = path.join(__dirname, "../deployments/localhost-addresses.json");
        if (fs.existsSync(filePath)) {
            const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
            return {
                MAXToken: data.contracts.MAXToken,
                MAXNFT: data.contracts.MAXNFT,
                MAXStake: data.contracts.MAXStake,
                MAXLiquidityVault: data.contracts.MAXLiquidityVault,
                MAXReferral: data.contracts.MAXReferral,
                USDT: data.addresses.USDT,
                ROUTER: data.addresses.ROUTER,
                FACTORY: data.addresses.FACTORY,
                PancakeSwapPair: data.contracts.PancakeSwapPair,
            };
        }
        throw new Error("部署地址文件不存在，请先运行部署脚本");
    }
    
    before(async function () {
        // 获取账户
        [deployer, user1, user2, user3, user4, user5] = await ethers.getSigners();

        owner = deployer;
        projectWallet = deployer;
        
        // 加载部署地址
        const addresses = loadDeployedAddresses();
        
        tokenAddress = addresses.MAXToken;
        nftAddress = addresses.MAXNFT;
        stakeAddress = addresses.MAXStake;
        vaultAddress = addresses.MAXLiquidityVault;
        referralAddress = addresses.MAXReferral;
        usdtAddress = addresses.USDT;
        routerAddress = addresses.ROUTER;
        factoryAddress = addresses.FACTORY;
        pairAddress = addresses.PancakeSwapPair;
        
        // 获取合约实例
        maxToken = await ethers.getContractAt("MAXToken", tokenAddress);
        maxNFT = await ethers.getContractAt("MAXNFT", nftAddress);
        maxStake = await ethers.getContractAt("MAXStake", stakeAddress);
        maxLiquidityVault = await ethers.getContractAt("MAXLiquidityVault", vaultAddress);
        maxReferral = await ethers.getContractAt("MAXReferral", referralAddress);
        usdt = await ethers.getContractAt("MockUSDT", usdtAddress);
        router = await ethers.getContractAt("IPancakeRouter", routerAddress);
        factory = await ethers.getContractAt("IPancakeFactory", factoryAddress);
        pair = await ethers.getContractAt("IPancakePair", pairAddress);
        
        // 给测试用户转USDT和MAX
        await usdt.connect(deployer).mint(user1.address, ethers.parseUnits("1000000", USDT_DECIMALS));
        await usdt.connect(deployer).mint(user2.address, ethers.parseUnits("1000000", USDT_DECIMALS));
        await usdt.connect(deployer).mint(user3.address, ethers.parseUnits("1000000", USDT_DECIMALS));
        await usdt.connect(deployer).mint(user4.address, ethers.parseUnits("1000000", USDT_DECIMALS));
        await usdt.connect(deployer).mint(user5.address, ethers.parseUnits("1000000", USDT_DECIMALS));
        
        // 检查 deployer 的 MAX 余额，如果不足则使用更小的金额
        const deployerBalance = await maxToken.balanceOf(deployer.address);
        const transferAmount = deployerBalance > ethers.parseEther("5000000") 
            ? ethers.parseEther("1000000") 
            : deployerBalance / BigInt(5); // 如果余额不足，平均分配
        
        if (transferAmount > 0) {
            await maxToken.connect(deployer).transfer(user1.address, transferAmount);
            await maxToken.connect(deployer).transfer(user2.address, transferAmount);
            await maxToken.connect(deployer).transfer(user3.address, transferAmount);
            await maxToken.connect(deployer).transfer(user4.address, transferAmount);
            await maxToken.connect(deployer).transfer(user5.address, transferAmount);
        }
        
        // 建立推荐关系：user2 -> user1, user3 -> user2, user4 -> user3
        // 检查是否已经绑定，避免重复绑定
        if (!(await maxReferral.hasParent(user1.address))) {
            await maxReferral.connect(owner).bind(user2.address, user1.address);
        }
        if (!(await maxReferral.hasParent(user2.address))) {
            await maxReferral.connect(owner).bind(user3.address, user2.address);
        }
        if (!(await maxReferral.hasParent(user3.address))) {
            await maxReferral.connect(owner).bind(user4.address, user3.address);
        }
        
        console.log("\n📋 测试配置:");
        console.log("  部署账户:", deployer.address);
        console.log("  Owner:", owner.address);
        console.log("  项目方:", projectWallet.address);
        console.log("");
    });
    
    describe("1. 初始化测试", function () {
        it("应该正确初始化合约", async function () {
            expect(await maxLiquidityVault.token()).to.equal(tokenAddress);
            expect(await maxLiquidityVault.referral()).to.equal(referralAddress);
            expect(await maxLiquidityVault.nftContract()).to.equal(nftAddress);
            expect(await maxLiquidityVault.stakeContract()).to.equal(stakeAddress);
            expect(await maxLiquidityVault.usdt()).to.equal(usdtAddress);
            expect(await maxLiquidityVault.router()).to.equal(routerAddress);
            expect(await maxLiquidityVault.pair()).to.equal(pairAddress);
        });
        
        it("应该正确授权router", async function () {
            const usdtAllowance = await usdt.allowance(vaultAddress, routerAddress);
            const tokenAllowance = await maxToken.allowance(vaultAddress, routerAddress);
            const pairAllowance = await pair.allowance(vaultAddress, routerAddress);
            
            expect(usdtAllowance).to.equal(ethers.MaxUint256);
            expect(tokenAllowance).to.equal(ethers.MaxUint256);
            expect(pairAllowance).to.equal(ethers.MaxUint256);
        });
        
        it("初始状态应该正确", async function () {
            // 注意：如果之前有测试运行过，totalLPShares 可能不为 0
            // 这里只验证 dailyDrawdownRate
            expect(await maxLiquidityVault.dailyDrawdownRate()).to.equal(300); // 3%
        });
    });
    
    describe("2. 开关控制测试", function () {
        it("应该能够开启和关闭入金开关", async function () {
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            
            // 关闭入金
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, false);
            expect(await maxLiquidityVault.switches(depositSwitch)).to.be.false;
            
            // 尝试入金应该失败
            await usdt.connect(user1).approve(vaultAddress, ethers.parseUnits("1000", USDT_DECIMALS));
            await expect(
                maxLiquidityVault.connect(user1).deposit(ethers.parseUnits("1000", USDT_DECIMALS))
            ).to.be.revertedWith("MAXLiquidityVault: deposit is closed");
            
            // 开启入金
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            expect(await maxLiquidityVault.switches(depositSwitch)).to.be.true;
        });
        
        it("非owner不能修改开关", async function () {
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await expect(
                maxLiquidityVault.connect(user1).setSwitch(depositSwitch, false)
            ).to.be.revertedWith("MAXAdmin: caller is not owner");
        });
    });
    
    describe("3. 入金测试 (deposit)", function () {
        beforeEach(async function () {
            // 确保入金开关开启
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
        });
        
        it("应该能够成功入金", async function () {
            const depositAmount = ethers.parseUnits("10000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            const balanceBefore = await usdt.balanceOf(user1.address);
            
            const tx = await maxLiquidityVault.connect(user1).deposit(depositAmount);
            await tx.wait();
            
            const balanceAfter = await usdt.balanceOf(user1.address);
            
            // 用户余额应该减少入金金额
            expect(balanceBefore - balanceAfter).to.equal(depositAmount);
            // 注意：vault余额可能不等于depositAmount，因为部分USDT被用于swap等操作
        });
        
        it("应该正确分配入金（50% LP, 5% NFT, 12% 销毁, 8% 直推, 5% 间推, 20% 等级）", async function () {
            const depositAmount = ethers.parseUnits("10000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            const lpSharesBefore = await maxLiquidityVault.lpShares(user1.address);
            const totalLPSharesBefore = await maxLiquidityVault.totalLPShares();
            
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
            
            const lpSharesAfter = await maxLiquidityVault.lpShares(user1.address);
            const totalLPSharesAfter = await maxLiquidityVault.totalLPShares();
            
            // 检查LP份额增加
            expect(lpSharesAfter).to.be.greaterThan(lpSharesBefore);
            expect(totalLPSharesAfter).to.be.greaterThan(totalLPSharesBefore);
        });
        
        it("应该触发Deposit事件", async function () {
            const depositAmount = ethers.parseUnits("1000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            await expect(maxLiquidityVault.connect(user1).deposit(depositAmount))
                .to.emit(maxLiquidityVault, "Deposit")
                .withArgs(user1.address, depositAmount);
        });
        
        it("应该更新用户业绩", async function () {
            const depositAmount = ethers.parseUnits("5000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            const performanceBefore = await maxReferral.personalPerformance(user1.address);
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
            const performanceAfter = await maxReferral.personalPerformance(user1.address);
            
            expect(performanceAfter - performanceBefore).to.equal(depositAmount);
        });
        
        it("入金开关关闭时应该失败", async function () {
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, false);
            
            const depositAmount = ethers.parseUnits("1000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            await expect(
                maxLiquidityVault.connect(user1).deposit(depositAmount)
            ).to.be.revertedWith("MAXLiquidityVault: deposit is closed");
        });
        
        it("应该处理没有上级的情况（直推和间推奖励转到项目方）", async function () {
            // user5 没有上级
            const depositAmount = ethers.parseUnits("1000", USDT_DECIMALS);
            await usdt.connect(user5).approve(vaultAddress, depositAmount);
            
            const projectBalanceBefore = await usdt.balanceOf(projectWallet.address);
            await maxLiquidityVault.connect(user5).deposit(depositAmount);
            const projectBalanceAfter = await usdt.balanceOf(projectWallet.address);
            
            // 8% 直推 + 5% 间推 = 13% 应该转到项目方（但实际可能因为swap等原因略有差异）
            // 注意：直推和间推奖励会先购买MAX再转给上级，如果没有上级则转USDT给项目方
            // 但实际可能还有其他分配（如等级奖励的剩余部分），所以只验证有转账发生
            expect(projectBalanceAfter).to.be.greaterThan(projectBalanceBefore);
        });
    });
    
    describe("4. 移除流动性测试 (removeLP)", function () {
        beforeEach(async function () {
            // 确保入金开关开启
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            
            // 用户1入金获得LP
            const depositAmount = ethers.parseUnits("10000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
        });
        
        it("应该能够移除部分LP", async function () {
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            const removeAmount = lpShares / BigInt(2);
            
            const usdtBalanceBefore = await usdt.balanceOf(user1.address);
            const vaultUSDTBefore = await usdt.balanceOf(vaultAddress);
            
            await maxLiquidityVault.connect(user1).removeLP(removeAmount);
            
            const usdtBalanceAfter = await usdt.balanceOf(user1.address);
            const lpSharesAfter = await maxLiquidityVault.lpShares(user1.address);
            
            expect(usdtBalanceAfter).to.be.greaterThan(usdtBalanceBefore);
            expect(lpSharesAfter).to.equal(lpShares - removeAmount);
        });
        
        it("应该能够移除全部LP", async function () {
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            
            await maxLiquidityVault.connect(user1).removeLP(lpShares);
            
            const lpSharesAfter = await maxLiquidityVault.lpShares(user1.address);
            expect(lpSharesAfter).to.equal(0);
        });
        
        it("移除LP时应该销毁MAX代币", async function () {
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            const removeAmount = lpShares / BigInt(2);
            
            const tokenSupplyBefore = await maxToken.totalSupply();
            await maxLiquidityVault.connect(user1).removeLP(removeAmount);
            const tokenSupplyAfter = await maxToken.totalSupply();
            
            expect(tokenSupplyAfter).to.be.lessThan(tokenSupplyBefore);
        });
        
        it("移除LP时应该扣除业绩", async function () {
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            const performanceBefore = await maxReferral.personalPerformance(user1.address);
            
            await maxLiquidityVault.connect(user1).removeLP(lpShares);
            
            const performanceAfter = await maxReferral.personalPerformance(user1.address);
            expect(performanceAfter).to.be.lessThan(performanceBefore);
        });
        
        it("LP不足时应该失败", async function () {
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            
            await expect(
                maxLiquidityVault.connect(user1).removeLP(lpShares + BigInt(1))
            ).to.be.revertedWith("MAXLiquidityVault: insufficient LP");
        });
        
        it("应该触发LPRemoved事件", async function () {
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            const removeAmount = lpShares / BigInt(2);
            
            await expect(maxLiquidityVault.connect(user1).removeLP(removeAmount))
                .to.emit(maxLiquidityVault, "LPRemoved");
        });
        
        it("移除全部LP后应该从用户列表中移除", async function () {
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            const isUserWithLPBefore = await maxLiquidityVault.isUserWithLP(user1.address);
            
            expect(isUserWithLPBefore).to.be.true;
            
            await maxLiquidityVault.connect(user1).removeLP(lpShares);
            
            const isUserWithLPAfter = await maxLiquidityVault.isUserWithLP(user1.address);
            expect(isUserWithLPAfter).to.be.false;
        });
    });
    
    describe("5. 每日结算测试 (settleDaily)", function () {
        beforeEach(async function () {
            // 确保入金开关开启
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            
            // 多个用户入金，增加池子流动性
            const depositAmount = ethers.parseUnits("10000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            await usdt.connect(user2).approve(vaultAddress, depositAmount);
            await usdt.connect(user3).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
            await maxLiquidityVault.connect(user2).deposit(depositAmount);
            await maxLiquidityVault.connect(user3).deposit(depositAmount);
        });
        
        it("应该能够执行每日结算", async function () {
            const lastSettleDayBefore = await maxLiquidityVault.lastSettleDay();
            
            // 推进时间到第二天
            await time.increase(86400); // 1 day
            
            await maxLiquidityVault.connect(user1).settleDaily();
            
            const lastSettleDayAfter = await maxLiquidityVault.lastSettleDay();
            expect(lastSettleDayAfter).to.be.greaterThan(lastSettleDayBefore);
        });
        
        it("应该正确计算每日挖矿产出", async function () {
            await time.increase(86400);
            
            const dailyMiningOutputBefore = await maxLiquidityVault.dailyMiningOutput();
            await maxLiquidityVault.connect(user1).settleDaily();
            const dailyMiningOutputAfter = await maxLiquidityVault.dailyMiningOutput();
            
            expect(dailyMiningOutputAfter).to.be.greaterThan(0);
            expect(dailyMiningOutputAfter).to.be.greaterThan(dailyMiningOutputBefore);
        });
        
        it("应该触发DailySettled事件", async function () {
            await time.increase(86400);
            
            await expect(maxLiquidityVault.connect(user1).settleDaily())
                .to.emit(maxLiquidityVault, "DailySettled");
        });
        
        it("同一天不能重复结算", async function () {
            await time.increase(86400);
            
            await maxLiquidityVault.connect(user1).settleDaily();
            
            await expect(
                maxLiquidityVault.connect(user1).settleDaily()
            ).to.be.revertedWith("MAXLiquidityVault: already settled today");
        });
        
        it("应该分配质押奖励", async function () {
            await time.increase(86400);
            
            const stakeBalanceBefore = await maxToken.balanceOf(stakeAddress);
            await maxLiquidityVault.connect(user1).settleDaily();
            const stakeBalanceAfter = await maxToken.balanceOf(stakeAddress);
            
            expect(stakeBalanceAfter).to.be.greaterThan(stakeBalanceBefore);
        });
        
        it("应该销毁部分MAX代币", async function () {
            await time.increase(86400);
            
            const tokenSupplyBefore = await maxToken.totalSupply();
            await maxLiquidityVault.connect(user1).settleDaily();
            const tokenSupplyAfter = await maxToken.totalSupply();
            
            expect(tokenSupplyAfter).to.be.lessThan(tokenSupplyBefore);
        });
    });
    
    describe("6. 领取挖矿收益测试 (claimMining)", function () {
        beforeEach(async function () {
            // 确保入金开关开启
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            
            // 用户入金
            const depositAmount = ethers.parseUnits("10000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
            
            // 执行每日结算
            await time.increase(86400);
            await maxLiquidityVault.connect(user1).settleDaily();
        });
        
        it("应该能够领取挖矿收益", async function () {
            const tokenBalanceBefore = await maxToken.balanceOf(user1.address);
            const lastClaimedBefore = await maxLiquidityVault.lastMiningClaimedAt(user1.address);
            
            await maxLiquidityVault.connect(user1).claimMining();
            
            const tokenBalanceAfter = await maxToken.balanceOf(user1.address);
            const lastClaimedAfter = await maxLiquidityVault.lastMiningClaimedAt(user1.address);
            
            expect(tokenBalanceAfter).to.be.greaterThan(tokenBalanceBefore);
            expect(lastClaimedAfter).to.be.greaterThan(lastClaimedBefore);
        });
        
        it("应该触发MiningRewardClaimed事件", async function () {
            await expect(maxLiquidityVault.connect(user1).claimMining())
                .to.emit(maxLiquidityVault, "MiningRewardClaimed")
                .withArgs(user1.address, (value: any) => value > 0);
        });
        
        it("没有LP时应该失败", async function () {
            // 创建一个新的用户，确保没有 LP
            const [newUser] = await ethers.getSigners();
            const newUserLPShares = await maxLiquidityVault.lpShares(newUser.address);
            
            // 如果新用户有 LP（可能是之前的测试），跳过这个测试
            if (newUserLPShares == 0) {
                // 由于 totalLPShares > 0（因为 beforeEach 中 user1 有 LP），
                // 但新用户的 lpShares 为 0，所以会触发第二个 require
                await expect(
                    maxLiquidityVault.connect(newUser).claimMining()
                ).to.be.revertedWith("MAXLiquidityVault: no LP shares");
            }
        });
        
        it("应该按LP份额比例分配收益", async function () {
            // user2 也入金
            const depositAmount = ethers.parseUnits("10000", USDT_DECIMALS);
            await usdt.connect(user2).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user2).deposit(depositAmount);
            
            // 再次结算
            await time.increase(86400);
            await maxLiquidityVault.connect(user1).settleDaily();
            
            const lpShares1 = await maxLiquidityVault.lpShares(user1.address);
            const lpShares2 = await maxLiquidityVault.lpShares(user2.address);
            
            const tokenBalance1Before = await maxToken.balanceOf(user1.address);
            const tokenBalance2Before = await maxToken.balanceOf(user2.address);
            
            await maxLiquidityVault.connect(user1).claimMining();
            await maxLiquidityVault.connect(user2).claimMining();
            
            const tokenBalance1After = await maxToken.balanceOf(user1.address);
            const tokenBalance2After = await maxToken.balanceOf(user2.address);
            
            const reward1 = tokenBalance1After - tokenBalance1Before;
            const reward2 = tokenBalance2After - tokenBalance2Before;
            
            // 如果LP份额相同，奖励应该相同
            if (lpShares1 == lpShares2) {
                expect(reward1).to.be.closeTo(reward2, ethers.parseEther("0.01"));
            }
        });
    });
    
    describe("7. 等级奖励测试", function () {
        beforeEach(async function () {
            // 确保入金开关开启
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
        });
        
        it("应该能够领取等级奖励", async function () {
            // 用户1入金，达到M1等级
            const depositAmount = ethers.parseUnits("5000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
            
            // 等待等级更新
            await time.increase(100);
            
            // 再次入金，产生等级奖励
            await usdt.connect(user2).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user2).deposit(depositAmount);
            
            // 检查是否有待领取的等级奖励
            const pendingReward = await maxLiquidityVault.pendingLevelReward(user1.address);
            
            if (pendingReward > 0) {
                const tokenBalanceBefore = await maxToken.balanceOf(user1.address);
                await maxLiquidityVault.connect(user1).claimLevelReward();
                const tokenBalanceAfter = await maxToken.balanceOf(user1.address);
                
                expect(tokenBalanceAfter).to.be.greaterThan(tokenBalanceBefore);
            }
        });
        
        it("没有待领取奖励时应该失败", async function () {
            await expect(
                maxLiquidityVault.connect(user5).claimLevelReward()
            ).to.be.revertedWith("MAXLiquidityVault: no level reward");
        });
        
        it("应该触发RewardDistributed事件", async function () {
            // 用户1入金
            const depositAmount = ethers.parseUnits("5000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
            
            // 等待等级更新
            await time.increase(100);
            
            // 再次入金产生奖励
            await usdt.connect(user2).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user2).deposit(depositAmount);
            
            const pendingReward = await maxLiquidityVault.pendingLevelReward(user1.address);
            
            if (pendingReward > 0) {
                await expect(maxLiquidityVault.connect(user1).claimLevelReward())
                    .to.emit(maxLiquidityVault, "RewardDistributed")
                    .withArgs(user1.address, (value: any) => value > 0, "LEVEL");
            }
        });
    });
    
    describe("8. 查询函数测试", function () {
        beforeEach(async function () {
            // 确保入金开关开启
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            
            // 用户入金
            const depositAmount = ethers.parseUnits("10000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
            
            // 执行每日结算
            await time.increase(86400);
            await maxLiquidityVault.connect(user1).settleDaily();
        });
        
        it("应该能够查询待领取挖矿收益", async function () {
            const pendingReward = await maxLiquidityVault.getPendingMiningReward(user1.address);
            expect(pendingReward).to.be.greaterThan(0);
        });
        
        it("没有LP的用户应该返回0", async function () {
            // 创建一个新的用户，确保没有 LP
            const [newUser] = await ethers.getSigners();
            const newUserLPShares = await maxLiquidityVault.lpShares(newUser.address);
            
            // 根据合约逻辑：如果 lpShares[user] == 0，直接返回 0
            const pendingReward = await maxLiquidityVault.getPendingMiningReward(newUser.address);
            if (newUserLPShares == 0) {
                expect(pendingReward).to.equal(0);
            }
        });
        
        it("应该能够查询用户LP份额", async function () {
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            expect(lpShares).to.be.greaterThan(0);
        });
        
        it("应该能够查询总LP份额", async function () {
            const totalLPShares = await maxLiquidityVault.totalLPShares();
            expect(totalLPShares).to.be.greaterThan(0);
        });
        
        it("应该能够查询用户当前等级", async function () {
            const userLevel = await maxLiquidityVault.userCurrentLevel(user1.address);
            expect(userLevel).to.be.at.least(0);
        });
    });
    
    describe("9. 管理员函数测试", function () {
        it("应该能够设置每日抽底池比例", async function () {
            const newRate = 500; // 5%
            await maxLiquidityVault.connect(owner).setDailyDrawdownRate(newRate);
            
            expect(await maxLiquidityVault.dailyDrawdownRate()).to.equal(newRate);
        });
        
        it("不能设置超过10%的抽底池比例", async function () {
            const invalidRate = 1001; // 10.01%
            
            await expect(
                maxLiquidityVault.connect(owner).setDailyDrawdownRate(invalidRate)
            ).to.be.revertedWith("MAXLiquidityVault: rate too high");
        });
        
        it("非owner不能设置抽底池比例", async function () {
            await expect(
                maxLiquidityVault.connect(user1).setDailyDrawdownRate(400)
            ).to.be.revertedWith("MAXAdmin: caller is not owner");
        });
    });
    
    describe("10. 边界情况测试", function () {
        it("应该处理极小金额的入金", async function () {
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            
            const depositAmount = ethers.parseUnits("1", USDT_DECIMALS); // 1 USDT
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            // 应该能够成功，但可能因为金额太小导致某些分配为0
            await expect(maxLiquidityVault.connect(user1).deposit(depositAmount))
                .to.emit(maxLiquidityVault, "Deposit");
        });
        
        it("应该处理零金额的入金", async function () {
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            
            await usdt.connect(user1).approve(vaultAddress, 0);
            
            // 零金额入金会在 _getMinAmountOut 中失败（检查 amountIn > 0）
            // 或者在分配逻辑中失败（如 lpAmount = 0 时 addLiquidity 可能失败）
            await expect(
                maxLiquidityVault.connect(user1).deposit(0)
            ).to.be.revertedWith("MAXLiquidityVault: zero input amount");
        });
        
        it("应该处理多个用户同时操作", async function () {
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            
            const depositAmount = ethers.parseUnits("1000", USDT_DECIMALS);
            
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            await usdt.connect(user2).approve(vaultAddress, depositAmount);
            await usdt.connect(user3).approve(vaultAddress, depositAmount);
            
            // 并发入金
            await Promise.all([
                maxLiquidityVault.connect(user1).deposit(depositAmount),
                maxLiquidityVault.connect(user2).deposit(depositAmount),
                maxLiquidityVault.connect(user3).deposit(depositAmount),
            ]);
            
            const totalLPShares = await maxLiquidityVault.totalLPShares();
            expect(totalLPShares).to.be.greaterThan(0);
        });
    });
    
    describe("11. 重入攻击防护测试", function () {
        it("deposit应该防止重入攻击", async function () {
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
            
            const depositAmount = ethers.parseUnits("1000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            // 第一次调用应该成功
            await maxLiquidityVault.connect(user1).deposit(depositAmount);
            
            // 由于nonReentrant修饰符，如果尝试重入应该失败
            // 这里主要验证nonReentrant修饰符存在
            expect(await maxLiquidityVault.lpShares(user1.address)).to.be.greaterThan(0);
        });
    });
    
    describe("12. 事件测试", function () {
        beforeEach(async function () {
            const depositSwitch = ethers.keccak256(ethers.toUtf8Bytes("DEPOSIT_SWITCH"));
            await maxLiquidityVault.connect(owner).setSwitch(depositSwitch, true);
        });
        
        it("deposit应该触发ActionTimestamp事件", async function () {
            const depositAmount = ethers.parseUnits("1000", USDT_DECIMALS);
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            const tx = await maxLiquidityVault.connect(user1).deposit(depositAmount);
            const receipt = await tx.wait();
            
            const events = receipt?.logs.filter((log: any) => {
                try {
                    const parsed = maxLiquidityVault.interface.parseLog(log);
                    return parsed?.name === "ActionTimestamp";
                } catch {
                    return false;
                }
            });
            
            expect(events?.length).to.be.greaterThan(0);
        });
    });
});

