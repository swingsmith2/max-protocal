// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/**
 * @title MockUSDT
 * @dev 用于测试的假 USDT 合约，使用 6 位小数（与真实 USDT 一致）
 */
contract MockUSDT is ERC20 {
    constructor() ERC20("Mock USDT", "USDT") {
        // 铸造 10 亿 USDT 给部署者（用于测试）
        // 注意：使用 6 位小数，所以是 1_000_000_000 * 10**6
        _mint(msg.sender, 1_000_000_000 * 10**6);
    }
    
    /**
     * @dev 重写 decimals 函数，返回 6（USDT 标准小数位数）
     */
    function decimals() public pure override returns (uint8) {
        return 6;
    }
    
    /**
     * @dev 允许任何人铸造（用于测试）
     * @param to 接收地址
     * @param amount 铸造数量
     */
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
    
    /**
     * @dev 批量铸造（用于测试）
     * @param recipients 接收地址数组
     * @param amounts 数量数组
     */
    function mintBatch(address[] calldata recipients, uint256[] calldata amounts) external {
        require(recipients.length == amounts.length, "MockUSDT: arrays length mismatch");
        for (uint256 i = 0; i < recipients.length; i++) {
            _mint(recipients[i], amounts[i]);
        }
    }
}

