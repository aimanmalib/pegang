// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Test stand-in for a B20 tokenized stock: 8 decimals, settable balances and multiplier.
contract MockB20 {
    string public symbol;
    uint8 public constant decimals = 8;
    uint256 public multiplier = 1e18;
    mapping(address => uint256) public balanceOf;

    constructor(string memory symbol_) {
        symbol = symbol_;
    }

    function setBalance(address holder, uint256 amount) external {
        balanceOf[holder] = amount;
    }

    function setMultiplier(uint256 m) external {
        multiplier = m;
    }
}

/// @notice Variant whose balanceOf always reverts.
contract RevertingB20 {
    function balanceOf(address) external pure returns (uint256) {
        revert("no balance");
    }
}

/// @notice Variant whose balanceOf returns fewer than 32 bytes.
contract ShortDataB20 {
    function balanceOf(address) external pure returns (uint256) {
        assembly {
            mstore(0, 0xff)
            return(31, 1)
        }
    }
}

/// @notice Hostile variant: balanceOf tries to call back into another contract before answering.
/// @dev Not declared view, so a plain call succeeds while a staticcall cannot change state.
contract ReentrantB20 {
    address public target;
    bytes public payload;
    uint256 public calls;

    function arm(address target_, bytes calldata payload_) external {
        target = target_;
        payload = payload_;
    }

    function balanceOf(address) external returns (uint256) {
        ++calls;
        (bool ok,) = target.call(payload);
        require(ok, "callback failed");
        return 1;
    }
}
