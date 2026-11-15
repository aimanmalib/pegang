// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {PegangAgent} from "../src/PegangAgent.sol";
import {MockB20} from "./mocks/MockB20.sol";

contract PegangAgentTest is Test {
    PegangAgent agent;
    address owner = makeAddr("owner");
    address attester = makeAddr("attester");
    address stranger = makeAddr("stranger");
    address nvda;
    address aapl;

    event Listed(address indexed token, string symbol);
    event Unlisted(address indexed token);
    event Notice(uint256 indexed id, address indexed token, uint8 indexed kind, bytes32 dataHash, string uri);
    event AttesterChanged(address indexed previousAttester, address indexed newAttester);

    function setUp() public {
        agent = new PegangAgent(owner);
        vm.prank(owner);
        agent.setAttester(attester);
        nvda = address(new MockB20("NVDAc"));
        aapl = address(new MockB20("AAPLc"));
    }

    function test_ownerAndAttester() public view {
        assertEq(agent.owner(), owner);
        assertEq(agent.attester(), attester);
    }

    function test_setAttester_emitsAndOnlyOwner() public {
        address next = makeAddr("next");
        vm.expectEmit(address(agent));
        emit AttesterChanged(attester, next);
        vm.prank(owner);
        agent.setAttester(next);
        assertEq(agent.attester(), next);

        vm.prank(attester);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attester));
        agent.setAttester(attester);
    }

    function test_list_byAttesterAndOwner() public {
        vm.expectEmit(address(agent));
        emit Listed(nvda, "NVDAc");
        vm.prank(attester);
        agent.list(nvda, "NVDAc");
        vm.prank(owner);
        agent.list(aapl, "AAPLc");
        assertTrue(agent.listed(nvda));
        assertTrue(agent.listed(aapl));
    }

    function test_list_oneByteCodeToken() public {
        // Real B20 tokens are precompiles whose code is the single byte 0xef.
        address b20 = address(0x2000);
        vm.etch(b20, hex"ef");
        vm.prank(attester);
        agent.list(b20, "TSLAc");
        assertTrue(agent.listed(b20));
    }

    function test_list_revertsForStranger() public {
        vm.prank(stranger);
        vm.expectRevert(PegangAgent.NotAttesterOrOwner.selector);
        agent.list(nvda, "NVDAc");
    }

    function test_list_revertsWithoutCode() public {
        address eoa = makeAddr("eoa");
        vm.prank(attester);
        vm.expectRevert(abi.encodeWithSelector(PegangAgent.NoCode.selector, eoa));
        agent.list(eoa, "X");
    }

    function test_list_revertsWhenAlreadyListed() public {
        vm.startPrank(attester);
        agent.list(nvda, "NVDAc");
        vm.expectRevert(abi.encodeWithSelector(PegangAgent.AlreadyListed.selector, nvda));
        agent.list(nvda, "NVDAc");
        vm.stopPrank();
    }

    function test_listMany() public {
        address[] memory t = new address[](2);
        string[] memory s = new string[](2);
        (t[0], t[1], s[0], s[1]) = (nvda, aapl, "NVDAc", "AAPLc");
        vm.prank(attester);
        agent.listMany(t, s);
        assertTrue(agent.listed(nvda) && agent.listed(aapl));
    }

    function test_listMany_lengthMismatch() public {
        address[] memory t = new address[](2);
        string[] memory s = new string[](1);
        vm.prank(owner);
        vm.expectRevert(PegangAgent.LengthMismatch.selector);
        agent.listMany(t, s);
    }

    function test_listMany_strangerReverts() public {
        vm.prank(stranger);
        vm.expectRevert(PegangAgent.NotAttesterOrOwner.selector);
        agent.listMany(new address[](1), new string[](1));
    }

    function testFuzz_listMany_batchSize(uint8 n) public {
        uint256 len = bound(n, 0, 60);
        address[] memory t = new address[](len);
        string[] memory s = new string[](len);
        for (uint256 i; i < len; ++i) {
            t[i] = address(new MockB20("X"));
        }
        uint256 max = agent.MAX_LIST_BATCH();
        vm.prank(owner);
        if (len == 0 || len > max) {
            vm.expectRevert(abi.encodeWithSelector(PegangAgent.BatchSize.selector, len));
            agent.listMany(t, s);
        } else {
            agent.listMany(t, s);
            for (uint256 i; i < len; ++i) {
                assertTrue(agent.listed(t[i]));
            }
        }
    }

    function test_unlist() public {
        vm.prank(attester);
        agent.list(nvda, "NVDAc");
        vm.expectEmit(address(agent));
        emit Unlisted(nvda);
        vm.prank(owner);
        agent.unlist(nvda);
        assertFalse(agent.listed(nvda));
    }

    function test_unlist_onlyOwnerAndListed() public {
        vm.prank(attester);
        agent.list(nvda, "NVDAc");
        vm.prank(attester);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attester));
        agent.unlist(nvda);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PegangAgent.NotListed.selector, aapl));
        agent.unlist(aapl);
    }

    function test_post_returnsSequentialIds() public {
        vm.startPrank(attester);
        agent.list(nvda, "NVDAc");
        vm.expectEmit(address(agent));
        emit Notice(1, nvda, 2, keccak256("a"), "https://example.invalid/n/1.json");
        assertEq(agent.post(nvda, 2, keccak256("a"), "https://example.invalid/n/1.json"), 1);
        assertEq(agent.post(nvda, 3, keccak256("b"), "u2"), 2);
        assertEq(agent.post(address(0), 6, keccak256("c"), "u3"), 3);
        vm.stopPrank();
        assertEq(agent.noticeCount(), 3);
    }

    function test_post_onlyAttester() public {
        vm.prank(attester);
        agent.list(nvda, "NVDAc");
        vm.prank(owner);
        vm.expectRevert(PegangAgent.NotAttester.selector);
        agent.post(nvda, 1, bytes32(0), "");
    }

    function test_post_unlistedTokenReverts() public {
        vm.prank(attester);
        vm.expectRevert(abi.encodeWithSelector(PegangAgent.NotListed.selector, nvda));
        agent.post(nvda, 2, bytes32(0), "");
    }

    function test_post_weeklyReportNeedsZeroToken() public {
        vm.startPrank(attester);
        agent.list(nvda, "NVDAc");
        vm.expectRevert(PegangAgent.ReportTokenMustBeZero.selector);
        agent.post(nvda, 6, bytes32(0), "");
        vm.stopPrank();
    }

    function testFuzz_post_kindRange(uint8 kind) public {
        vm.startPrank(attester);
        agent.list(nvda, "NVDAc");
        address token = kind == 6 ? address(0) : nvda;
        if (kind < 1 || kind > 6) {
            vm.expectRevert(abi.encodeWithSelector(PegangAgent.BadKind.selector, kind));
            agent.post(token, kind, bytes32(0), "");
        } else {
            assertEq(agent.post(token, kind, bytes32(0), ""), 1);
        }
        vm.stopPrank();
    }

    function test_zeroAttesterDisablesPosting() public {
        vm.prank(owner);
        agent.setAttester(address(0));
        vm.prank(attester);
        vm.expectRevert(PegangAgent.NotAttester.selector);
        agent.post(address(0), 6, bytes32(0), "");
    }

    function test_rejectsEther() public {
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(agent).call{value: 1}("");
        assertFalse(ok);
        assertEq(address(agent).balance, 0);
    }
}
