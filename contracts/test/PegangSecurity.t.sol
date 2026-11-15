// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {PegangBase} from "./Base.t.sol";
import {PegangAgent} from "../src/PegangAgent.sol";
import {PegangPass} from "../src/PegangPass.sol";
import {ReentrantB20} from "./mocks/MockB20.sol";

/// @notice Self-review checks (docs/SECURITY.md): owner powers, hostile tokens, holder passes out of owner reach.
contract PegangSecurityTest is PegangBase {
    // ---- owner powers ----

    function test_renounceOwnership_disabled() public {
        vm.startPrank(owner);
        vm.expectRevert(PegangAgent.RenounceDisabled.selector);
        agent.renounceOwnership();
        vm.expectRevert(PegangPass.RenounceDisabled.selector);
        pass.renounceOwnership();
        vm.stopPrank();
        assertEq(agent.owner(), owner);
        assertEq(pass.owner(), owner);
    }

    function test_ownershipTransfer_isTwoStep_agent() public {
        address next = makeAddr("nextOwner");
        vm.prank(owner);
        agent.transferOwnership(next);
        assertEq(agent.owner(), owner, "owner changes only on accept");
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, makeAddr("stranger")));
        agent.acceptOwnership();
        vm.prank(next);
        agent.acceptOwnership();
        assertEq(agent.owner(), next);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, owner));
        agent.setAttester(owner);
        vm.prank(next);
        agent.setAttester(next);
        assertEq(agent.attester(), next);
    }

    function test_ownershipTransfer_isTwoStep_pass() public {
        address next = makeAddr("nextOwner");
        vm.prank(owner);
        pass.transferOwnership(next);
        assertEq(pass.owner(), owner, "owner changes only on accept");
        vm.prank(next);
        pass.acceptOwnership();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, owner));
        pass.setBaseURI("https://example.invalid/other/");
    }

    function test_ownerCannotMoveOrBurnHolderPass() public {
        vm.prank(alice);
        uint256 id = pass.mint(_one(address(nvda)));
        vm.startPrank(owner);
        vm.expectRevert(PegangPass.Soulbound.selector);
        pass.transferFrom(alice, owner, id);
        vm.expectRevert(PegangPass.Soulbound.selector);
        pass.safeTransferFrom(alice, owner, id);
        vm.expectRevert(PegangPass.NoPass.selector);
        pass.burn();
        vm.expectRevert(abi.encodeWithSelector(PegangPass.NotInClub.selector, address(nvda)));
        pass.leave(address(nvda));
        vm.stopPrank();
        assertEq(pass.ownerOf(id), alice);
        assertTrue(pass.inClub(alice, address(nvda)));
    }

    function test_unlistDoesNotTouchHolders() public {
        vm.prank(alice);
        pass.mint(_one(address(nvda)));
        vm.prank(owner);
        agent.unlist(address(nvda));
        assertTrue(pass.inClub(alice, address(nvda)));
        assertEq(pass.clubSize(address(nvda)), 1);
        assertEq(pass.passOf(alice), 1);
    }

    // ---- hostile listed token ----

    function _listReentrant(bytes memory payload) internal returns (ReentrantB20 t) {
        t = new ReentrantB20();
        t.arm(address(pass), payload);
        vm.prank(attester);
        agent.list(address(t), "EVILc");
    }

    function test_reentrantToken_cannotChangeStateDuringBalanceCheck() public {
        // The callback tries to make the token contract itself take a pass mid-check.
        ReentrantB20 t = _listReentrant(abi.encodeCall(PegangPass.mint, (_one(address(nvda)))));
        nvda.setBalance(address(t), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.NoBalance.selector, address(t)));
        pass.mint(_one(address(t)));
        assertEq(pass.passOf(address(t)), 0);
        assertEq(pass.minted(), 0);
        assertEq(t.calls(), 0, "staticcall rolled back the token's own write");
    }

    function test_reentrantToken_control_plainCallWouldSucceed() public {
        // Control for the test above: outside a staticcall the same callback does run and mints.
        ReentrantB20 t = _listReentrant(abi.encodeCall(PegangPass.mint, (_one(address(nvda)))));
        nvda.setBalance(address(t), 1);
        assertEq(t.balanceOf(alice), 1);
        assertEq(pass.passOf(address(t)), 1);
        assertEq(t.calls(), 1);
    }
}
