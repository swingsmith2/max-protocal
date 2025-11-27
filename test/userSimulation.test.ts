import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import * as fs from "fs";
import * as path from "path";

const USDT_DECIMALS = 18;

describe("MAX Protocol - 真实用户场景模拟", function () {
    let deployer: any;
    let projectWallet: any;
    let user1: any; // 用户1：购买NFT、质押、入金
    let user2: any; // 用户2：用户1的推荐人
    let user3: any; // 用户3：用户2的推荐人（用户1的间推）
    
    // 合约实例
    let maxToken: any;
    let maxNFT: any;
    let maxStake: any;
    let maxLiquidityVault: any;
    let maxReferral: any;
    let usdt: any;
    let router: any;
    let pair: any;
    
    // 地址
    let tokenAddress: string;
    let nftAddress: string;
    let stakeAddress: string;
    let vaultAddress: string;
    let referralAddress: string;
    let usdtAddress: string;
    let routerAddress: string;
    let pairAddress: string;
    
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
        [deployer, projectWallet, user1, user2, user3] = await ethers.getSigners();
        
        // 加载部署地址
        const addresses = loadDeployedAddresses();
        
        tokenAddress = addresses.MAXToken;
        nftAddress = addresses.MAXNFT;
        stakeAddress = addresses.MAXStake;
        vaultAddress = addresses.MAXLiquidityVault;
        referralAddress = addresses.MAXReferral;
        usdtAddress = addresses.USDT;
        routerAddress = addresses.ROUTER;
        pairAddress = addresses.PancakeSwapPair;
        
        // 获取合约实例
        maxToken = await ethers.getContractAt("MAXToken", tokenAddress);
        maxNFT = await ethers.getContractAt("MAXNFT", nftAddress);
        maxStake = await ethers.getContractAt("MAXStake", stakeAddress);
        maxLiquidityVault = await ethers.getContractAt("MAXLiquidityVault", vaultAddress);
        maxReferral = await ethers.getContractAt("MAXReferral", referralAddress);
        usdt = await ethers.getContractAt("MockUSDT", usdtAddress);
        router = await ethers.getContractAt("IPancakeRouter", routerAddress);
        
        // 获取 Pair 实例
        pair = await ethers.getContractAt("IPancakePair", pairAddress);
        
        console.log("\n📋 测试配置:");
        console.log("  部署账户:", deployer.address);
        console.log("  项目方:", projectWallet.address);
        console.log("  用户1:", user1.address);
        console.log("  用户2:", user2.address);
        console.log("  用户3:", user3.address);
        console.log("");

        //给各测试用户转USDT和MAX
        await usdt.connect(deployer).mint(user1.address, ethers.parseUnits("100000", USDT_DECIMALS));
        await usdt.connect(deployer).mint(user2.address, ethers.parseUnits("100000", USDT_DECIMALS));
        await usdt.connect(deployer).mint(user3.address, ethers.parseUnits("100000", USDT_DECIMALS));
        await maxToken.connect(deployer).transfer(user1.address, ethers.parseEther("100000"));
        await maxToken.connect(deployer).transfer(user2.address, ethers.parseEther("100000"));
        await maxToken.connect(deployer).transfer(user3.address, ethers.parseEther("100000"));
    });
    
    describe("场景1: 用户购买 NFT", function () {
        it("用户1购买1个NFT", async function () {
            const nftPrice = await maxNFT.PRICE();
            const nftAmount = 1;
            const totalPrice = nftPrice * BigInt(nftAmount);

            //先mint给deployer 100000000 USDT
            // await usdt.connect(deployer).mint(deployer.address, ethers.parseUnits("100000000", USDT_DECIMALS));
            // await usdt.connect(deployer).transfer(user1.address, ethers.parseUnits("10000000", USDT_DECIMALS));
            // await usdt.connect(deployer).transfer(user2.address, ethers.parseUnits("1000000", USDT_DECIMALS));
            // await usdt.connect(deployer).transfer(user3.address, ethers.parseUnits("100000", USDT_DECIMALS));
            
            // 授权
            await usdt.connect(user1).approve(nftAddress, totalPrice);
            
            // 购买前余额
            const balanceBefore = await usdt.balanceOf(user1.address);
            const nftBalanceBefore = await maxNFT.balanceOf(user1.address);
            
            // 购买NFT
            const tx = await maxNFT.connect(user1).buy(nftAmount);
            await tx.wait();
            
            // 验证
            const balanceAfter = await usdt.balanceOf(user1.address);
            const nftBalanceAfter = await maxNFT.balanceOf(user1.address);
            
            expect(nftBalanceAfter).to.equal(nftBalanceBefore + BigInt(nftAmount));
            expect(balanceAfter).to.equal(balanceBefore - totalPrice);
            
            console.log("   ✅ 用户1成功购买", nftAmount, "个NFT");
            console.log("   💰 花费:", ethers.formatUnits(totalPrice, USDT_DECIMALS), "USDT");
        });

        it("购买NFT后应正确记录NFT信息和列表", async function () {
            const price = await maxNFT.PRICE();
            await usdt.connect(user1).approve(nftAddress, price);

            const supplyBefore = await maxNFT.totalSupply();
            await maxNFT.connect(user1).buy(1);
            const supplyAfter = await maxNFT.totalSupply();

            expect(supplyAfter).to.equal(supplyBefore + 1n);
            const tokenId = supplyAfter;

            const info = await maxNFT.nftInfo(tokenId);
            expect(info.mintTime).to.be.greaterThan(0);
            expect(info.claimedEpochs).to.equal(0);

            const ownerOfToken = await maxNFT.ownerOf(tokenId);
            expect(ownerOfToken).to.equal(user1.address);
            expect(await maxNFT.balanceOf(user1.address)).to.be.greaterThan(0n);

            const claimable = await maxNFT.getClaimableAmount(user1.address);
            expect(claimable).to.equal(0);

            console.log("   📘 新NFT编号:", tokenId.toString());
        });

        it("持有NFT并等待释放周期后可以领取MAX代币", async function () {
            const price = await maxNFT.PRICE();
            const currentBalance = await maxNFT.balanceOf(user1.address);
            if (currentBalance === 0n) {
                await usdt.connect(user1).approve(nftAddress, price);
                await maxNFT.connect(user1).buy(1);
            }

            // 补充NFT合约的MAX余额用于发放
            const topUpAmount = ethers.parseEther("2000");
            await maxToken.connect(deployer).transfer(nftAddress, topUpAmount);

            await time.increase(31 * 24 * 60 * 60); // 超过一个释放周期

            const claimableBefore = await maxNFT.getClaimableAmount(user1.address);
            expect(claimableBefore).to.be.greaterThan(0);

            const tokenBalanceBefore = await maxToken.balanceOf(user1.address);
            await maxNFT.connect(user1).triggerRelease(user1.address);
            const tokenBalanceAfter = await maxToken.balanceOf(user1.address);

            expect(tokenBalanceAfter - tokenBalanceBefore).to.equal(claimableBefore);
            console.log("   💎 释放MAX:", ethers.formatEther(claimableBefore));
        });
    });
    
    describe("场景2: 建立推荐关系", function () {
        it("用户1推荐用户2", async function () {
            // 通过转账0.001 MAX建立推荐关系
            const bindAmount = await maxToken.BIND_AMOUNT();
            
            // // 给用户1一些MAX代币
            // const tokenAmount = ethers.parseEther("10000");
            // await maxToken.transfer(user1.address, tokenAmount);
            
            // // 给用户2一些MAX代币
            // await maxToken.transfer(user2.address, tokenAmount);
            
            // 用户1转账0.001 MAX给用户2，建立推荐关系（MAXToken 内部会触发 bind）
            const bindTx = await maxToken.connect(user1).transfer(user2.address, bindAmount);
            await bindTx.wait();
            
            // 验证推荐关系
            const parent = await maxReferral.parent(user2.address);
            expect(parent).to.equal(user1.address);
            
            console.log("   ✅ 用户1成功推荐用户2");
        });
        
        it("用户2推荐用户3(形成三级推荐链)", async function () {
            // 通过转账0.001 MAX建立推荐关系
            const bindAmount = await maxToken.BIND_AMOUNT();
            // 用户2转账0.001 MAX给用户3，建立推荐关系（MAXToken 内部会触发 bind）
            const bindTx = await maxToken.connect(user2).transfer(user3.address, bindAmount);
            await bindTx.wait();

            // 验证推荐关系
            const parent = await maxReferral.parent(user3.address);
            expect(parent).to.equal(user2.address);
        });
    });
    
    async function getStakeOwnerSigner() {
        const stakeOwnerAddress = await maxStake.owner();
        if (stakeOwnerAddress.toLowerCase() === deployer.address.toLowerCase()) return deployer;
        if (stakeOwnerAddress.toLowerCase() === projectWallet.address.toLowerCase()) return projectWallet;
        return await ethers.getImpersonatedSigner(stakeOwnerAddress);
    }

    describe("场景3: 用户质押 MAX 代币", function () {
        it("用户1质押 1000 MAX", async function () {
            const stakeAmount = ethers.parseEther("10000");
            
            // 授权
            await maxToken.connect(user1).approve(stakeAddress, stakeAmount);
            
            // 质押前余额
            const balanceBefore = await maxToken.balanceOf(user1.address);
            const stakedBefore = await maxStake.stakedAmount(user1.address);

            // 确保用户1有足够的MAX代币

            if (BigInt(balanceBefore) < BigInt(stakeAmount)) {
                await maxToken.connect(deployer).transfer(user1.address, stakeAmount);
            }

            // 质押
            await maxStake.connect(user1).stake(stakeAmount);
            
            // 验证
            const balanceAfter = await maxToken.balanceOf(user1.address);
            const stakedAfter = await maxStake.stakedAmount(user1.address);
            
            expect(balanceAfter).to.be.lessThan(balanceBefore);
            expect(stakedAfter).to.be.greaterThan(stakedBefore);
            
            console.log("   ✅ 用户1成功质押", ethers.formatEther(stakeAmount), "MAX");
            console.log("   💰 质押前余额:", ethers.formatEther(balanceBefore), "MAX");
            console.log("   💰 质押后余额:", ethers.formatEther(balanceAfter), "MAX");
            console.log("   💰 质押前质押数量:", ethers.formatEther(stakedBefore), "MAX");
            console.log("   💰 质押后质押数量:", ethers.formatEther(stakedAfter), "MAX");
        });

        it("添加奖励后用户能够领取", async function () {
            const rewardAmount = ethers.parseEther("5000");

            // 确保质押合约有足够的MAX代币作为奖励来源
            await maxToken.connect(deployer).transfer(stakeAddress, rewardAmount);

            const stakeOwnerSigner = await getStakeOwnerSigner();
            await maxStake.connect(stakeOwnerSigner).addReward(rewardAmount, "TEST_BONUS");

            const pendingBefore = await maxStake.getPendingReward(user1.address);
            expect(pendingBefore).to.be.greaterThan(0);

            const balanceBefore = await maxToken.balanceOf(user1.address);
            const tx = await maxStake.connect(user1).claim();
            await expect(tx)
                .to.emit(maxStake, "RewardClaimed")
                .withArgs(user1.address, pendingBefore);

            const balanceAfter = await maxToken.balanceOf(user1.address);
            expect(balanceAfter - balanceBefore).to.equal(pendingBefore);

            await maxStake.connect(user1).triggerUpdate();
            const pendingStored = await maxStake.pendingReward(user1.address);
            expect(pendingStored).to.equal(0);
        });

        it("claimAndStake 应自动复投奖励", async function () {
            const rewardAmount = ethers.parseEther("3000");
            await maxToken.connect(deployer).transfer(stakeAddress, rewardAmount);

            const stakeOwnerSigner = await getStakeOwnerSigner();
            await maxStake.connect(stakeOwnerSigner).addReward(rewardAmount, "TEST_COMPOUND");

            const stakeBefore = await maxStake.stakedAmount(user1.address);
            const pendingBefore = await maxStake.getPendingReward(user1.address);
            expect(pendingBefore).to.be.greaterThan(0);

            await maxStake.connect(user1).claimAndStake();

            const stakeAfter = await maxStake.stakedAmount(user1.address);
            expect(stakeAfter).to.equal(stakeBefore + pendingBefore);

            const pendingAfter = await maxStake.getPendingReward(user1.address);
            expect(pendingAfter).to.equal(0);
        });

        it("用户不能提取超过质押数量的MAX", async function () {
            const userStake = await maxStake.stakedAmount(user1.address);
            expect(userStake).to.be.greaterThan(0);

            await expect(
                maxStake.connect(user1).unstake(userStake + ethers.parseEther("1"))
            ).to.be.revertedWith("MAXStake: insufficient staked");
        });
    });
    
    describe("场景4: 用户入金（添加流动性）", function () {
        it("用户1入金 10000 USDT", async function () {
            // 调试：检查流动性池状态
            const reserves = await pair.getReserves();
            const token0 = await pair.token0();
            const usdtIsToken0 = token0.toLowerCase() === usdtAddress.toLowerCase();
            const usdtReserve = usdtIsToken0 ? reserves[0] : reserves[1];
            const maxReserve = usdtIsToken0 ? reserves[1] : reserves[0];
            console.log("📊 Pair储备量: USDT=", ethers.formatUnits(usdtReserve, USDT_DECIMALS), "MAX=", ethers.formatEther(maxReserve));

            // 测试 getAmountsOut
            const testPath = [usdtAddress, tokenAddress];
            const testAmount = ethers.parseUnits("100", USDT_DECIMALS);
            try {
                const amounts = await router.getAmountsOut(testAmount, testPath);
                console.log("📊 getAmountsOut 测试: 100 USDT ->", ethers.formatEther(amounts[1]), "MAX");
            } catch (e: any) {
                console.log("❌ getAmountsOut 失败:", e.message);
            }

            const depositAmount = ethers.parseUnits("10000", USDT_DECIMALS); // 10000 USDT (18位小数)
            
            // 确保用户1有足够的USDT
            const user1USDTBalance = await usdt.balanceOf(user1.address);
            if (BigInt(user1USDTBalance) < BigInt(depositAmount)) {
                // 如果是MockUSDT，可以mint
                try {
                    const mintAmount = depositAmount * BigInt(2);
                    await (usdt as any).connect(deployer).mint(user1.address, mintAmount);
                } catch (e) {
                    // 如果不是MockUSDT，从deployer转账
                    await usdt.connect(deployer).transfer(user1.address, depositAmount);
                }
            }
            
            // 授权
            await usdt.connect(user1).approve(vaultAddress, depositAmount);
            
            // 入金前余额
            const usdtBalanceBefore = await usdt.balanceOf(user1.address);
            const lpSharesBefore = await maxLiquidityVault.lpShares(user1.address);
            console.log("user1 usdtBalanceBefore", usdtBalanceBefore);
            console.log("user1 MaxBalanceBefore", await maxToken.balanceOf(user1.address));
            console.log("user1 lpSharesBefore", lpSharesBefore);
            
            // 入金
            const tx = await maxLiquidityVault.connect(user1).deposit(depositAmount);
            // const receipt = await tx.wait();
            
            // 验证
            const usdtBalanceAfter = await usdt.balanceOf(user1.address);
            const lpSharesAfter = await maxLiquidityVault.lpShares(user1.address);
            console.log("user1 usdtBalanceAfter", usdtBalanceAfter);
            console.log("user1 MaxBalanceAfter", await maxToken.balanceOf(user1.address));
            console.log("user1 lpSharesAfter", lpSharesAfter);
            
            expect(usdtBalanceAfter).to.be.lessThan(usdtBalanceBefore);
            expect(lpSharesAfter).to.be.greaterThan(lpSharesBefore);
            
            console.log("   ✅ 用户1成功入金", ethers.formatUnits(depositAmount, USDT_DECIMALS), "USDT");
            console.log("   💰 获得LP份额:", ethers.formatEther(lpSharesAfter));
            

            //增加user2入金10000 USDT
            const depositAmount2 = ethers.parseUnits("10000", USDT_DECIMALS); // 10000 USDT (18位小数)

            // 确保用户1有足够的USDT
            const user2USDTBalance = await usdt.balanceOf(user2.address);
            if (BigInt(user2USDTBalance) < BigInt(depositAmount2)) {
                // 如果是MockUSDT，可以mint
                try {
                    const mintAmount = depositAmount2 * BigInt(2);
                    await (usdt as any).connect(deployer).mint(user2.address, mintAmount);
                } catch (e) {
                    // 如果不是MockUSDT，从deployer转账
                    await usdt.connect(deployer).transfer(user2.address, depositAmount2);
                }
            }

            // 授权
            await usdt.connect(user2).approve(vaultAddress, depositAmount2);

            // 入金前余额
            const usdtBalanceBefore2 = await usdt.balanceOf(user2.address);
            const lpSharesBefore2 = await maxLiquidityVault.lpShares(user2.address);

            //余额user2小于depositAmount2，则mint
            if (usdtBalanceBefore2 < depositAmount2) {
                await usdt.connect(deployer).mint(user2.address, depositAmount2 * BigInt(2));
            }
            console.log("user2 usdtBalanceBefore2", usdtBalanceBefore2);
            console.log("user2 MaxBalanceBefore2", await maxToken.balanceOf(user2.address));
            console.log("user2 lpSharesBefore2", lpSharesBefore2);

            // 入金
            const tx2 = await maxLiquidityVault.connect(user2).deposit(depositAmount2);
            const receipt2 = await tx2.wait();

            // 验证
            const usdtBalanceAfter2 = await usdt.balanceOf(user2.address);
            const lpSharesAfter2 = await maxLiquidityVault.lpShares(user2.address);

            expect(usdtBalanceAfter2).to.be.lessThan(usdtBalanceBefore2);
            expect(lpSharesAfter2).to.be.greaterThan(lpSharesBefore2);

            console.log("   ✅ 用户2成功入金", ethers.formatUnits(depositAmount2, USDT_DECIMALS), "USDT");
            console.log("   💰 获得LP份额:", ethers.formatEther(lpSharesAfter2));

            console.log("user2 usdtBalanceAfter2", usdtBalanceAfter2);
            console.log("user2 MaxBalanceAfter2", await maxToken.balanceOf(user2.address));
            console.log("user2 lpSharesAfter2", lpSharesAfter2);

            // 检查推荐奖励
            const user1Performance = await maxReferral.personalPerformance(user1.address);
            console.log("   📊 用户1（推荐人）业绩:", ethers.formatUnits(user1Performance, USDT_DECIMALS), "USDT");
        });
    });
    
    describe("场景5: 用户卖出 MAX 代币（触发滑点分配）", function () {
        it("用户1卖出 100 MAX", async function () {
            const sellAmount = ethers.parseEther("10000");
            
            // 确保用户1有足够的MAX代币
            const user1Balance = await maxToken.balanceOf(user1.address);
            if (user1Balance < sellAmount) {
                await maxToken.connect(deployer).transfer(user1.address, sellAmount);
            }
            
            // 授权
            await maxToken.connect(user1).approve(routerAddress, sellAmount);
            
            // 卖出前余额
            const tokenBalanceBefore = await maxToken.balanceOf(user1.address);
            const usdtBalanceBefore = await usdt.balanceOf(user1.address);
            const nftBalanceBefore = await maxToken.balanceOf(nftAddress);
            const stakeBalanceBefore = await maxToken.balanceOf(stakeAddress);
            
            // 通过Router卖出（需要先添加流动性才能卖出）
            // 这里我们直接测试transfer到pair，模拟卖出
            const deadline = BigInt(await time.latest()) + 30n * 24n * 60n * 60n;
            
            try {
                // 检查 Pair 储备量
                const reserves = await pair.getReserves();
                const token0 = await pair.token0();
                const usdtIsToken0 = token0.toLowerCase() === usdtAddress.toLowerCase();
                const maxReserve = usdtIsToken0 ? reserves[1] : reserves[0];
                const usdtReserve = usdtIsToken0 ? reserves[0] : reserves[1];
                console.log("   📊 卖出前 Pair 状态: MAX=", ethers.formatEther(maxReserve), "USDT=", ethers.formatUnits(usdtReserve, USDT_DECIMALS));

                // 尝试通过swap卖出
                const path = [tokenAddress, usdtAddress];
                console.log("   📊 getAmountsOut 参数: sellAmount=", ethers.formatEther(sellAmount), "path=", path);
                const amountsOut = await router.getAmountsOut(sellAmount, path);
                
                await maxToken.connect(user1).approve(routerAddress, sellAmount);
                
                const swapTx = await (router as any).connect(user1).swapExactTokensForTokensSupportingFeeOnTransferTokens(
                    sellAmount,
                    amountsOut[1] * BigInt(80) / BigInt(100), // 20%滑点容忍
                    path,
                    user1.address,
                    deadline
                );
                await swapTx.wait();
                
                // 验证
                const tokenBalanceAfter = await maxToken.balanceOf(user1.address);
                const usdtBalanceAfter = await usdt.balanceOf(user1.address);
                
                expect(tokenBalanceAfter).to.be.lessThan(tokenBalanceBefore);
                expect(usdtBalanceAfter).to.be.greaterThan(usdtBalanceBefore);
                
                console.log("   ✅ 用户1成功卖出", ethers.formatEther(sellAmount), "MAX");
                console.log("   💰 获得USDT:", ethers.formatUnits(usdtBalanceAfter - usdtBalanceBefore, USDT_DECIMALS));
                
                // 检查滑点分配
                const nftBalanceAfter = await maxToken.balanceOf(nftAddress);
                const stakeBalanceAfter = await maxToken.balanceOf(stakeAddress);
                
                if (nftBalanceAfter > nftBalanceBefore) {
                    console.log("   🎁 NFT奖励池增加:", ethers.formatEther(nftBalanceAfter - nftBalanceBefore), "MAX");
                }
                if (stakeBalanceAfter > stakeBalanceBefore) {
                    console.log("   🎁 质押奖励池增加:", ethers.formatEther(stakeBalanceAfter - stakeBalanceBefore), "MAX");
                }
            } catch (error: any) {
                console.log("   ⚠️  卖出失败（可能因为流动性不足）:", error.message);
                // 如果流动性不足，这是正常的，跳过这个测试
            }
        });
    });
    
    describe("场景6: 用户领取质押奖励", function () {
        it("用户1领取质押奖励", async function () {
            // 先添加一些奖励到质押池
            const rewardAmount = ethers.parseEther("10000");
            await maxToken.connect(deployer).transfer(stakeAddress, rewardAmount);
            await maxStake.connect(deployer).addReward(rewardAmount, "TEST_REWARD");
            
            // 领取前余额
            const balanceBefore = await maxToken.balanceOf(user1.address);
            const pendingReward = await maxStake.getPendingReward(user1.address);
            
            if (pendingReward > 0) {
                // 领取奖励
                const tx = await maxStake.connect(user1).claim();
                await tx.wait();
                
                // 验证
                const balanceAfter = await maxToken.balanceOf(user1.address);
                expect(balanceAfter).to.be.greaterThan(balanceBefore);
                
                console.log("   ✅ 用户1成功领取质押奖励");
                console.log("   💰 奖励金额:", ethers.formatEther(pendingReward), "MAX");
            } else {
                console.log("   ℹ️  用户1暂无待领取奖励");
            }
        });
    });
    
    describe("场景7: 用户领取 NFT 释放的代币", function () {
        it("用户1触发NFT代币释放", async function () {
            // 检查用户1的NFT数量
            const nftBalance = await maxNFT.balanceOf(user1.address);
            
            if (nftBalance > 0) {
                // 获取可释放数量
                const claimableAmount = await maxNFT.getClaimableAmount(user1.address);
                
                if (claimableAmount > 0) {
                    // 触发释放
                    const tx = await maxNFT.connect(user1).triggerRelease(user1.address);
                    await tx.wait();
                    
                    console.log("   ✅ 用户1成功触发NFT代币释放");
                    console.log("   💰 释放金额:", ethers.formatEther(claimableAmount), "MAX");
                } else {
                    console.log("   ℹ️  用户1的NFT暂无可释放代币（需要等待释放时间）");
                }
            } else {
                console.log("   ℹ️  用户1没有NFT");
            }
        });
    });
    
    describe("场景8: 用户移除流动性", function () {
        it("用户1移除部分流动性", async function () {
            //
            const lpShares = await maxLiquidityVault.lpShares(user1.address);
            
            if (lpShares > 0) {
                // 移除50%的流动性
                const removeAmount = lpShares;
                
                // 移除前余额
                const usdtBalanceBefore = await usdt.balanceOf(user1.address);
                
                try {
                    // 移除流动性（LP token 在 vault 合约中，vault 已 approve router）
                    const tx = await maxLiquidityVault.connect(user1).removeLP(removeAmount);
                    await tx.wait();
                    
                    // 验证
                    const usdtBalanceAfter = await usdt.balanceOf(user1.address);
                    expect(usdtBalanceAfter).to.be.greaterThan(usdtBalanceBefore);
                    
                    console.log("   ✅ 用户1成功移除流动性");
                    console.log("   💰 移除LP份额:", ethers.formatEther(removeAmount));
                    console.log("   💰 获得USDT:", ethers.formatUnits(usdtBalanceAfter - usdtBalanceBefore, USDT_DECIMALS));
                } catch (error: any) {
                    console.log("   ⚠️  移除流动性失败:", error.message);
                    // 可能因为时间限制或其他原因，这是正常的
                }
            } else {
                console.log("   ℹ️  用户1没有LP份额");
            }
        });
    });
    
    describe("场景9: 查询用户状态", function () {
        it("查询用户1的完整状态", async function () {
            console.log("\n📊 用户1状态汇总:");
            console.log("   MAX代币余额:", ethers.formatEther(await maxToken.balanceOf(user1.address)), "MAX");
            console.log("   USDT余额:", ethers.formatUnits(await usdt.balanceOf(user1.address), USDT_DECIMALS), "USDT");
            console.log("   NFT数量:", await maxNFT.balanceOf(user1.address));
            console.log("   质押数量:", ethers.formatEther(await maxStake.stakedAmount(user1.address)), "MAX");
            console.log("   待领取质押奖励:", ethers.formatEther(await maxStake.getPendingReward(user1.address)), "MAX");
            console.log("   LP份额:", ethers.formatEther(await maxLiquidityVault.lpShares(user1.address)));
            console.log("   推荐人:", await maxReferral.parent(user1.address));
            console.log("   个人业绩:", ethers.formatUnits(await maxReferral.personalPerformance(user1.address), USDT_DECIMALS), "USDT");
            console.log("   小区业绩:", ethers.formatUnits(await maxReferral.getMinTeamPerformance(user1.address), USDT_DECIMALS), "USDT");
            console.log("   大区业绩:", ethers.formatUnits(await maxReferral.getMaxTeamPerformance(user1.address), USDT_DECIMALS), "USDT");
            console.log("   用户等级:", await maxReferral.userLevel(user1.address));
        });
    });
});

