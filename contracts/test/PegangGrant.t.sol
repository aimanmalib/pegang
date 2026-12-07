// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {PegangAgent} from "../src/PegangAgent.sol";
import {PegangPass} from "../src/PegangPass.sol";
import {MirrorBase} from "./MirrorBase.t.sol";

/// @notice Signed grants in mirror mode (ADR 0030): only an attester signature, once, before its deadline, on the
/// mirror contracts, for listed tokens.
contract PegangGrantTest is MirrorBase {
    uint256 constant OTHER_KEY = 0xBADBAD;

    event Followed(address indexed follower, address indexed token, bytes32 consentHash);
    event Unfollowed(address indexed follower, address indexed token);

    function test_mintFor_wrongSigner() public {
        uint64 d = _deadline();
        bytes memory sig = _passGrant(OTHER_KEY, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
        assertEq(pass.passOf(alice), 0);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, hex"1234");
    }

    /// @dev The holder burns, so only the used-grant check stops the same grant issuing a second pass.
    function test_mintFor_replay() public {
        uint64 d = _deadline();
        bytes memory sig = _passGrant(attesterKey, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
        assertTrue(pass.usedGrant(pass.hashPassGrant(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d)));
        vm.prank(alice);
        pass.burn();
        vm.expectRevert(PegangPass.GrantUsed.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
        assertEq(pass.passOf(alice), 0);
        assertEq(pass.minted(), 1);
    }

    function test_joinFor_replay() public {
        _mintFor(alice, _one(nvda), MAINNET_BLOCK);
        uint64 d = _deadline();
        bytes memory sig = _passGrant(attesterKey, alice, _one(aapl), MAINNET_BLOCK + 1, CONSENT, d);
        pass.joinFor(alice, _one(aapl), MAINNET_BLOCK + 1, CONSENT, d, sig);
        vm.prank(alice);
        pass.leave(aapl);
        vm.expectRevert(PegangPass.GrantUsed.selector);
        pass.joinFor(alice, _one(aapl), MAINNET_BLOCK + 1, CONSENT, d, sig);
        assertFalse(pass.inClub(alice, aapl));
    }

    function test_mintFor_expired() public {
        uint64 d = _deadline();
        bytes memory sig = _passGrant(attesterKey, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        vm.warp(uint256(d) + 1);
        vm.expectRevert(PegangPass.GrantExpired.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
        assertEq(pass.passOf(alice), 0);
    }

    function test_mintFor_validUntilDeadlineInclusive() public {
        uint64 d = _deadline();
        bytes memory sig = _passGrant(attesterKey, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        vm.warp(d);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
        assertEq(pass.passOf(alice), 1);
    }

    function test_followFor_wrongSigner() public {
        uint64 d = _deadline();
        bytes memory sig = _followGrant(OTHER_KEY, alice, nvda, true, CONSENT, d);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.followFor(alice, nvda, true, CONSENT, d, sig);
        assertFalse(pass.isFollowing(alice, nvda));
        // A grant to follow cannot be used to unfollow, nor for another follower or token.
        sig = _followGrant(attesterKey, alice, nvda, true, CONSENT, d);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.followFor(alice, nvda, false, CONSENT, d, sig);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.followFor(bob, nvda, true, CONSENT, d, sig);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.followFor(alice, aapl, true, CONSENT, d, sig);
    }

    /// @dev Follow, unfollow, then replay the first grant: only the used-grant check stops it.
    function test_followFor_replay() public {
        uint64 d = _deadline();
        bytes memory onSig = _followGrant(attesterKey, alice, nvda, true, CONSENT, d);
        pass.followFor(alice, nvda, true, CONSENT, d, onSig);
        _followFor(alice, nvda, false);
        vm.expectRevert(PegangPass.GrantUsed.selector);
        pass.followFor(alice, nvda, true, CONSENT, d, onSig);
        assertFalse(pass.isFollowing(alice, nvda));
        assertEq(pass.followerCount(nvda), 0);
    }

    function test_followFor_expired() public {
        uint64 d = _deadline();
        bytes memory sig = _followGrant(attesterKey, alice, nvda, true, CONSENT, d);
        vm.warp(uint256(d) + 1);
        vm.expectRevert(PegangPass.GrantExpired.selector);
        pass.followFor(alice, nvda, true, CONSENT, d, sig);
        assertFalse(pass.isFollowing(alice, nvda));
    }

    function test_grant_mainnetModeReverts() public {
        PegangAgent mAgent = new PegangAgent(owner);
        PegangPass mPass = new PegangPass(mAgent, owner, "");
        vm.prank(owner);
        mAgent.setAttester(attester);
        PegangPass mirrorPass = pass;
        pass = mPass; // sign against the mainnet domain, so only the mode check can refuse
        uint64 d = _deadline();
        bytes memory passSig = _passGrant(attesterKey, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        bytes memory followSig = _followGrant(attesterKey, alice, nvda, true, CONSENT, d);
        pass = mirrorPass;
        vm.startPrank(attester);
        vm.expectRevert(PegangPass.NotMirror.selector);
        mPass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, passSig);
        vm.expectRevert(PegangPass.NotMirror.selector);
        mPass.joinFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, passSig);
        vm.expectRevert(PegangPass.NotMirror.selector);
        mPass.followFor(alice, nvda, true, CONSENT, d, followSig);
        vm.stopPrank();
        assertEq(mPass.passOf(alice), 0);
        assertFalse(mPass.isFollowing(alice, nvda));
        assertFalse(mPass.usedGrant(mPass.hashPassGrant(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d)));
    }

    function test_followFor_unlistedReverts() public {
        address unlisted = address(0xB40077);
        uint64 d = _deadline();
        bytes memory sig = _followGrant(attesterKey, alice, unlisted, true, CONSENT, d);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.TokenNotListed.selector, unlisted));
        pass.followFor(alice, unlisted, true, CONSENT, d, sig);
        assertEq(pass.followerCount(unlisted), 0);
    }

    function test_followFor_onOffAndCounts() public {
        vm.expectEmit(true, true, false, true, address(pass));
        emit Followed(alice, nvda, CONSENT);
        vm.prank(bob); // anyone can submit
        _followFor(alice, nvda, true);
        _followFor(bob, nvda, true);
        assertTrue(pass.isFollowing(alice, nvda));
        assertEq(pass.followerCount(nvda), 2);
        assertEq(pass.passOf(alice), 0); // following needs no pass

        vm.expectEmit(true, true, false, true, address(pass));
        emit Unfollowed(alice, nvda);
        _followFor(alice, nvda, false);
        assertFalse(pass.isFollowing(alice, nvda));
        assertEq(pass.followerCount(nvda), 1);
    }

    function test_followFor_twiceAndUnfollowNotFollowing() public {
        _followFor(alice, nvda, true);
        vm.warp(block.timestamp + 1); // a fresh grant, so the used-grant check does not answer first
        vm.expectRevert(PegangPass.AlreadyFollowing.selector);
        this.followForExt(alice, nvda, true);
        vm.expectRevert(PegangPass.NotFollowing.selector);
        this.followForExt(alice, aapl, false);
        vm.expectRevert(PegangPass.ZeroHolder.selector);
        this.followForExt(address(0), nvda, true);
    }

    function test_followFor_delistedTokenCanBeUnfollowed() public {
        _followFor(alice, nvda, true);
        vm.prank(owner);
        agent.unlist(nvda);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.TokenNotListed.selector, nvda));
        this.followForExt(bob, nvda, true);
        _followFor(alice, nvda, false);
        assertEq(pass.followerCount(nvda), 0);
    }

    function testFuzz_mintFor_randomSignerReverts(uint256 key) public {
        key = bound(key, 1, SECP256K1_ORDER - 1);
        vm.assume(key != attesterKey);
        uint64 d = _deadline();
        bytes memory sig = _passGrant(key, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
    }

    function testFuzz_followFor_randomSignerReverts(uint256 key, bool on) public {
        key = bound(key, 1, SECP256K1_ORDER - 1);
        vm.assume(key != attesterKey);
        uint64 d = _deadline();
        bytes memory sig = _followGrant(key, alice, nvda, on, CONSENT, d);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.followFor(alice, nvda, on, CONSENT, d, sig);
    }

    function followForExt(address follower, address token, bool on) external {
        _followFor(follower, token, on);
    }
}
