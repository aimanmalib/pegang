// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PegangAgent, PegangAgentMirror} from "../src/PegangAgent.sol";
import {PegangPass, PegangPassMirror} from "../src/PegangPass.sol";
import {IERC5192} from "../src/IERC5192.sol";
import {DeployBase} from "../script/Deploy.s.sol";
import {PegangBase} from "./Base.t.sol";
import {MirrorBase} from "./MirrorBase.t.sol";

/// @notice Mirror mode (Base Sepolia, ADR 0029 and 0030): mainnet token addresses carry no code on the testnet, so
/// the attester lists them, signs grants for passes and clubs that anyone can submit, and relays receipts for holders
/// whose balances were checked on mainnet.
contract PegangMirrorTest is MirrorBase {
    uint256 constant UPDATE_BLOCK = 22_999_000;
    uint256 constant DELTA = 25e15;

    event PassIssued(address indexed holder, uint256 indexed tokenId, uint256 mainnetBlock, bytes32 consentHash);
    event ClubsJoinedFor(address indexed holder, uint256 mainnetBlock, bytes32 consentHash);
    event ClubJoined(address indexed holder, address indexed token);
    event DividendCollected(address indexed holder, address indexed token, uint256 updateBlock, uint256 shareDeltaE18);

    function _sig(uint256 key, address holder, address token, uint256 blk, uint64 deadline)
        internal
        view
        returns (bytes memory)
    {
        bytes32 sh = keccak256(abi.encode(pass.RECEIPT_TYPEHASH(), holder, token, blk, DELTA, deadline));
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(key, keccak256(abi.encodePacked("\x19\x01", pass.domainSeparator(), sh)));
        return abi.encodePacked(r, s, v);
    }

    /// @dev Submitted by bob: any account can relay an attester grant.
    function _mintAlice() internal returns (uint256 id) {
        vm.prank(bob);
        id = _mintFor(alice, _two(nvda, tsla), MAINNET_BLOCK);
    }

    // ---- modes ----

    function test_modes() public {
        assertFalse(agent.requireCode());
        assertTrue(pass.mirror());
        PegangAgent mAgent = new PegangAgent(owner);
        PegangPass mPass = new PegangPass(mAgent, owner, "");
        assertTrue(mAgent.requireCode());
        assertFalse(mPass.mirror());
    }

    function test_list_withoutCode_onlyInMirror() public {
        address codeless = address(0xB40099);
        vm.prank(attester);
        agent.list(codeless, "X");
        assertTrue(agent.listed(codeless));

        PegangAgent mAgent = new PegangAgent(owner);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(PegangAgent.NoCode.selector, codeless));
        mAgent.list(codeless, "X");
    }

    function test_list_stillAttesterOrOwnerOnly() public {
        vm.prank(alice);
        vm.expectRevert(PegangAgent.NotAttesterOrOwner.selector);
        agent.list(address(0xB40098), "X");
    }

    // ---- mintFor ----

    function test_mintFor_issuesPassWithConsent() public {
        vm.expectEmit(true, true, false, true, address(pass));
        emit ClubJoined(alice, nvda);
        vm.expectEmit(true, true, false, true, address(pass));
        emit ClubJoined(alice, tsla);
        vm.expectEmit(true, false, false, true, address(pass));
        emit IERC5192.Locked(1);
        vm.expectEmit(true, true, false, true, address(pass));
        emit PassIssued(alice, 1, MAINNET_BLOCK, CONSENT);
        uint256 id = _mintAlice();
        assertEq(id, 1);
        assertEq(pass.ownerOf(1), alice);
        assertEq(pass.passOf(alice), 1);
        assertEq(pass.since(1), block.timestamp);
        assertTrue(pass.inClub(alice, nvda) && pass.inClub(alice, tsla));
        assertFalse(pass.inClub(alice, aapl));
        assertEq(pass.clubSize(nvda), 1);
        assertEq(pass.totalPasses(), 1);
    }

    function test_mintFor_rejectsGrantFromNonAttester() public {
        uint256[3] memory keys = [uint256(0xA11CE), uint256(0x0B0B), uint256(0x0123)];
        uint64 d = _deadline();
        for (uint256 i; i < keys.length; ++i) {
            bytes memory sig = _passGrant(keys[i], alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
            vm.expectRevert(PegangPass.BadGrant.selector);
            pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
        }
        assertEq(pass.passOf(alice), 0);
    }

    function testFuzz_mintFor_anySubmitterWithAttesterGrant(address caller) public {
        vm.prank(caller);
        _mintFor(alice, _one(nvda), MAINNET_BLOCK);
        assertEq(pass.passOf(alice), 1);
    }

    function test_mintFor_grantBindsEveryField() public {
        uint64 d = _deadline();
        bytes memory sig = _passGrant(attesterKey, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(bob, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(alice, _one(aapl), MAINNET_BLOCK, CONSENT, d, sig);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK + 1, CONSENT, d, sig);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, bytes32(0), d, sig);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d + 1, sig);
        assertEq(
            pass.hashPassGrant(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d),
            keccak256(
                abi.encodePacked(
                    "\x19\x01",
                    pass.domainSeparator(),
                    keccak256(
                        abi.encode(
                            pass.PASS_GRANT_TYPEHASH(), alice, keccak256(abi.encode(nvda)), MAINNET_BLOCK, CONSENT, d
                        )
                    )
                )
            )
        );
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, sig);
    }

    function test_mintFor_onePassPerHolder() public {
        _mintAlice();
        vm.expectRevert(PegangPass.AlreadyHasPass.selector);
        this.mintForExt(alice, _one(aapl), MAINNET_BLOCK + 1);
        assertEq(pass.totalPasses(), 1);
    }

    function test_mintFor_rejectsZeroHolder() public {
        vm.expectRevert(PegangPass.ZeroHolder.selector);
        this.mintForExt(address(0), _one(nvda), MAINNET_BLOCK);
    }

    function test_mintFor_rejectsDuplicateUnlistedAndCount() public {
        vm.expectRevert(abi.encodeWithSelector(PegangPass.DuplicateToken.selector, nvda));
        this.mintForExt(alice, _two(nvda, nvda), MAINNET_BLOCK);
        address unlisted = address(0xB40077);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.TokenNotListed.selector, unlisted));
        this.mintForExt(alice, _one(unlisted), MAINNET_BLOCK);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.TokenCount.selector, 0));
        this.mintForExt(alice, new address[](0), MAINNET_BLOCK);
    }

    function test_mintFor_afterBurnIssuesNewPass() public {
        _mintAlice();
        vm.prank(alice);
        pass.burn();
        assertEq(pass.clubSize(nvda), 0);
        uint256 id = _mintFor(alice, _one(aapl), MAINNET_BLOCK + 5);
        assertEq(id, 2);
        assertEq(pass.totalPasses(), 1);
    }

    /// @dev External wrappers so `vm.expectRevert` targets the pass call, not the signing cheatcodes before it.
    function mintForExt(address holder, address[] memory tokens, uint256 blk) external returns (uint256) {
        return _mintFor(holder, tokens, blk);
    }

    function joinForExt(address holder, address[] memory tokens, uint256 blk) external {
        _joinFor(holder, tokens, blk);
    }

    // ---- joinFor ----

    function test_joinFor_addsClubsWithConsent() public {
        _mintAlice();
        vm.expectEmit(true, true, false, true, address(pass));
        emit ClubJoined(alice, aapl);
        vm.expectEmit(true, false, false, true, address(pass));
        emit ClubsJoinedFor(alice, MAINNET_BLOCK + 9, CONSENT);
        vm.prank(bob);
        _joinFor(alice, _one(aapl), MAINNET_BLOCK + 9);
        assertEq(pass.clubsOf(alice).length, 3);
    }

    function test_joinFor_rejections() public {
        vm.expectRevert(PegangPass.NoPass.selector);
        this.joinForExt(alice, _one(aapl), MAINNET_BLOCK);
        _mintAlice();
        vm.expectRevert(abi.encodeWithSelector(PegangPass.AlreadyInClub.selector, nvda));
        this.joinForExt(alice, _one(nvda), MAINNET_BLOCK);
        uint64 d = _deadline();
        bytes memory sig = _passGrant(0xA11CE, alice, _one(aapl), MAINNET_BLOCK, CONSENT, d);
        vm.prank(alice);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.joinFor(alice, _one(aapl), MAINNET_BLOCK, CONSENT, d, sig);
    }

    // ---- collectFor ----

    function test_collectFor_recordsReceipt() public {
        _mintAlice();
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(attesterKey, alice, nvda, UPDATE_BLOCK, deadline);
        vm.expectEmit(true, true, false, true, address(pass));
        emit DividendCollected(alice, nvda, UPDATE_BLOCK, DELTA);
        vm.prank(attester);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, sig);
        assertTrue(pass.collected(alice, nvda, UPDATE_BLOCK));
        assertEq(pass.receiptCount(alice), 1);
    }

    function test_collectFor_reuseRejected() public {
        _mintAlice();
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(attesterKey, alice, nvda, UPDATE_BLOCK, deadline);
        vm.startPrank(attester);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, sig);
        vm.expectRevert(PegangPass.AlreadyCollected.selector);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, sig);
        vm.stopPrank();
        assertEq(pass.receiptCount(alice), 1);
    }

    function test_collectFor_expiredRejected() public {
        _mintAlice();
        vm.warp(1_000_000);
        uint64 deadline = uint64(block.timestamp - 1);
        bytes memory sig = _sig(attesterKey, alice, nvda, UPDATE_BLOCK, deadline);
        vm.prank(attester);
        vm.expectRevert(PegangPass.Expired.selector);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, sig);
    }

    function test_collectFor_badSignatureRejected() public {
        _mintAlice();
        uint64 deadline = uint64(block.timestamp + 1 days);
        (, uint256 otherKey) = makeAddrAndKey("other");
        bytes memory wrongSigner = _sig(otherKey, alice, nvda, UPDATE_BLOCK, deadline);
        bytes memory otherHolder = _sig(attesterKey, bob, nvda, UPDATE_BLOCK, deadline);
        bytes memory otherBlock = _sig(attesterKey, alice, nvda, UPDATE_BLOCK + 1, deadline);
        vm.startPrank(attester);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, wrongSigner);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, otherHolder);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, otherBlock);
        vm.expectRevert(PegangPass.BadSignature.selector);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, hex"1234");
        vm.stopPrank();
        assertEq(pass.receiptCount(alice), 0);
    }

    function test_collectFor_needsPassAndAttester() public {
        uint64 deadline = uint64(block.timestamp + 1 days);
        bytes memory sig = _sig(attesterKey, alice, nvda, UPDATE_BLOCK, deadline);
        vm.prank(attester);
        vm.expectRevert(PegangPass.NoPass.selector);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, sig);
        _mintAlice();
        vm.prank(alice);
        vm.expectRevert(PegangPass.NotAttester.selector);
        pass.collectFor(alice, nvda, UPDATE_BLOCK, DELTA, deadline, sig);
    }

    // ---- self-service paths are closed in mirror mode ----

    function test_selfServiceClosedInMirror() public {
        vm.startPrank(alice);
        vm.expectRevert(PegangPass.MirrorMode.selector);
        pass.mint(_one(nvda));
        vm.expectRevert(PegangPass.MirrorMode.selector);
        pass.join(_one(nvda));
        vm.expectRevert(PegangPass.MirrorMode.selector);
        pass.collect(nvda, UPDATE_BLOCK, DELTA, uint64(block.timestamp + 1), hex"");
        vm.stopPrank();
    }

    function test_holderKeepsLeaveAndBurn_andPassStaysSoulbound() public {
        _mintAlice();
        vm.startPrank(alice);
        pass.leave(nvda);
        assertEq(pass.clubSize(nvda), 0);
        vm.expectRevert(PegangPass.Soulbound.selector);
        pass.transferFrom(alice, bob, 1);
        pass.burn();
        vm.stopPrank();
        assertEq(pass.totalPasses(), 0);
    }

    function test_attesterChangeMovesGrantRight() public {
        (address next, uint256 nextKey) = makeAddrAndKey("next attester");
        uint64 d = _deadline();
        bytes memory oldSig = _passGrant(attesterKey, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        bytes memory newSig = _passGrant(nextKey, alice, _one(nvda), MAINNET_BLOCK, CONSENT, d);
        vm.prank(owner);
        agent.setAttester(next);
        vm.expectRevert(PegangPass.BadGrant.selector);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, oldSig);
        pass.mintFor(alice, _one(nvda), MAINNET_BLOCK, CONSENT, d, newSig);
        assertEq(pass.passOf(alice), 1);
    }
}

