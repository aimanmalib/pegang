// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {PegangBase} from "./Base.t.sol";
import {PegangPass} from "../src/PegangPass.sol";

contract PegangPassReceiptTest is PegangBase {
    event DividendCollected(address indexed holder, address indexed token, uint256 updateBlock, uint256 shareDeltaE18);

    uint256 constant UPDATE_BLOCK = 52_041_960;
    uint256 constant DELTA = 25e15;

    function setUp() public override {
        super.setUp();
        vm.warp(1_800_000_000);
        vm.prank(alice);
        pass.mint(_one(address(nvda)));
    }

    function _digest(PegangPass p, address holder, address token, uint256 blk, uint256 delta, uint64 deadline)
        internal
        view
        returns (bytes32)
    {
        bytes32 structHash = keccak256(abi.encode(p.RECEIPT_TYPEHASH(), holder, token, blk, delta, deadline));
        return keccak256(abi.encodePacked("\x19\x01", p.domainSeparator(), structHash));
    }

    function _sign(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _sig(address holder, uint64 deadline) internal view returns (bytes memory) {
        return _sign(attesterKey, _digest(pass, holder, address(nvda), UPDATE_BLOCK, DELTA, deadline));
    }

    function test_typehashMatchesSpec() public view {
        assertEq(
            pass.RECEIPT_TYPEHASH(),
            keccak256("Receipt(address holder,address token,uint256 updateBlock,uint256 shareDeltaE18,uint64 deadline)")
        );
        (, string memory name, string memory version, uint256 chainId, address verifying,,) = pass.eip712Domain();
        assertEq(name, "Pegang");
        assertEq(version, "1");
        assertEq(chainId, block.chainid);
        assertEq(verifying, address(pass));
    }

    function test_collect() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(alice, deadline);
        vm.expectEmit(address(pass));
        emit DividendCollected(alice, address(nvda), UPDATE_BLOCK, DELTA);
        vm.prank(alice);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
        assertTrue(pass.collected(alice, address(nvda), UPDATE_BLOCK));
        assertEq(pass.receiptCount(alice), 1);
    }

    function test_collect_twiceReverts() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(alice, deadline);
        vm.startPrank(alice);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
        vm.expectRevert(PegangPass.AlreadyCollected.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
        vm.stopPrank();
    }

    function testFuzz_collect_deadline(uint64 deadline) public {
        bytes memory sig = _sig(alice, deadline);
        vm.prank(alice);
        if (deadline < block.timestamp) {
            vm.expectRevert(PegangPass.Expired.selector);
            pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
        } else {
            pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
            assertEq(pass.receiptCount(alice), 1);
        }
    }

    function test_collect_needsPass() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(bob, deadline);
        vm.prank(bob);
        vm.expectRevert(PegangPass.NoPass.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
    }

    function test_collect_signatureForOtherHolderRejected() public {
        nvda.setBalance(bob, 1);
        vm.prank(bob);
        pass.mint(_one(address(nvda)));
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sigForAlice = _sig(alice, deadline);
        vm.prank(bob);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sigForAlice);
    }

    function test_collect_signatureForOtherContractRejected() public {
        PegangPass other = new PegangPass(agent, owner, "");
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sign(attesterKey, _digest(other, alice, address(nvda), UPDATE_BLOCK, DELTA, deadline));
        vm.prank(alice);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
    }

    function test_collect_signatureForOtherChainRejected() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(alice, deadline); // signed for the current chain id
        vm.chainId(84532);
        vm.prank(alice);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
    }

    function test_collect_wrongSignerRejected() public {
        (, uint256 otherKey) = makeAddrAndKey("intruder");
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sign(otherKey, _digest(pass, alice, address(nvda), UPDATE_BLOCK, DELTA, deadline));
        vm.prank(alice);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
    }

    function test_collect_tamperedFieldsRejected() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(alice, deadline);
        vm.startPrank(alice);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA + 1, deadline, sig);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK + 1, DELTA, deadline, sig);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(aapl), UPDATE_BLOCK, DELTA, deadline, sig);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline + 1, sig);
        vm.stopPrank();
    }

    function test_collect_malformedSignatureRejected() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        vm.startPrank(alice);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, hex"1234");
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, new bytes(65));
        vm.stopPrank();
    }

    function test_collect_rotatedAttesterInvalidatesOldSignatures() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(alice, deadline);
        vm.prank(owner);
        agent.setAttester(makeAddr("newAttester"));
        vm.prank(alice);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
    }

    function test_collect_highSMalleatedSignatureRejected() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes32 digest = _digest(pass, alice, address(nvda), UPDATE_BLOCK, DELTA, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(attesterKey, digest);
        uint256 n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        bytes32 s2 = bytes32(n - uint256(s));
        uint8 v2 = v == 27 ? 28 : 27;
        assertEq(ecrecover(digest, v2, r, s2), attester, "malleated form recovers the same signer");
        vm.prank(alice);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, abi.encodePacked(r, s2, v2));
    }

    function test_collect_zeroAttesterAcceptsNothing() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(alice, deadline);
        vm.prank(owner);
        agent.setAttester(address(0));
        vm.startPrank(alice);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, sig);
        // r = s = 0 makes ecrecover return address(0); it must not match the zero attester.
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collect(address(nvda), UPDATE_BLOCK, DELTA, deadline, abi.encodePacked(bytes32(0), bytes32(0), uint8(27)));
        vm.stopPrank();
    }
}
