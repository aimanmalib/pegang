// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PegangAgent, PegangAgentMirror} from "../src/PegangAgent.sol";
import {PegangPass, PegangPassMirror} from "../src/PegangPass.sol";

/// @notice Random relay sequences in mirror mode: the attester issues, joins and collects for holders, holders
/// leave and burn, outsiders try the relay entry points.
contract MirrorHandler is Test {
    PegangPass public pass;
    address public attester;
    uint256 public attesterKey;
    address[] public actors;
    address[] public tokens;
    uint256 public outsiderSuccesses;
    uint256 public doubleCollectSuccesses;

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

    function mintFor(uint256 a, uint256 mask, uint256 blk) external {
        vm.prank(attester);
        try pass.mintFor(actors[a % actors.length], _pick(mask), blk, keccak256(abi.encode(a, blk))) {} catch {}
    }

    function joinFor(uint256 a, uint256 mask, uint256 blk) external {
        vm.prank(attester);
        try pass.joinFor(actors[a % actors.length], _pick(mask), blk, keccak256(abi.encode(a, blk))) {} catch {}
    }

    function outsiderMintFor(uint256 a, uint256 b, uint256 mask) external {
        address caller = actors[b % actors.length];
        vm.prank(caller);
        try pass.mintFor(actors[a % actors.length], _pick(mask), 1, bytes32(0)) {
            ++outsiderSuccesses;
        } catch {}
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

    function invariant_mirror_receiptsOnce() public view {
        assertEq(handler.doubleCollectSuccesses(), 0);
    }
}
