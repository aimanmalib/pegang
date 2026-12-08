// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/Script.sol";
import {PegangAgent} from "../src/PegangAgent.sol";
import {PegangPass} from "../src/PegangPass.sol";
import {MockB20} from "../test/mocks/MockB20.sol";
import {DeployBase} from "./Deploy.s.sol";

/// @notice Local anvil setup for browser tests: three mock B20 tokens, a holder with balances, a wallet without,
/// then the same deploy sequence as mainnet. Uses anvil's unlocked accounts; no keys are read.
/// Env: PEGANG_DEPLOYER, PEGANG_ATTESTER, PEGANG_HOLDER, PEGANG_LOCAL_OUT (JSON output path under ./cache), PEGANG_MIRROR
/// ("1" deploys the mirror contracts, as on Base Sepolia, for the relay tests).
contract DeployLocal is DeployBase {
    function run() external {
        address deployer = vm.envAddress("PEGANG_DEPLOYER");
        address attester = vm.envAddress("PEGANG_ATTESTER");
        address holder = vm.envAddress("PEGANG_HOLDER");
        vm.startBroadcast(deployer);
        address[] memory tokens = new address[](3);
        string[] memory symbols = new string[](3);
        (symbols[0], symbols[1], symbols[2]) = ("NVDAc", "AAPLc", "TSLAc");
        for (uint256 i; i < 3; ++i) {
            MockB20 m = new MockB20(symbols[i]);
            m.setBalance(holder, (i + 1) * 1e8);
            tokens[i] = address(m);
        }
        (PegangAgent agent, PegangPass pass) = _deployAll(
            deployer,
            attester,
            vm.envOr("PEGANG_BASE_URI", string("http://localhost/api/pass/")),
            tokens,
            symbols,
            mirrorFromEnv()
        );
        vm.stopBroadcast();

        string memory o = "local";
        vm.serializeAddress(o, "agent", address(agent));
        vm.serializeAddress(o, "pass", address(pass));
        vm.serializeAddress(o, "holder", holder);
        vm.serializeAddress(o, "attester", attester);
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeBool(o, "mirror", mirrorFromEnv());
        string memory json = vm.serializeAddress(o, "tokens", tokens);
        vm.writeJson(json, vm.envString("PEGANG_LOCAL_OUT"));
        console2.log("PegangAgent", address(agent));
        console2.log("PegangPass", address(pass));
    }
}
