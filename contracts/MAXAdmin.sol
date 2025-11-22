// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract MAXAdmin {
    address public owner;
    address public projectWallet; // 项目方地址
    
    // 开关管理
    mapping(bytes32 => bool) public switches;
    
    // 事件
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event SwitchUpdated(bytes32 indexed key, bool value);
    event ProjectWalletUpdated(address indexed oldWallet, address indexed newWallet);
    
    modifier onlyOwner() {
        require(msg.sender == owner, "MAXAdmin: caller is not owner");
        _;
    }
    
    constructor(address _projectWallet) {
        owner = msg.sender;
        projectWallet = _projectWallet;
        emit OwnershipTransferred(address(0), msg.sender);
    }
    
    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "MAXAdmin: new owner is zero address");
        address oldOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(oldOwner, newOwner);
    }
    
    function setSwitch(bytes32 key, bool value) external onlyOwner {
        switches[key] = value;
        emit SwitchUpdated(key, value);
    }
    
    function setProjectWallet(address _projectWallet) external onlyOwner {
        require(_projectWallet != address(0), "MAXAdmin: zero address");
        address oldWallet = projectWallet;
        projectWallet = _projectWallet;
        emit ProjectWalletUpdated(oldWallet, _projectWallet);
    }
}