/// @notice The mainnet contracts refuse every relay entry point, even from the attester.
contract PegangMainnetRefusesRelayTest is PegangBase {
    function test_relayEntryPointsRevertNotMirror() public {
        vm.startPrank(attester);
        vm.expectRevert(PegangPass.NotMirror.selector);
        pass.mintFor(alice, _one(address(nvda)), 1, bytes32(0), uint64(block.timestamp + 1), hex"");
        vm.expectRevert(PegangPass.NotMirror.selector);
        pass.joinFor(alice, _one(address(nvda)), 1, bytes32(0), uint64(block.timestamp + 1), hex"");
        vm.expectRevert(PegangPass.NotMirror.selector);
        pass.followFor(alice, address(nvda), true, bytes32(0), uint64(block.timestamp + 1), hex"");
        vm.expectRevert(PegangPass.NotMirror.selector);
        pass.collectFor(alice, address(nvda), 1, 1, uint64(block.timestamp + 1), hex"");
        vm.stopPrank();
        assertEq(pass.passOf(alice), 0);
    }
}

contract MirrorDeployHarness is DeployBase {
    function deployAs(address owner, address attester, address[] memory t, string[] memory s, bool mirror)
        external
        returns (PegangAgent a, PegangPass p)
    {
        vm.startPrank(owner);
        (a, p) = _deployAll(owner, attester, "https://example.invalid/api/pass/", t, s, mirror);
        vm.stopPrank();
    }
}

