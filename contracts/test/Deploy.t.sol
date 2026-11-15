// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {PegangAgent} from "../src/PegangAgent.sol";
import {PegangPass} from "../src/PegangPass.sol";
import {Deploy, DeployBase} from "../script/Deploy.s.sol";

contract DeployHarness is DeployBase {
    function deployAs(address owner, address attester, address[] memory t, string[] memory s)
        external
        returns (PegangAgent, PegangPass)
    {
        vm.startPrank(owner);
        (PegangAgent a, PegangPass p) = _deployAll(owner, attester, "https://example.invalid/api/pass/", t, s);
        vm.stopPrank();
        return (a, p);
    }
}

contract DeployTest is Test {
    address deployer = makeAddr("deployer");
    address attester = makeAddr("attester");

    function _etched(uint256 n) internal returns (address[] memory t, string[] memory s) {
        t = new address[](n);
        s = new string[](n);
        for (uint256 i; i < n; ++i) {
            t[i] = address(uint160(0xb3000 + i));
            vm.etch(t[i], hex"ef");
            s[i] = "X";
        }
    }

    function test_deployAll_batchesBeyondLimit() public {
        DeployHarness h = new DeployHarness();
        (address[] memory t, string[] memory s) = _etched(85); // 40 + 40 + 5
        (PegangAgent agent, PegangPass pass) = h.deployAs(deployer, attester, t, s);
        assertEq(agent.owner(), deployer);
        assertEq(pass.owner(), deployer);
        assertEq(agent.attester(), attester);
        assertEq(address(pass.agent()), address(agent));
        for (uint256 i; i < t.length; ++i) {
            assertTrue(agent.listed(t[i]));
        }
    }

    function test_run_readsEnvAndTokenFile() public {
        for (uint160 i = 1; i <= 3; ++i) {
            vm.etch(address(0xb2000 + i), hex"ef");
        }
        vm.setEnv("PEGANG_DEPLOYER", vm.toString(deployer));
        vm.setEnv("PEGANG_ATTESTER", vm.toString(attester));
        vm.setEnv("PEGANG_BASE_URI", "https://example.invalid/api/pass/");
        vm.setEnv("PEGANG_TOKENS_JSON", "test/fixtures/tokens.json");
        (PegangAgent agent, PegangPass pass) = new Deploy().run();
        assertEq(agent.owner(), deployer);
        assertEq(agent.attester(), attester);
        assertEq(pass.contractURI(), "https://example.invalid/api/pass/contract.json");
        assertTrue(agent.listed(address(0xb2001)) && agent.listed(address(0xb2003)));
    }
}
