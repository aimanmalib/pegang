// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PegangAgent, PegangAgentMirror} from "../src/PegangAgent.sol";
import {PegangPass, PegangPassMirror} from "../src/PegangPass.sol";

/// @notice Random sequences in mirror mode: attester grants relayed by anyone issue passes, add clubs and set
/// follows; holders leave and burn; outsiders sign their own grants; old grants are replayed.
contract MirrorHandler is Test {
    PegangPass public pass;
    address public attester;
    uint256 public attesterKey;
    address[] public actors;
    address[] public tokens;
    uint256 public outsiderSuccesses;
    uint256 public doubleCollectSuccesses;
    uint256 public replaySuccesses;
    address internal lastHolder;
    address[] internal lastTokens;
    uint256 internal lastBlock;
    bytes32 internal lastConsent;
    uint64 internal lastDeadline;
    bytes internal lastSig;

    constructor(PegangPass pass_, address attester_, uint256 key_, address[] memory actors_, address[] memory tokens_) {
        pass = pass_;
        attester = attester_;
        attesterKey = key_;
        actors = actors_;
        tokens = tokens_;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function tokenCount() external view returns (uint256) {
        return tokens.length;
    }

    function _pick(uint256 mask) internal view returns (address[] memory t) {
        uint256 n;
        for (uint256 i; i < tokens.length; ++i) {
            if ((mask >> i) & 1 == 1) ++n;
        }
        if (n == 0) {
            t = new address[](1);
            t[0] = tokens[mask % tokens.length];
            return t;
        }
        t = new address[](n);
        uint256 k;
        for (uint256 i; i < tokens.length; ++i) {
            if ((mask >> i) & 1 == 1) t[k++] = tokens[i];
        }
    }

    function _grant(uint256 key, address holder, address[] memory t, uint256 blk, bytes32 consent, uint64 d)
        internal
        view
        returns (bytes memory)
    {
        bytes32 sh = keccak256(
            abi.encode(pass.PASS_GRANT_TYPEHASH(), holder, keccak256(abi.encodePacked(t)), blk, consent, d)
        );
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(key, keccak256(abi.encodePacked("\x19\x01", pass.domainSeparator(), sh)));
        return abi.encodePacked(r, s, v);
    }

    /// @dev Attester grant, submitted by a random actor (anyone may relay a grant).
    function mintFor(uint256 a, uint256 b, uint256 mask, uint256 blk) external {
        address holder = actors[a % actors.length];
        address[] memory t = _pick(mask);
        bytes32 consent = keccak256(abi.encode(a, blk));
        uint64 d = uint64(block.timestamp + 60);
        bytes memory sig = _grant(attesterKey, holder, t, blk, consent, d);
        vm.prank(actors[b % actors.length]);
        try pass.mintFor(holder, t, blk, consent, d, sig) {
            lastHolder = holder;
            lastTokens = t;
            lastBlock = blk;
            lastConsent = consent;
            lastDeadline = d;
            lastSig = sig;
        } catch {}
    }

    function joinFor(uint256 a, uint256 mask, uint256 blk) external {
        address holder = actors[a % actors.length];
        address[] memory t = _pick(mask);
        bytes32 consent = keccak256(abi.encode(a, blk));
        uint64 d = uint64(block.timestamp + 60);
        try pass.joinFor(holder, t, blk, consent, d, _grant(attesterKey, holder, t, blk, consent, d)) {} catch {}
    }

    /// @dev A grant signed by any key other than the attester's must never work.
    function outsiderMintFor(uint256 a, uint256 key, uint256 mask) external {
        key = bound(key, 1, 1e30);
        if (key == attesterKey) return;
        address holder = actors[a % actors.length];
        address[] memory t = _pick(mask);
        uint64 d = uint64(block.timestamp + 60);
        try pass.mintFor(holder, t, 1, bytes32(0), d, _grant(key, holder, t, 1, bytes32(0), d)) {
            ++outsiderSuccesses;
        } catch {}
    }

    /// @dev Resubmitting the last successful grant, even after the holder burned the pass, must fail.
    function replayLastGrant() external {
        if (lastSig.length == 0) return;
        try pass.mintFor(lastHolder, lastTokens, lastBlock, lastConsent, lastDeadline, lastSig) {
            ++replaySuccesses;
        } catch {}
    }

    function followFor(uint256 a, uint256 t, bool on) external {
        address follower = actors[a % actors.length];
        address token = tokens[t % tokens.length];
        uint64 d = uint64(block.timestamp + 60);
        bytes32 sh = keccak256(abi.encode(pass.FOLLOW_GRANT_TYPEHASH(), follower, token, on, bytes32(0), d));
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(attesterKey, keccak256(abi.encodePacked("\x19\x01", pass.domainSeparator(), sh)));
        try pass.followFor(follower, token, on, bytes32(0), d, abi.encodePacked(r, s, v)) {} catch {}
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 30));
    }

    function leave(uint256 a, uint256 t) external {
        vm.prank(actors[a % actors.length]);
        try pass.leave(tokens[t % tokens.length]) {} catch {}
    }

    function burn(uint256 a) external {
        vm.prank(actors[a % actors.length]);
        try pass.burn() {} catch {}
    }

    function collectFor(uint256 a, uint256 blk) external {
        address holder = actors[a % actors.length];
        address token = tokens[0];
        blk = blk % 4;
        uint64 deadline = uint64(block.timestamp + 1);
        bytes32 sh = keccak256(abi.encode(pass.RECEIPT_TYPEHASH(), holder, token, blk, uint256(1), deadline));
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(attesterKey, keccak256(abi.encodePacked("\x19\x01", pass.domainSeparator(), sh)));
        bool before = pass.collected(holder, token, blk);
        vm.prank(attester);
        try pass.collectFor(holder, token, blk, 1, deadline, abi.encodePacked(r, s, v)) {
            if (before) ++doubleCollectSuccesses;
        } catch {}
    }
}

