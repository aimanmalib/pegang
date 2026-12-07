// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PegangAgent, PegangAgentMirror} from "../src/PegangAgent.sol";
import {PegangPass, PegangPassMirror} from "../src/PegangPass.sol";

/// @notice Shared mirror-mode fixture (Base Sepolia, ADR 0029 and 0030): codeless token addresses listed by the
/// attester, plus helpers that sign `PassGrant` and `FollowGrant` the way the API will, without the contract's
/// own hash helpers, so the encoding is checked independently.
abstract contract MirrorBase is Test {
    PegangAgent agent;
    PegangPass pass;
    address owner = makeAddr("owner");
    address attester;
    uint256 attesterKey;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    // Base mainnet token addresses as seen from the testnet: no code.
    address nvda = address(0xB40001);
    address aapl = address(0xB40002);
    address tsla = address(0xB40003);

    uint256 constant MAINNET_BLOCK = 23_000_000;
    bytes32 constant CONSENT = keccak256("consent document");
    uint64 constant GRANT_TTL = 10 minutes;

    function setUp() public virtual {
        (attester, attesterKey) = makeAddrAndKey("attester");
        agent = new PegangAgentMirror(owner);
        pass = new PegangPassMirror(agent, owner, "https://example.invalid/api/pass/");
        vm.prank(owner);
        agent.setAttester(attester);
        vm.startPrank(attester);
        agent.list(nvda, "NVDAc");
        agent.list(aapl, "AAPLc");
        agent.list(tsla, "TSLAc");
        vm.stopPrank();
    }

    function _one(address a) internal pure returns (address[] memory t) {
        t = new address[](1);
        t[0] = a;
    }

    function _two(address a, address b) internal pure returns (address[] memory t) {
        t = new address[](2);
        (t[0], t[1]) = (a, b);
    }

    function _deadline() internal view returns (uint64) {
        return uint64(block.timestamp + GRANT_TTL);
    }

    function _sign(uint256 key, bytes32 structHash) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(key, keccak256(abi.encodePacked("\x19\x01", pass.domainSeparator(), structHash)));
        return abi.encodePacked(r, s, v);
    }

    function _passGrant(
        uint256 key,
        address holder,
        address[] memory tokens,
        uint256 blk,
        bytes32 consent,
        uint64 deadline
    ) internal view returns (bytes memory) {
        bytes32 tokensHash = keccak256(abi.encodePacked(tokens));
        return _sign(key, keccak256(abi.encode(pass.PASS_GRANT_TYPEHASH(), holder, tokensHash, blk, consent, deadline)));
    }

    function _followGrant(uint256 key, address follower, address token, bool on, bytes32 consent, uint64 deadline)
        internal
        view
        returns (bytes memory)
    {
        return _sign(key, keccak256(abi.encode(pass.FOLLOW_GRANT_TYPEHASH(), follower, token, on, consent, deadline)));
    }

    /// @dev Attester-signed pass grant, submitted by whoever the test pranks (or this contract).
    function _mintFor(address holder, address[] memory tokens, uint256 blk) internal returns (uint256) {
        uint64 d = _deadline();
        bytes memory sig = _passGrant(attesterKey, holder, tokens, blk, CONSENT, d);
        return pass.mintFor(holder, tokens, blk, CONSENT, d, sig);
    }

    function _joinFor(address holder, address[] memory tokens, uint256 blk) internal {
        uint64 d = _deadline();
        bytes memory sig = _passGrant(attesterKey, holder, tokens, blk, CONSENT, d);
        pass.joinFor(holder, tokens, blk, CONSENT, d, sig);
    }

    function _followFor(address follower, address token, bool on) internal {
        uint64 d = _deadline();
        bytes memory sig = _followGrant(attesterKey, follower, token, on, CONSENT, d);
        pass.followFor(follower, token, on, CONSENT, d, sig);
    }
}
