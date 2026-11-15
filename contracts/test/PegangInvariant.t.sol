// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PegangAgent} from "../src/PegangAgent.sol";
import {PegangPass} from "../src/PegangPass.sol";
import {MockB20} from "./mocks/MockB20.sol";

/// @notice Drives random sequences of pass actions by a small set of actors.
contract PassHandler is Test {
    PegangAgent public agent;
    PegangPass public pass;
    uint256 public attesterKey;
    address[] public actors;
    address[] public tokens;
    uint256 public transferSuccesses;
    uint256 public doubleCollectSuccesses;
    uint256 public foreignSigSuccesses;

    constructor(
        PegangAgent agent_,
        PegangPass pass_,
        uint256 attesterKey_,
        address[] memory actors_,
        address[] memory tokens_
    ) {
        agent = agent_;
        pass = pass_;
        attesterKey = attesterKey_;
        actors = actors_;
        tokens = tokens_;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function tokenCount() external view returns (uint256) {
        return tokens.length;
    }

    function _pick(uint256 seed, uint256 mask) internal view returns (address[] memory t) {
        uint256 n;
        for (uint256 i; i < tokens.length; ++i) {
            if ((mask >> i) & 1 == 1) ++n;
        }
        t = new address[](n == 0 ? 1 : n);
        if (n == 0) {
            t[0] = tokens[seed % tokens.length];
            return t;
        }
        uint256 k;
        for (uint256 i; i < tokens.length; ++i) {
            if ((mask >> i) & 1 == 1) t[k++] = tokens[i];
        }
    }

    function mint(uint256 a, uint256 mask) external {
        address actor = actors[a % actors.length];
        vm.prank(actor);
        try pass.mint(_pick(a, mask)) {} catch {}
    }

    function join(uint256 a, uint256 mask) external {
        address actor = actors[a % actors.length];
        vm.prank(actor);
        try pass.join(_pick(a, mask)) {} catch {}
    }

    function leave(uint256 a, uint256 t) external {
        vm.prank(actors[a % actors.length]);
        try pass.leave(tokens[t % tokens.length]) {} catch {}
    }

    function burn(uint256 a) external {
        vm.prank(actors[a % actors.length]);
        try pass.burn() {} catch {}
    }

    function setBalance(uint256 a, uint256 t, uint256 amount) external {
        MockB20(tokens[t % tokens.length]).setBalance(actors[a % actors.length], amount % 3);
    }

    function transfer(uint256 a, uint256 b) external {
        address from = actors[a % actors.length];
        address to = actors[b % actors.length];
        uint256 id = pass.passOf(from);
        if (id == 0) return;
        vm.prank(from);
        try pass.transferFrom(from, to, id) {
            ++transferSuccesses;
        } catch {}
    }

    function collect(uint256 a, uint256 blk, bool foreign) external {
        address actor = actors[a % actors.length];
        address token = tokens[0];
        blk = blk % 4;
        uint64 deadline = uint64(block.timestamp + 1);
        address signedFor = foreign ? actors[(a + 1) % actors.length] : actor;
        bytes32 sh = keccak256(abi.encode(pass.RECEIPT_TYPEHASH(), signedFor, token, blk, uint256(1), deadline));
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(attesterKey, keccak256(abi.encodePacked("\x19\x01", pass.domainSeparator(), sh)));
        bool before = pass.collected(actor, token, blk);
        vm.prank(actor);
        try pass.collect(token, blk, 1, deadline, abi.encodePacked(r, s, v)) {
            if (before) ++doubleCollectSuccesses;
            if (signedFor != actor) ++foreignSigSuccesses;
        } catch {}
    }
}

contract PegangInvariantTest is Test {
    PegangAgent agent;
    PegangPass pass;
    PassHandler handler;

    function setUp() public {
        (address attester, uint256 key) = makeAddrAndKey("attester");
        agent = new PegangAgent(address(this));
        agent.setAttester(attester);
        pass = new PegangPass(agent, address(this), "");
        address[] memory actors = new address[](4);
        address[] memory tokens = new address[](4);
        for (uint256 i; i < 4; ++i) {
            actors[i] = makeAddr(string.concat("actor", vm.toString(i)));
            MockB20 m = new MockB20("X");
            tokens[i] = address(m);
            agent.list(tokens[i], "X");
            for (uint256 j; j < 4; ++j) {
                m.setBalance(actors[j], 1);
            }
        }
        handler = new PassHandler(agent, pass, key, actors, tokens);
        targetContract(address(handler));
    }

    function invariant_onePassPerAddress() public view {
        uint256 alive;
        for (uint256 i; i < handler.actorCount(); ++i) {
            address a = handler.actors(i);
            uint256 id = pass.passOf(a);
            assertLe(pass.balanceOf(a), 1);
            if (id != 0) {
                ++alive;
                assertEq(pass.ownerOf(id), a);
            } else {
                assertEq(pass.balanceOf(a), 0);
            }
        }
        assertEq(pass.totalPasses(), alive);
    }

    function invariant_clubSizeMatchesMembers() public view {
        for (uint256 t; t < handler.tokenCount(); ++t) {
            address token = handler.tokens(t);
            uint256 members;
            for (uint256 i; i < handler.actorCount(); ++i) {
                if (pass.inClub(handler.actors(i), token)) ++members;
            }
            assertEq(pass.clubSize(token), members);
        }
    }

    function invariant_clubsListMatchesFlags() public view {
        for (uint256 i; i < handler.actorCount(); ++i) {
            address a = handler.actors(i);
            address[] memory c = pass.clubsOf(a);
            uint256 flags;
            for (uint256 t; t < handler.tokenCount(); ++t) {
                if (pass.inClub(a, handler.tokens(t))) ++flags;
            }
            assertEq(c.length, flags);
            if (pass.passOf(a) == 0) assertEq(c.length, 0);
        }
    }

    function invariant_noTransferEverSucceeds() public view {
        assertEq(handler.transferSuccesses(), 0);
    }

    function invariant_noEther() public view {
        assertEq(address(pass).balance, 0);
        assertEq(address(agent).balance, 0);
    }

    function invariant_receiptsCollectOnceAndOnlyForSigner() public view {
        assertEq(handler.doubleCollectSuccesses(), 0);
        assertEq(handler.foreignSigSuccesses(), 0);
    }
}
