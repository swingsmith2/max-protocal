// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./MAXAdmin.sol";
import "./security/MAXReentrancyGuard.sol";
import "./interfaces/IMAXToken.sol";
import "./interfaces/IMAXReferral.sol";
import "./interfaces/IMAXNFT.sol";
import "./interfaces/IMAXStake.sol";
import "./interfaces/IPancakeRouter.sol";
import "./interfaces/IPancakePair.sol";
import "./interfaces/IPancakeFactory.sol";
import "./interfaces/ILevelChangeHook.sol";

contract MAXLiquidityVault is MAXAdmin, MAXReentrancyGuard, ILevelChangeHook {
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
    mapping(address => uint256) public lastMiningClaimedAt; // 最近一次领取挖矿收益的时间戳
    
    // 等级奖励累积
    mapping(uint8 => uint256) public levelAccRewardPerShare;
    mapping(uint8 => uint256) public levelTotalShares;
    mapping(uint8 => uint256) public levelPendingReward;
    mapping(address => uint256) public pendingLevelReward;
    mapping(address => uint256) public userLevelRewardDebt;
    mapping(address => uint8) public userCurrentLevel;
    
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
    event ActionTimestamp(bytes32 indexed action, address indexed user, uint256 timestamp);
    
    uint256 private constant SLIPPAGE_BPS = 1500; // 15%
    uint256 private constant BPS_DENOMINATOR = 10_000;
    uint256 private constant MAX_LEVEL_REWARD_USERS = 200;
    uint256 private constant ACC_PRECISION = 1e18;
    bytes32 private constant ACTION_DEPOSIT = keccak256("DEPOSIT");
    bytes32 private constant ACTION_ADD_LP = keccak256("ADD_LP");
    bytes32 private constant ACTION_REMOVE_LP = keccak256("REMOVE_LP");
    bytes32 private constant ACTION_CLAIM_MINING = keccak256("CLAIM_MINING");
    bytes32 private constant ACTION_CLAIM_LEVEL = keccak256("CLAIM_LEVEL");
    bytes32 private constant ACTION_SETTLE_DAILY = keccak256("SETTLE_DAILY");
    
    constructor(
        address _projectWallet
    ) MAXAdmin(_projectWallet) {
    }
    
    function onLevelChange(address user, uint8 oldLevel, uint8 newLevel) external override {
        require(msg.sender == address(referral), "MAXLiquidityVault: unauthorized hook");
        _handleLevelChange(user, oldLevel, newLevel);
    }

    function _getMinAmountOut(uint256 amountIn, address[] memory path) internal view returns (uint256) {
        require(amountIn > 0, "MAXLiquidityVault: zero input amount");
        require(path.length == 2, "MAXLiquidityVault: invalid path");
        uint256[] memory amounts = router.getAmountsOut(amountIn, path);
        uint256 expected = amounts[1];
        require(expected > 0, "MAXLiquidityVault: zero quote");
        return (expected * (BPS_DENOMINATOR - SLIPPAGE_BPS)) / BPS_DENOMINATOR;
    }
    
    function _swapToSelf(address[] memory path, uint256 amountIn) internal returns (uint256) {
        IERC20 outToken = IERC20(path[path.length - 1]);
        uint256 balanceBefore = outToken.balanceOf(address(this));
        uint256 minAmount = _getMinAmountOut(amountIn, path);
        
        // 使用标准 swap（合约内部调用，USDT 没有转账手续费）
        uint256[] memory amounts = router.swapExactTokensForTokens(
            amountIn,
            minAmount,
            path,
            address(this),
            block.timestamp + 300
        );
        
        uint256 balanceAfter = outToken.balanceOf(address(this));
        uint256 received = balanceAfter - balanceBefore;
        require(received >= minAmount, "MAXLiquidityVault: insufficient tokens received");
        return received;
    }
    
    function _swapToAddress(address[] memory path, uint256 amountIn, address recipient) internal returns (uint256) {
        // 先 swap 到 Vault（因为 MAXToken 只允许内部合约从 Pair 买入）
        // 然后再 transfer 给目标地址
        uint256 received = _swapToSelf(path, amountIn);
        
        // 转账给目标地址
        IERC20 outToken = IERC20(path[path.length - 1]);
        outToken.safeTransfer(recipient, received);
        
        return received;
    }
    
    function _releasePendingLevelReward(uint8 level) internal {
        if (level == 0) return;
        uint256 pending = levelPendingReward[level];
        if (pending > 0 && levelTotalShares[level] > 0) {
            levelAccRewardPerShare[level] += (pending * ACC_PRECISION) / levelTotalShares[level];
            levelPendingReward[level] = 0;
        }
    }
    
    function _settleUserLevelReward(address user) internal {
        uint8 level = userCurrentLevel[user];
        if (level == 0) {
            userLevelRewardDebt[user] = 0;
            return;
        }
        
        uint256 lp = lpShares[user];
        if (lp == 0) {
            userLevelRewardDebt[user] = 0;
            return;
        }
        
        uint256 acc = levelAccRewardPerShare[level];
        uint256 accumulated = (lp * acc) / ACC_PRECISION;
        uint256 debt = userLevelRewardDebt[user];
        if (accumulated >= debt) {
            pendingLevelReward[user] += accumulated - debt;
        }
        userLevelRewardDebt[user] = accumulated;
    }
    
    function _handleLevelChange(address user, uint8 oldLevel, uint8 newLevel) internal {
        if (oldLevel == newLevel) return;
        
        _settleUserLevelReward(user);
        uint256 lp = lpShares[user];
        
        if (oldLevel != 0 && levelTotalShares[oldLevel] >= lp) {
            levelTotalShares[oldLevel] -= lp;
        }
        
        userCurrentLevel[user] = newLevel;
        
        if (newLevel != 0) {
            levelTotalShares[newLevel] += lp;
            _releasePendingLevelReward(newLevel);
            userLevelRewardDebt[user] = (lp * levelAccRewardPerShare[newLevel]) / ACC_PRECISION;
        } else {
            userLevelRewardDebt[user] = 0;
        }
    }
    
    function _syncUserLevel(address user) internal {
        uint8 actualLevel = uint8(referral.userLevel(user));
        uint8 recorded = userCurrentLevel[user];
        if (actualLevel != recorded) {
            _handleLevelChange(user, recorded, actualLevel);
        }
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
     */
    function initialize(
        address _token,
        address _referral,
        address _nftContract,
        address _stakeContract,
        address _usdt,
        address _router
    ) external onlyOwner{
        require(!_initialized, "MAXLiquidityVault: already initialized");
        require(_token != address(0), "MAXLiquidityVault: zero token address");
        require(_referral != address(0), "MAXLiquidityVault: zero referral address");
        require(_nftContract != address(0), "MAXLiquidityVault: zero nft contract address");
        require(_stakeContract != address(0), "MAXLiquidityVault: zero stake contract address");
        require(_usdt != address(0), "MAXLiquidityVault: zero usdt address");
        require(_router != address(0), "MAXLiquidityVault: zero router address");
        
        token = IMAXToken(_token);
        referral = IMAXReferral(_referral);
        nftContract = IMAXNFT(_nftContract);
        stakeContract = _stakeContract;
        usdt = IERC20(_usdt);
        router = IPancakeRouter(_router);
        
        address factoryAddr = router.factory();
        if (factoryAddr != address(0)) {
            IPancakeFactory factory = IPancakeFactory(factoryAddr);
            address currentPair = factory.getPair(address(usdt), address(token));
            if (currentPair == address(0)) {
                currentPair = factory.createPair(address(usdt), address(token));
            }
            pair = IPancakePair(currentPair);
        }

        // 授权
        usdt.forceApprove(_router, type(uint256).max);
        // token 是接口类型，需要先转换为 IERC20 才能使用 forceApprove
        IERC20(address(token)).forceApprove(_router, type(uint256).max);
        // 授权 LP token 给 router（用于移除流动性）
        IERC20(address(pair)).forceApprove(_router, type(uint256).max);
        
        _initialized = true;
        
        emit Initialized(_token, _referral, _nftContract, _stakeContract, _usdt, _router, address(pair));
    }
    
    // 入金
    function deposit(uint256 amountUSDT) external nonReentrant {
        require(amountUSDT > 0, "MAXLiquidityVault: zero input amount");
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
        emit ActionTimestamp(ACTION_DEPOSIT, msg.sender, block.timestamp);
    }
    
    // 添加流动性
    function _addLiquidity(uint256 usdtAmount, address user) internal {
        uint256 usdtForLiquidity = usdtAmount / 2;
        uint256 usdtForSwap = usdtAmount - usdtForLiquidity;
        
        _syncUserLevel(user);
        _settleUserLevelReward(user);
        uint8 userLevelSnapshot = userCurrentLevel[user];
        
        uint256 contractUSDTBalance = usdt.balanceOf(address(this));
        require(contractUSDTBalance >= usdtAmount, "MAXLiquidityVault: insufficient USDT for LP");
        
        address[] memory path = new address[](2);
        path[0] = address(usdt);
        path[1] = address(token);
        
        (uint112 reserve0, uint112 reserve1,) = pair.getReserves();
        require(reserve0 > 0 || reserve1 > 0, "MAXLiquidityVault: no liquidity in pool");
        
        uint256 actualTokenAmount = _swapToSelf(path, usdtForSwap);
        
        require(usdt.balanceOf(address(this)) >= usdtForLiquidity, "MAXLiquidityVault: insufficient USDT after swap");
        require(token.balanceOf(address(this)) >= actualTokenAmount, "MAXLiquidityVault: insufficient MAX after swap");
        
        (, uint256 amountB, uint256 liquidity) = router.addLiquidity(
            address(usdt),
            address(token),
            usdtForLiquidity,
            actualTokenAmount,
            0,
            0,
            address(this),
            block.timestamp + 300
        );
        
        // 记录用户LP份额
        lpShares[user] += liquidity;
        totalLPShares += liquidity;
        
        if (userLevelSnapshot != 0) {
            levelTotalShares[userLevelSnapshot] += liquidity;
            _releasePendingLevelReward(userLevelSnapshot);
            userLevelRewardDebt[user] = (lpShares[user] * levelAccRewardPerShare[userLevelSnapshot]) / ACC_PRECISION;
        } else {
            userLevelRewardDebt[user] = 0;
        }
        
        // 添加到用户列表
        if (!isUserWithLP[user] && liquidity > 0) {
            usersWithLP.push(user);
            isUserWithLP[user] = true;
        }
        
        emit LPAdded(usdtForLiquidity, amountB, liquidity);
        emit ActionTimestamp(ACTION_ADD_LP, user, block.timestamp);
    }
    
    // 分配NFT奖励
    function _distributeToNFT(uint256 amount) internal {
        // 购买MAX代币
        address[] memory path = new address[](2);
        path[0] = address(usdt);
        path[1] = address(token);
        
        uint256 received = _swapToSelf(path, amount);
        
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
        
        uint256 received = _swapToSelf(path, amount);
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
        
        uint256 minReward = _swapToAddress(path, amount, parent);
        emit RewardDistributed(parent, minReward, "DIRECT");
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
        
        uint256 minReward = _swapToAddress(path, amount, grandParent);
        emit RewardDistributed(grandParent, minReward, "INDIRECT");
    }
    
    // 等级奖励
    function _distributeLevelReward(uint256 totalAmount) internal {
        uint256[6] memory levelRates = [uint256(0), 6, 5, 4, 3, 2]; // M1-M5对应6%,5%,4%,3%,2%
        uint256 allocated;
        
        for (uint8 level = 1; level <= 5; level++) {
            uint256 levelReward = totalAmount * levelRates[level] / 100;
            if (levelReward == 0) continue;
            allocated += levelReward;
            
            if (levelTotalShares[level] == 0) {
                levelPendingReward[level] += levelReward;
            } else {
                uint256 totalReward = levelReward + levelPendingReward[level];
                levelAccRewardPerShare[level] += (totalReward * ACC_PRECISION) / levelTotalShares[level];
                levelPendingReward[level] = 0;
            }
        }
        
        if (allocated < totalAmount) {
            uint256 remaining = totalAmount - allocated;
            usdt.safeTransfer(projectWallet, remaining);
        }
    }
    
    // 移除LP
    function removeLP(uint256 lpAmount) external nonReentrant {
        require(lpShares[msg.sender] >= lpAmount, "MAXLiquidityVault: insufficient LP");
        uint256 totalSharesBefore = totalLPShares;
        
        _syncUserLevel(msg.sender);
        _settleUserLevelReward(msg.sender);
        uint8 userLevelSnapshot = userCurrentLevel[msg.sender];
        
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
        uint256 remainingShares = totalLPShares;
        
        if (userLevelSnapshot != 0) {
            uint256 totalForLevel = levelTotalShares[userLevelSnapshot];
            if (totalForLevel >= lpAmount) {
                levelTotalShares[userLevelSnapshot] = totalForLevel - lpAmount;
            } else {
                levelTotalShares[userLevelSnapshot] = 0;
            }
            _releasePendingLevelReward(userLevelSnapshot);
            userLevelRewardDebt[msg.sender] = (lpShares[msg.sender] * levelAccRewardPerShare[userLevelSnapshot]) / ACC_PRECISION;
        } else {
            userLevelRewardDebt[msg.sender] = 0;
        }
        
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
        uint256 performanceToDeduct = 0;
        if (totalSharesBefore > 0) {
            performanceToDeduct = (amountUSDT * 2 * remainingShares) / totalSharesBefore;
        }
        if (performanceToDeduct > 0) {
            referral.subtractPerformance(msg.sender, performanceToDeduct);
        }
        
        emit LPRemoved(msg.sender, lpAmount, amountUSDT);
        emit ActionTimestamp(ACTION_REMOVE_LP, msg.sender, block.timestamp);
        
        // 触发NFT释放（如果用户持有NFT）
        try nftContract.triggerRelease(msg.sender) {} catch {}
    }
    
    // 每日结算（第一个触发的人执行）
    function settleDaily() external nonReentrant {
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
                (uint256 amountUSDT, ) = router.removeLiquidity(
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
                        uint256 received = _swapToSelf(path, usdtForBurn);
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
                uint256 received = _swapToSelf(path, usdtForStake);
                if (received > 0 && stakeContract != address(0)) {
                    token.transfer(stakeContract, received);
                    IMAXStake(stakeContract).addReward(received, "DAILY_DRAWDOWN");
                }
            }
        }
        
        emit ActionTimestamp(ACTION_SETTLE_DAILY, msg.sender, block.timestamp);
    }
    
    // 领取挖矿收益
    function claimMining() external nonReentrant {
        require(totalLPShares > 0, "MAXLiquidityVault: no LP shares");
        require(lpShares[msg.sender] > 0, "MAXLiquidityVault: no LP shares");
        require(block.timestamp > lastMiningClaimedAt[msg.sender], "MAXLiquidityVault: already claimed");
        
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
                lastMiningClaimedAt[msg.sender] = block.timestamp;
                uint256 minReward = _swapToAddress(path, usdtAmount, msg.sender);
                emit MiningRewardClaimed(msg.sender, minReward);
                emit ActionTimestamp(ACTION_CLAIM_MINING, msg.sender, block.timestamp);
            }
        }
        
        // 触发NFT释放（如果用户持有NFT）
        try nftContract.triggerRelease(msg.sender) {} catch {}
    }
    
    function claimLevelReward() external nonReentrant {
        _syncUserLevel(msg.sender);
        _settleUserLevelReward(msg.sender);
        
        uint256 pendingReward = pendingLevelReward[msg.sender];
        require(pendingReward > 0, "MAXLiquidityVault: no level reward");
        require(usdt.balanceOf(address(this)) >= pendingReward, "MAXLiquidityVault: insufficient reward balance");
        
        pendingLevelReward[msg.sender] = 0;
        address[] memory path = new address[](2);
        path[0] = address(usdt);
        path[1] = address(token);
        
        uint256 amountOut = _swapToAddress(path, pendingReward, msg.sender);
        emit RewardDistributed(msg.sender, amountOut, "LEVEL");
        emit ActionTimestamp(ACTION_CLAIM_LEVEL, msg.sender, block.timestamp);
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

