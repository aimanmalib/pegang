// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PegangAgent} from "../src/PegangAgent.sol";
import {PegangPass} from "../src/PegangPass.sol";
import {MockB20} from "./mocks/MockB20.sol";

/// @notice Shared fixture: agent + pass, three listed mock tokens, one holder with balances.
abstract contract PegangBase is Test {
    PegangAgent agent;
    PegangPass pass;
    address owner = makeAddr("owner");
    address attester;
    uint256 attesterKey;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    MockB20 nvda;
    MockB20 aapl;
    MockB20 tsla;

    function setUp() public virtual {
        (attester, attesterKey) = makeAddrAndKey("attester");
        agent = new PegangAgent(owner);
        pass = new PegangPass(agent, owner, "https://example.invalid/api/pass/");
        vm.prank(owner);
        agent.setAttester(attester);
        nvda = new MockB20("NVDAc");
        aapl = new MockB20("AAPLc");
        tsla = new MockB20("TSLAc");
        vm.startPrank(attester);
        agent.list(address(nvda), "NVDAc");
        agent.list(address(aapl), "AAPLc");
        agent.list(address(tsla), "TSLAc");
        vm.stopPrank();
        nvda.setBalance(alice, 5e8);
        aapl.setBalance(alice, 1);
        tsla.setBalance(alice, 2e8);
    }

    function _one(address a) internal pure returns (address[] memory t) {
        t = new address[](1);
        t[0] = a;
    }

    function _two(address a, address b) internal pure returns (address[] memory t) {
        t = new address[](2);
        (t[0], t[1]) = (a, b);
    }
}
