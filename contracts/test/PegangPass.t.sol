// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {PegangBase} from "./Base.t.sol";
import {PegangPass} from "../src/PegangPass.sol";
import {MockB20, RevertingB20, ShortDataB20} from "./mocks/MockB20.sol";

contract PegangPassTest is PegangBase {
    event ClubJoined(address indexed holder, address indexed token);
    event ClubLeft(address indexed holder, address indexed token);
    event Locked(uint256 tokenId);

    function test_metadata() public view {
        assertEq(pass.name(), "Pegang Holder Pass");
        assertEq(pass.symbol(), "PEGANG");
        assertEq(address(pass.agent()), address(agent));
        assertEq(pass.contractURI(), "https://example.invalid/api/pass/contract.json");
    }

    function test_mint_effects() public {
        vm.warp(1_800_000_000);
        vm.expectEmit(address(pass));
        emit ClubJoined(alice, address(nvda));
        vm.expectEmit(address(pass));
        emit ClubJoined(alice, address(aapl));
        vm.expectEmit(address(pass));
        emit Locked(1);
        vm.prank(alice);
        uint256 id = pass.mint(_two(address(nvda), address(aapl)));
        assertEq(id, 1);
        assertEq(pass.minted(), 1);
        assertEq(pass.totalPasses(), 1);
        assertEq(pass.passOf(alice), 1);
        assertEq(pass.ownerOf(1), alice);
        assertEq(pass.since(1), 1_800_000_000);
        assertTrue(pass.inClub(alice, address(nvda)) && pass.inClub(alice, address(aapl)));
        assertEq(pass.clubSize(address(nvda)), 1);
        assertEq(pass.clubsOf(alice).length, 2);
        assertTrue(pass.locked(1));
        assertEq(pass.tokenURI(1), "https://example.invalid/api/pass/1");
    }

    function test_mint_secondPassReverts() public {
        vm.startPrank(alice);
        pass.mint(_one(address(nvda)));
        vm.expectRevert(PegangPass.AlreadyHasPass.selector);
        pass.mint(_one(address(aapl)));
        vm.stopPrank();
    }

    function test_mint_noBalanceReverts() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.NoBalance.selector, address(nvda)));
        pass.mint(_one(address(nvda)));
    }

    function test_mint_unlistedReverts() public {
        MockB20 other = new MockB20("X");
        other.setBalance(alice, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.TokenNotListed.selector, address(other)));
        pass.mint(_one(address(other)));
    }

    function test_mint_revertingTokenReverts() public {
        address bad = address(new RevertingB20());
        vm.prank(owner);
        agent.list(bad, "BAD");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.NoBalance.selector, bad));
        pass.mint(_one(bad));
    }

    function test_mint_shortDataTokenReverts() public {
        address bad = address(new ShortDataB20());
        vm.prank(owner);
        agent.list(bad, "SHORT");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.NoBalance.selector, bad));
        pass.mint(_one(bad));
    }

    function test_mint_oneByteCodeToken() public {
        // B20 precompile shape: code is 0xef and balanceOf answers through the precompile.
        address b20 = address(0x20b20);
        vm.etch(b20, hex"ef");
        vm.mockCall(b20, abi.encodeWithSelector(0x70a08231, alice), abi.encode(uint256(3e8)));
        vm.mockCall(b20, abi.encodeWithSelector(0x70a08231, bob), abi.encode(uint256(0)));
        vm.prank(owner);
        agent.list(b20, "TSLAc");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.NoBalance.selector, b20));
        pass.mint(_one(b20));
        vm.prank(alice);
        pass.mint(_one(b20));
        assertTrue(pass.inClub(alice, b20));
    }

    function test_mint_duplicateReverts() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.DuplicateToken.selector, address(nvda)));
        pass.mint(_two(address(nvda), address(nvda)));
    }

    function testFuzz_mint_length(uint8 n) public {
        uint256 len = bound(n, 0, 40);
        address[] memory t = new address[](len);
        for (uint256 i; i < len; ++i) {
            MockB20 m = new MockB20("X");
            m.setBalance(alice, 1);
            vm.prank(owner);
            agent.list(address(m), "X");
            t[i] = address(m);
        }
        vm.prank(alice);
        if (len == 0 || len > 32) {
            vm.expectRevert(abi.encodeWithSelector(PegangPass.TokenCount.selector, len));
            pass.mint(t);
        } else {
            pass.mint(t);
            assertEq(pass.clubsOf(alice).length, len);
        }
    }

    function testFuzz_mint_duplicateAnywhere(uint8 a, uint8 b) public {
        uint256 len = 6;
        address[] memory t = new address[](len);
        for (uint256 i; i < len; ++i) {
            MockB20 m = new MockB20("X");
            m.setBalance(alice, 1);
            vm.prank(owner);
            agent.list(address(m), "X");
            t[i] = address(m);
        }
        uint256 i0 = bound(a, 0, len - 1);
        uint256 i1 = bound(b, 0, len - 1);
        vm.assume(i0 != i1);
        t[i1] = t[i0];
        uint256 second = i0 > i1 ? i0 : i1;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.DuplicateToken.selector, t[second]));
        pass.mint(t);
    }

    function test_join() public {
        vm.startPrank(alice);
        pass.mint(_one(address(nvda)));
        pass.join(_two(address(aapl), address(tsla)));
        vm.stopPrank();
        assertEq(pass.clubsOf(alice).length, 3);
        assertEq(pass.clubSize(address(tsla)), 1);
    }

    function test_join_rules() public {
        vm.prank(alice);
        vm.expectRevert(PegangPass.NoPass.selector);
        pass.join(_one(address(nvda)));

        vm.startPrank(alice);
        pass.mint(_one(address(nvda)));
        vm.expectRevert(abi.encodeWithSelector(PegangPass.AlreadyInClub.selector, address(nvda)));
        pass.join(_one(address(nvda)));
        vm.expectRevert(abi.encodeWithSelector(PegangPass.TokenCount.selector, 0));
        pass.join(new address[](0));
        vm.stopPrank();

        aapl.setBalance(alice, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PegangPass.NoBalance.selector, address(aapl)));
        pass.join(_one(address(aapl)));
    }

    function test_join_maxClubs() public {
        uint256 max = pass.MAX_CLUBS();
        address[] memory batch = new address[](24);
        vm.startPrank(alice);
        for (uint256 round; round < max / 24 + 1; ++round) {
            for (uint256 i; i < 24; ++i) {
                MockB20 m = new MockB20("X");
                m.setBalance(alice, 1);
                vm.stopPrank();
                vm.prank(owner);
                agent.list(address(m), "X");
                vm.startPrank(alice);
                batch[i] = address(m);
            }
            if (round == 0) {
                pass.mint(batch);
            } else if (round < max / 24) {
                pass.join(batch);
            } else {
                vm.expectRevert(PegangPass.TooManyClubs.selector);
                pass.join(batch);
            }
        }
        vm.stopPrank();
        assertEq(pass.clubsOf(alice).length, max);
    }

    function test_leave() public {
        vm.startPrank(alice);
        pass.mint(_two(address(nvda), address(aapl)));
        vm.expectEmit(address(pass));
        emit ClubLeft(alice, address(nvda));
        pass.leave(address(nvda));
        vm.expectRevert(abi.encodeWithSelector(PegangPass.NotInClub.selector, address(nvda)));
        pass.leave(address(nvda));
        vm.stopPrank();
        assertFalse(pass.inClub(alice, address(nvda)));
        assertEq(pass.clubSize(address(nvda)), 0);
        address[] memory c = pass.clubsOf(alice);
        assertEq(c.length, 1);
        assertEq(c[0], address(aapl));
    }

    function test_burn_and_remint() public {
        vm.startPrank(alice);
        pass.mint(_two(address(nvda), address(aapl)));
        pass.burn();
        assertEq(pass.passOf(alice), 0);
        assertEq(pass.totalPasses(), 0);
        assertEq(pass.clubSize(address(nvda)), 0);
        assertEq(pass.clubsOf(alice).length, 0);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 1));
        pass.ownerOf(1);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 1));
        pass.locked(1);
        vm.expectRevert(PegangPass.NoPass.selector);
        pass.burn();
        assertEq(pass.mint(_one(address(tsla))), 2);
        vm.stopPrank();
        assertEq(pass.totalPasses(), 1);
        assertEq(pass.minted(), 2);
    }

    function test_unlistedTokenKeepsMembership() public {
        vm.prank(alice);
        pass.mint(_one(address(nvda)));
        vm.prank(owner);
        agent.unlist(address(nvda));
        assertTrue(pass.inClub(alice, address(nvda)));
        vm.prank(alice);
        pass.leave(address(nvda));
    }

    function test_soulbound() public {
        vm.prank(alice);
        pass.mint(_one(address(nvda)));
        vm.startPrank(alice);
        vm.expectRevert(PegangPass.Soulbound.selector);
        pass.transferFrom(alice, bob, 1);
        vm.expectRevert(PegangPass.Soulbound.selector);
        pass.safeTransferFrom(alice, bob, 1);
        vm.expectRevert(PegangPass.Soulbound.selector);
        pass.safeTransferFrom(alice, bob, 1, "");
        vm.expectRevert(PegangPass.Soulbound.selector);
        pass.approve(bob, 1);
        vm.expectRevert(PegangPass.Soulbound.selector);
        pass.setApprovalForAll(bob, true);
        vm.stopPrank();
        assertEq(pass.ownerOf(1), alice);
    }

    function test_supportsInterface() public view {
        assertTrue(pass.supportsInterface(0xb45a3c0e)); // ERC-5192
        assertTrue(pass.supportsInterface(0x80ac58cd)); // ERC-721
        assertTrue(pass.supportsInterface(0x5b5e139f)); // ERC-721 metadata
        assertTrue(pass.supportsInterface(0x01ffc9a7)); // ERC-165
        assertFalse(pass.supportsInterface(0xffffffff));
    }

    function test_setBaseURI() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        pass.setBaseURI("x");
        vm.prank(owner);
        pass.setBaseURI("https://example.invalid/p/");
        vm.prank(alice);
        pass.mint(_one(address(nvda)));
        assertEq(pass.tokenURI(1), "https://example.invalid/p/1");
    }

    function test_rejectsEther() public {
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        (bool ok,) = address(pass).call{value: 1}("");
        assertFalse(ok);
        assertEq(address(pass).balance, 0);
    }
}
