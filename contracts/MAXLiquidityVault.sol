// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./MAXAdmin.sol";
import "./interfaces/IMAXToken.sol";
import "./interfaces/IMAXReferral.sol";
import "./interfaces/IMAXNFT.sol";
import "./interfaces/IMAXStake.sol";
import "./interfaces/IPancakeRouter.sol";
import "./interfaces/IPancakePair.sol";

contract MAXLiquidityVault is MAXAdmin {
    using SafeERC20 for IERC20;
    
    IMAXToken public token;
    IMAXReferral public referral;
    IMAXNFT public nftContract;
    address public stakeContract; // 质押合约地址
    IERC20 public usdt;
    IPancakeRouter public router;
    IPancakePair public pair;
    
    // 初始化标志
    bool private _initialized;
    
    // 用户LP份额
    mapping(address => uint256) public lpShares; // 用户LP数量
    uint256 public totalLPShares; // 总LP数量
    address[] public usersWithLP; // 有LP的用户列表
    mapping(address => bool) public isUserWithLP; // 是否在有LP用户列表中
    
    // 挖矿相关
    uint256 public dailyDrawdownRate = 300; // 每日抽底池比例，基础10000，300表示3%
    uint256 public lastSettleDay; // 上次结算日期
    uint256 public dailyMiningOutput; // 每日挖矿产出（1.2%）
    uint256 public dailyStakeReward; // 每日质押奖励（0.3%）
    
    // 用户挖矿收益
    mapping(address => uint256) public pendingMiningReward; // 待领取的挖矿收益
    
    // 事件
    event Deposit(address indexed user, uint256 amount);
    event LPAdded(uint256 usdtAmount, uint256 tokenAmount, uint256 liquidity);
    event LPRemoved(address indexed user, uint256 lpAmount, uint256 usdtReceived);
    event DailySettled(uint256 drawdownAmount, uint256 miningOutput, uint256 stakeReward, uint256 burnAmount);
    event MiningRewardClaimed(address indexed user, uint256 amount);
    event RewardDistributed(address indexed user, uint256 amount, string rewardType);
    event Initialized(
        address indexed token,
        address indexed referral,
        address indexed nftContract,
        address stakeContract,
        address usdt,
        address router,
        address pair
    );
    
    constructor(
        address _projectWallet
    ) MAXAdmin(_projectWallet) {
    }
    
    /**
     * @dev 初始化设置（部署后调用）
     * 只能调用一次，只能由 owner 调用
     * @param _token 代币合约地址
     * @param _referral 推荐合约地址
     * @param _nftContract NFT合约地址
     * @param _stakeContract 质押合约地址
     * @param _usdt USDT合约地址
     * @param _router Router合约地址
     * @param _pair Pair合约地址
     */
    function initialize(
        address _token,
        address _referral,
        address _nftContract,
        address _stakeContract,
        address _usdt,
        address _router,
        address _pair
    ) external onlyOwner {
        require(!_initialized, "MAXLiquidityVault: already initialized");
        require(_token != address(0), "MAXLiquidityVault: zero token address");
        require(_referral != address(0), "MAXLiquidityVault: zero referral address");
        require(_nftContract != address(0), "MAXLiquidityVault: zero nft contract address");
        require(_stakeContract != address(0), "MAXLiquidityVault: zero stake contract address");
        require(_usdt != address(0), "MAXLiquidityVault: zero usdt address");
        require(_router != address(0), "MAXLiquidityVault: zero router address");
        require(_pair != address(0), "MAXLiquidityVault: zero pair address");
        
        token = IMAXToken(_token);
        referral = IMAXReferral(_referral);
        nftContract = IMAXNFT(_nftContract);
        stakeContract = _stakeContract;
        usdt = IERC20(_usdt);
        router = IPancakeRouter(_router);
        pair = IPancakePair(_pair);
        
        // 授权
        usdt.forceApprove(_router, type(uint256).max);
        // token 是接口类型，需要先转换为 IERC20 才能使用 forceApprove
        IERC20(address(token)).forceApprove(_router, type(uint256).max);
        
        _initialized = true;
        
        emit Initialized(_token, _referral, _nftContract, _stakeContract, _usdt, _router, _pair);
    }
    
    // 入金
    function deposit(uint256 amountUSDT) external {
        bytes32 depositSwitch = keccak256("DEPOSIT_SWITCH");
        require(switches[depositSwitch], "MAXLiquidityVault: deposit is closed");
        
        usdt.safeTransferFrom(msg.sender, address(this), amountUSDT);
        
        // 分配逻辑
        uint256 lpAmount = amountUSDT * 50 / 100; // 50%添加LP
        uint256 nftReward = amountUSDT * 5 / 100; // 5%给NFT用户
        uint256 burnAmount = amountUSDT * 12 / 100; // 12%买MAX打黑洞
        uint256 directReward = amountUSDT * 8 / 100; // 8%直推奖励
        uint256 indirectReward = amountUSDT * 5 / 100; // 5%间推奖励
        uint256 levelReward = amountUSDT * 20 / 100; // 20%等级奖励
        
        // 1. 50%添加LP
        if (lpAmount > 0) {
            _addLiquidity(lpAmount, msg.sender);
        }
        
        // 2. 5%给NFT用户分（购买MAX后分配）
        if (nftReward > 0) {
            _distributeToNFT(nftReward);
        }
        
        // 3. 12%买MAX打黑洞
        if (burnAmount > 0) {
            _buyAndBurn(burnAmount);
        }
        
        // 4. 8%直推奖励
        if (directReward > 0) {
            _distributeDirectReward(msg.sender, directReward);
        }
        
        // 5. 5%间推奖励
        if (indirectReward > 0) {
            _distributeIndirectReward(msg.sender, indirectReward);
        }
        
        // 6. 20%等级奖励
        if (levelReward > 0) {
            _distributeLevelReward(levelReward);
        }
        
        // 更新业绩（按100%计算，amountUSDT 为6位小数）
        referral.addPerformance(msg.sender, amountUSDT);
        
        // 触发NFT释放（如果用户持有NFT）
        try nftContract.triggerRelease(msg.sender) {} catch {}
        
        emit Deposit(msg.sender, amountUSDT);
    }
    
    // 添加流动性
    function _addLiquidity(uint256 usdtAmount, address user) internal {
        uint256 usdtForLiquidity = usdtAmount / 2;
        uint256 usdtForSwap = usdtAmount / 2;
        
        // 检查合约USDT余额是否足够
        uint256 contractUSDTBalance = usdt.balanceOf(address(this));
        require(contractUSDTBalance >= usdtForSwap, "MAXLiquidityVault: insufficient USDT for swap");
        
        // 计算需要购买的MAX数量（通过路由获取）
        address[] memory path = new address[](2);
        path[0] = address(usdt);
        path[1] = address(token);
        
        // 检查池子是否有流动性
        (uint112 reserve0, uint112 reserve1,) = pair.getReserves();
        bool hasLiquidity = reserve0 > 0 || reserve1 > 0;
        
        uint256 actualTokenAmount;
        
        if (hasLiquidity) {
            // 如果池子有流动性，先swap购买MAX
            uint256[] memory amounts = router.getAmountsOut(usdtForSwap, path);
            uint256 expectedTokenAmount = amounts[1];
            
            // 记录swap前的MAX余额
            uint256 tokenBalanceBefore = token.balanceOf(address(this));
            
            // 购买MAX
            router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
                usdtForSwap,
                0,
                path,
                address(this),
                block.timestamp + 300
            );
            
            // 获取swap后实际的MAX余额
            uint256 tokenBalanceAfter = token.balanceOf(address(this));
            actualTokenAmount = tokenBalanceAfter - tokenBalanceBefore;
            
            require(actualTokenAmount > 0, "MAXLiquidityVault: swap returned zero tokens");
        } else {
            // 如果池子没有流动性，无法通过swap购买MAX
            // 这种情况下，应该先通过部署脚本添加初始流动性
            revert("MAXLiquidityVault: no liquidity in pool, please add initial liquidity first");
        }
        
        // 检查合约USDT余额是否足够添加流动性（swap后余额应该还剩 usdtForLiquidity）
        contractUSDTBalance = usdt.balanceOf(address(this));
        require(contractUSDTBalance >= usdtForLiquidity, "MAXLiquidityVault: insufficient USDT for liquidity");
        
        // 检查合约MAX余额是否足够（应该等于或大于 actualTokenAmount）
        uint256 contractTokenBalance = token.balanceOf(address(this));
        require(contractTokenBalance >= actualTokenAmount, "MAXLiquidityVault: insufficient token for liquidity");
        
        // 确保 router 有足够的授权（虽然已经无限授权，但再次确认）
        // 注意：这里不需要再次授权，因为在 initialize 中已经授权了
        
        // 添加流动性（使用实际得到的MAX数量）
        // 注意：router.addLiquidity 会从合约地址转账 USDT 和 MAX 到 pair
        // 所以需要确保合约有足够的余额和授权
        (uint256 amountA, uint256 amountB, uint256 liquidity) = router.addLiquidity(
            address(usdt),
            address(token),
            usdtForLiquidity,
            actualTokenAmount,
            0, // 允许任何数量的 USDT（因为我们已经检查了余额）
            0, // 允许任何数量的 MAX（因为我们已经检查了余额）
            address(this),
            block.timestamp + 300
        );
        
        // 记录用户LP份额
        lpShares[user] += liquidity;
        totalLPShares += liquidity;
        
        // 添加到用户列表
        if (!isUserWithLP[user] && liquidity > 0) {
            usersWithLP.push(user);
            isUserWithLP[user] = true;
        }
        
        emit LPAdded(usdtAmount / 2, actualTokenAmount, liquidity);
    }
    
    // 分配NFT奖励
    function _distributeToNFT(uint256 amount) internal {
        // 购买MAX代币
        address[] memory path = new address[](2);
        path[0] = address(usdt);
        path[1] = address(token);
        
        uint256 tokenBalanceBefore = token.balanceOf(address(this));
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amount,
            0,
            path,
            address(this),
            block.timestamp + 300
        );
        uint256 tokenBalanceAfter = token.balanceOf(address(this));
        uint256 received = tokenBalanceAfter - tokenBalanceBefore;
        
        if (received > 0) {
            token.transfer(address(nftContract), received);
            nftContract.distributeReward(received);
        }
    }
    
    // 买币打黑洞
    function _buyAndBurn(uint256 amount) internal {
        address[] memory path = new address[](2);
        path[0] = address(usdt);
        path[1] = address(token);
        
        uint256 tokenBalanceBefore = token.balanceOf(address(this));
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amount,
            0,
            path,
            address(this),
            block.timestamp + 300
        );
        uint256 tokenBalanceAfter = token.balanceOf(address(this));
        uint256 received = tokenBalanceAfter - tokenBalanceBefore;
        
        if (received > 0) {
            token.burn(received);
        }
    }
    
    // 直推奖励
    function _distributeDirectReward(address user, uint256 amount) internal {
        address parent = referral.parent(user);
        if (parent == address(0) || lpShares[parent] == 0) {
            // 没有上级或上级没有LP，转到项目方
            usdt.safeTransfer(projectWallet, amount);
            return;
        }
        
        // 购买MAX给上级
        address[] memory path = new address[](2);
        path[0] = address(usdt);
        path[1] = address(token);
        
        uint256 expectedReward = 0;
        try router.getAmountsOut(amount, path) returns (uint256[] memory amountsOut) {
            if (amountsOut.length > 1) {
                expectedReward = amountsOut[1];
            }
        } catch {}
        
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amount,
            0,
            path,
            parent,
            block.timestamp + 300
        );
        
        emit RewardDistributed(parent, expectedReward, "DIRECT");
    }
    
    // 间推奖励
    function _distributeIndirectReward(address user, uint256 amount) internal {
        address parent = referral.parent(user);
        if (parent == address(0)) {
            usdt.safeTransfer(projectWallet, amount);
            return;
        }
        
        address grandParent = referral.parent(parent);
        if (grandParent == address(0) || lpShares[grandParent] == 0) {
            usdt.safeTransfer(projectWallet, amount);
            return;
        }
        
        // 购买MAX给间推上级
        address[] memory path = new address[](2);
        path[0] = address(usdt);
        path[1] = address(token);
        
        uint256 expectedReward = 0;
        try router.getAmountsOut(amount, path) returns (uint256[] memory amountsOut) {
            if (amountsOut.length > 1) {
                expectedReward = amountsOut[1];
            }
        } catch {}
        
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amount,
            0,
            path,
            grandParent,
            block.timestamp + 300
        );
        
        emit RewardDistributed(grandParent, expectedReward, "INDIRECT");
    }
    
    // 等级奖励
    function _distributeLevelReward(uint256 totalAmount) internal {
        // 统计各等级人数
        uint256[6] memory levelCounts; // NONE, M1-M5
        address[] memory allUsers = _getAllUsersWithLP();
        
        for (uint256 i = 0; i < allUsers.length; i++) {
            IMAXReferral.Level level = referral.userLevel(allUsers[i]);
            if (level != IMAXReferral.Level.NONE) {
                levelCounts[uint256(level)]++;
            }
        }
        
        // 分配各等级奖励
        uint256[6] memory levelRates = [uint256(0), 6, 5, 4, 3, 2]; // M1-M5对应6%,5%,4%,3%,2%
        uint256 distributed = 0;
        
        for (uint256 level = 1; level <= 5; level++) {
            if (levelCounts[level] == 0) continue;
            
            uint256 levelReward = totalAmount * levelRates[level] / 100;
            uint256 rewardPerUser = levelReward / levelCounts[level];
            
            // 分配给该等级所有用户
            for (uint256 i = 0; i < allUsers.length; i++) {
                if (uint256(referral.userLevel(allUsers[i])) == level) {
                    // 购买MAX给用户
                    address[] memory path = new address[](2);
                    path[0] = address(usdt);
                    path[1] = address(token);
                    
                    uint256 usdtAmount = rewardPerUser;
                    if (usdt.balanceOf(address(this)) < usdtAmount) {
                        usdtAmount = usdt.balanceOf(address(this));
                    }
                    
                    if (usdtAmount > 0) {
                        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
                            usdtAmount,
                            0,
                            path,
                            allUsers[i],
                            block.timestamp + 300
                        );
                        
                        emit RewardDistributed(allUsers[i], 0, "LEVEL");
                        distributed += usdtAmount;
                    }
                }
            }
        }
        
        // 剩余转到项目方
        if (distributed < totalAmount) {
            uint256 remaining = totalAmount - distributed;
            usdt.safeTransfer(projectWallet, remaining);
        }
    }
    
    // 获取所有有LP的用户
    function _getAllUsersWithLP() internal view returns (address[] memory) {
        return usersWithLP;
    }
    
    // 移除LP
    function removeLP(uint256 lpAmount) external {
        require(lpShares[msg.sender] >= lpAmount, "MAXLiquidityVault: insufficient LP");
        
        // 移除流动性
        (uint256 amountUSDT, uint256 amountToken) = router.removeLiquidity(
            address(usdt),
            address(token),
            lpAmount,
            0,
            0,
            address(this),
            block.timestamp + 300
        );
        
        // 用户获得100%的U
        usdt.safeTransfer(msg.sender, amountUSDT);
        
        // MAX代币销毁
        token.burn(amountToken);
        
        // 更新份额
        lpShares[msg.sender] -= lpAmount;
        totalLPShares -= lpAmount;
        
        // 如果LP为0，从列表中移除
        if (lpShares[msg.sender] == 0 && isUserWithLP[msg.sender]) {
            // 从数组中移除
            for (uint256 i = 0; i < usersWithLP.length; i++) {
                if (usersWithLP[i] == msg.sender) {
                    usersWithLP[i] = usersWithLP[usersWithLP.length - 1];
                    usersWithLP.pop();
                    isUserWithLP[msg.sender] = false;
                    break;
                }
            }
        }
        
        // 更新业绩（按LP占比扣除，performanceToDeduct 为6位小数）
        uint256 performanceToDeduct = (amountUSDT * 2 * totalLPShares) / (totalLPShares + lpAmount);
        if (performanceToDeduct > 0) {
            referral.subtractPerformance(msg.sender, performanceToDeduct);
        }
        
        emit LPRemoved(msg.sender, lpAmount, amountUSDT);
        
        // 触发NFT释放（如果用户持有NFT）
        try nftContract.triggerRelease(msg.sender) {} catch {}
    }
    
    // 每日结算（第一个触发的人执行）
    function settleDaily() external {
        uint256 currentDay = block.timestamp / 1 days;
        require(currentDay > lastSettleDay, "MAXLiquidityVault: already settled today");
        
        // 获取池子总价值
        (uint112 reserve0, uint112 reserve1,) = pair.getReserves();
        address token0 = pair.token0();
        uint256 poolValue;
        
        if (token0 == address(usdt)) {
            poolValue = uint256(reserve0) * 2; // USDT数量 * 2（因为LP是50/50）
        } else {
            poolValue = uint256(reserve1) * 2;
        }
        
        // 计算抽底池数量（3%）
        uint256 drawdownAmount = poolValue * dailyDrawdownRate / 10000;
        
        // 分配：1.5%打黑洞销毁，1.2%挖矿产出，0.3%质押奖励
        uint256 burnAmount = drawdownAmount * 15 / 30; // 1.5%
        uint256 miningOutput = drawdownAmount * 12 / 30; // 1.2%
        uint256 stakeReward = drawdownAmount * 3 / 30; // 0.3%
        
        // 从池子中抽取USDT（通过移除部分LP实现）
        // 计算需要移除的LP数量
        uint256 totalLP = pair.balanceOf(address(this));
        if (totalLP > 0) {
            uint256 lpToRemove = (totalLP * dailyDrawdownRate) / 10000;
            if (lpToRemove > 0) {
                (uint256 amountUSDT, uint256 amountToken) = router.removeLiquidity(
                    address(usdt),
                    address(token),
                    lpToRemove,
                    0,
                    0,
                    address(this),
                    block.timestamp + 300
                );
                
                // 1.5%买MAX打黑洞
                if (burnAmount > 0) {
                    address[] memory path = new address[](2);
                    path[0] = address(usdt);
                    path[1] = address(token);
                    uint256 usdtForBurn = amountUSDT * 15 / 30;
                    if (usdtForBurn > 0 && usdt.balanceOf(address(this)) >= usdtForBurn) {
                        uint256 tokenBalanceBefore = token.balanceOf(address(this));
                        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
                            usdtForBurn,
                            0,
                            path,
                            address(this),
                            block.timestamp + 300
                        );
                        uint256 tokenBalanceAfter = token.balanceOf(address(this));
                        uint256 received = tokenBalanceAfter - tokenBalanceBefore;
                        if (received > 0) {
                            token.burn(received);
                        }
                    }
                }
            }
        }
        
        // 更新挖矿产出（存储USDT数量，领取时再买MAX）
        dailyMiningOutput = miningOutput;
        dailyStakeReward = stakeReward;
        lastSettleDay = currentDay;
        
        emit DailySettled(drawdownAmount, miningOutput, stakeReward, burnAmount);
        
        // 分配质押奖励
        if (stakeReward > 0) {
            // 购买MAX给质押合约
            address[] memory path = new address[](2);
            path[0] = address(usdt);
            path[1] = address(token);
            uint256 usdtForStake = stakeReward;
            if (usdt.balanceOf(address(this)) >= usdtForStake) {
                uint256 tokenBalanceBefore = token.balanceOf(address(this));
                router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
                    usdtForStake,
                    0,
                    path,
                    address(this),
                    block.timestamp + 300
                );
                uint256 tokenBalanceAfter = token.balanceOf(address(this));
                uint256 received = tokenBalanceAfter - tokenBalanceBefore;
                if (received > 0 && stakeContract != address(0)) {
                    token.transfer(stakeContract, received);
                    IMAXStake(stakeContract).addReward(received, "DAILY_DRAWDOWN");
                }
            }
        }
    }
    
    // 领取挖矿收益
    function claimMining() external {
        require(totalLPShares > 0, "MAXLiquidityVault: no LP shares");
        require(lpShares[msg.sender] > 0, "MAXLiquidityVault: no LP shares");
        
        // 计算用户应得收益
        uint256 userReward = (dailyMiningOutput * lpShares[msg.sender]) / totalLPShares;
        
        if (userReward > 0) {
            // 购买MAX给用户
            address[] memory path = new address[](2);
            path[0] = address(usdt);
            path[1] = address(token);
            
            uint256 usdtAmount = userReward;
            if (usdt.balanceOf(address(this)) < usdtAmount) {
                usdtAmount = usdt.balanceOf(address(this));
            }
            
            if (usdtAmount > 0) {
                uint256 expectedReward = 0;
                try router.getAmountsOut(usdtAmount, path) returns (uint256[] memory amountsOut) {
                    if (amountsOut.length > 1) {
                        expectedReward = amountsOut[1];
                    }
                } catch {}
                
                router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
                    usdtAmount,
                    0,
                    path,
                    msg.sender,
                    block.timestamp + 300
                );
                
                emit MiningRewardClaimed(msg.sender, expectedReward);
            }
        }
        
        // 触发NFT释放（如果用户持有NFT）
        try nftContract.triggerRelease(msg.sender) {} catch {}
    }
    
    // 设置每日抽底池比例
    function setDailyDrawdownRate(uint256 rate) external onlyOwner {
        require(rate <= 1000, "MAXLiquidityVault: rate too high"); // 最大10%
        dailyDrawdownRate = rate;
    }
    
    // 查询用户待领取挖矿收益（返回MAX代币数量，需要根据当前价格计算）
    function getPendingMiningReward(address user) external view returns (uint256) {
        if (totalLPShares == 0 || lpShares[user] == 0) return 0;
        // 返回USDT数量，实际领取时会买成MAX
        return (dailyMiningOutput * lpShares[user]) / totalLPShares;
    }
}