/// forge-config: default.invariant.runs = 128
contract PegangMirrorInvariantTest is Test {
    PegangAgent agent;
    PegangPass pass;
    MirrorHandler handler;

    function setUp() public {
        (address attester, uint256 key) = makeAddrAndKey("attester");
        agent = new PegangAgentMirror(address(this));
        agent.setAttester(attester);
        pass = new PegangPassMirror(agent, address(this), "");
        address[] memory actors = new address[](4);
        address[] memory tokens = new address[](4);
        for (uint256 i; i < 4; ++i) {
            actors[i] = makeAddr(string.concat("actor", vm.toString(i)));
            tokens[i] = address(uint160(0xb6000 + i)); // no code, as on the testnet
            agent.list(tokens[i], "X");
        }
        handler = new MirrorHandler(pass, attester, key, actors, tokens);
        targetContract(address(handler));
    }

    function invariant_mirror_onePassPerHolder() public view {
        uint256 alive;
        for (uint256 i; i < handler.actorCount(); ++i) {
            address a = handler.actors(i);
            uint256 id = pass.passOf(a);
            assertLe(pass.balanceOf(a), 1);
            if (id != 0) {
                ++alive;
                assertEq(pass.ownerOf(id), a);
            }
        }
        assertEq(pass.totalPasses(), alive);
    }

    function invariant_mirror_clubSizeMatchesMembers() public view {
        for (uint256 t; t < handler.tokenCount(); ++t) {
            address token = handler.tokens(t);
            uint256 members;
            for (uint256 i; i < handler.actorCount(); ++i) {
                if (pass.inClub(handler.actors(i), token)) ++members;
            }
            assertEq(pass.clubSize(token), members);
        }
    }

    function invariant_mirror_onlyAttesterRelays() public view {
        assertEq(handler.outsiderSuccesses(), 0);
    }

    function invariant_mirror_grantsOnce() public view {
        assertEq(handler.replaySuccesses(), 0);
    }

    function invariant_mirror_followerCountMatchesFollows() public view {
        for (uint256 t; t < handler.tokenCount(); ++t) {
            address token = handler.tokens(t);
            uint256 follows;
            for (uint256 i; i < handler.actorCount(); ++i) {
                if (pass.isFollowing(handler.actors(i), token)) ++follows;
            }
            assertEq(pass.followerCount(token), follows);
        }
    }

    function invariant_mirror_receiptsOnce() public view {
        assertEq(handler.doubleCollectSuccesses(), 0);
    }
}