contract MirrorDeployTest is Test {
    function _codeless(uint256 n) internal pure returns (address[] memory t, string[] memory s) {
        t = new address[](n);
        s = new string[](n);
        for (uint256 i; i < n; ++i) {
            t[i] = address(uint160(0xb5000 + i));
            s[i] = "X";
        }
    }

    function test_deployAll_mirrorListsCodelessTokens() public {
        MirrorDeployHarness h = new MirrorDeployHarness();
        (address[] memory t, string[] memory s) = _codeless(45);
        (PegangAgent a, PegangPass p) = h.deployAs(makeAddr("deployer"), makeAddr("attester"), t, s, true);
        assertTrue(p.mirror());
        assertFalse(a.requireCode());
        assertEq(address(p.agent()), address(a));
        for (uint256 i; i < t.length; ++i) {
            assertTrue(a.listed(t[i]));
        }
    }

    function test_deployAll_mirrorRefusedOnBaseMainnet() public {
        MirrorDeployHarness h = new MirrorDeployHarness();
        (address[] memory t, string[] memory s) = _codeless(1);
        vm.chainId(8453);
        vm.expectRevert(bytes("mirror contracts are for testnets only"));
        h.deployAs(makeAddr("deployer"), makeAddr("attester"), t, s, true);
    }

    function test_mirrorFlagIsExactlyOne() public {
        MirrorDeployHarness h = new MirrorDeployHarness();
        assertTrue(h.isMirrorFlag("1"));
        assertFalse(h.isMirrorFlag(""));
        assertFalse(h.isMirrorFlag("0"));
        assertFalse(h.isMirrorFlag("true"));
    }
}
