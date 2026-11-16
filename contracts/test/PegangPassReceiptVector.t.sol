// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {PegangBase} from "./Base.t.sol";
import {PegangPass} from "../src/PegangPass.sol";
import {MockB20} from "./mocks/MockB20.sol";

/// @notice The receipt voucher signed by the API (viem) in test/fixtures/receipt-vector.json is accepted by PegangPass
///         at the vector's chain and address, and refused on another chain, at another address or by another holder.
contract PegangPassReceiptVectorTest is PegangBase {
    event DividendCollected(address indexed holder, address indexed token, uint256 updateBlock, uint256 shareDeltaE18);

    string json;
    PegangPass vp;
    address holder;
    address token;
    uint256 updateBlock;
    uint256 delta;
    uint64 deadline;
    bytes sig;

    function setUp() public override {
        super.setUp();
        json = vm.readFile("test/fixtures/receipt-vector.json");
        uint256 key = uint256(keccak256(bytes(vm.parseJsonString(json, ".keyLabel"))));
        assertEq(vm.addr(key), vm.parseJsonAddress(json, ".attester"));
        vp = PegangPass(vm.parseJsonAddress(json, ".pass"));
        holder = vm.parseJsonAddress(json, ".holder");
        token = vm.parseJsonAddress(json, ".token");
        updateBlock = vm.parseUint(vm.parseJsonString(json, ".updateBlock"));
        delta = vm.parseUint(vm.parseJsonString(json, ".shareDeltaE18"));
        deadline = uint64(vm.parseUint(vm.parseJsonString(json, ".deadline")));
        sig = vm.parseJsonBytes(json, ".signature");

        vm.chainId(vm.parseJsonUint(json, ".chainId"));
        vm.etch(address(vp), address(pass).code);
        vm.etch(token, address(nvda).code);
        vm.prank(owner);
        agent.setAttester(vm.addr(key));
        vm.prank(owner);
        agent.list(token, "NVDAc");
        MockB20(token).setBalance(holder, vm.parseUint(vm.parseJsonString(json, ".raw")));
        vm.warp(deadline - 1 days);
        vm.prank(holder);
        vp.mint(_one(token));
    }

    function test_vectorDigestMatchesContract() public view {
        bytes32 structHash = keccak256(abi.encode(vp.RECEIPT_TYPEHASH(), holder, token, updateBlock, delta, deadline));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", vp.domainSeparator(), structHash));
        assertEq(digest, vm.parseJsonBytes32(json, ".digest"));
    }

    function test_vectorShareDelta() public view {
        uint256 raw = vm.parseUint(vm.parseJsonString(json, ".raw"));
        uint256 before = vm.parseUint(vm.parseJsonString(json, ".before"));
        uint256 after_ = vm.parseUint(vm.parseJsonString(json, ".after"));
        assertEq(delta, raw * (after_ - before) / 1e8);
    }

    function test_vectorCollects() public {
        vm.expectEmit(address(vp));
        emit DividendCollected(holder, token, updateBlock, delta);
        vm.prank(holder);
        vp.collect(token, updateBlock, delta, deadline, sig);
        assertEq(vp.receiptCount(holder), 1);
    }

    function test_vectorOtherChainReverts() public {
        vm.chainId(1);
        vm.prank(holder);
        vm.expectRevert(PegangPass.BadSignature.selector);
        vp.collect(token, updateBlock, delta, deadline, sig);
    }

    function test_vectorOtherContractReverts() public {
        address other = makeAddr("otherPass");
        vm.etch(other, address(pass).code);
        vm.prank(holder);
        PegangPass(other).mint(_one(token));
        vm.prank(holder);
        vm.expectRevert(PegangPass.BadSignature.selector);
        PegangPass(other).collect(token, updateBlock, delta, deadline, sig);
    }

    function test_vectorOtherHolderReverts() public {
        MockB20(token).setBalance(bob, 1e8);
        vm.prank(bob);
        vp.mint(_one(token));
        vm.prank(bob);
        vm.expectRevert(PegangPass.BadSignature.selector);
        vp.collect(token, updateBlock, delta, deadline, sig);
    }

    function test_vectorOtherAmountReverts() public {
        vm.prank(holder);
        vm.expectRevert(PegangPass.BadSignature.selector);
        vp.collect(token, updateBlock, delta + 1, deadline, sig);
    }
}
