// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {PegangAgent} from "../src/PegangAgent.sol";
import {PegangPass} from "../src/PegangPass.sol";

/// @notice Shared deploy sequence: PegangAgent, then PegangPass, then setAttester, then list in batches.
abstract contract DeployBase is Script {
    function loadTokens(string memory path) public view returns (address[] memory tokens, string[] memory symbols) {
        string memory json = vm.readFile(path);
        tokens = vm.parseJsonAddressArray(json, ".tokens");
        symbols = vm.parseJsonStringArray(json, ".symbols");
        require(tokens.length == symbols.length, "tokens/symbols length mismatch");
    }

    /// @dev Must run as `owner` (broadcast or prank) so the owner-only steps succeed.
    function _deployAll(
        address owner,
        address attester,
        string memory baseURI,
        address[] memory tokens,
        string[] memory symbols
    ) internal returns (PegangAgent agent, PegangPass pass) {
        agent = new PegangAgent(owner);
        pass = new PegangPass(agent, owner, baseURI);
        agent.setAttester(attester);
        uint256 batch = agent.MAX_LIST_BATCH();
        for (uint256 start; start < tokens.length; start += batch) {
            uint256 n = tokens.length - start < batch ? tokens.length - start : batch;
            address[] memory t = new address[](n);
            string[] memory s = new string[](n);
            for (uint256 i; i < n; ++i) {
                t[i] = tokens[start + i];
                s[i] = symbols[start + i];
            }
            agent.listMany(t, s);
        }
    }
}

/// @notice Deploys PegangAgent, then PegangPass, sets the attester and lists every token in batches.
/// Env: PEGANG_DEPLOYER (public address of the broadcasting key), PEGANG_ATTESTER, PEGANG_BASE_URI,
/// PEGANG_TOKENS_JSON (path to {"tokens":[address...],"symbols":[string...]}).
/// The key itself is given to forge on the command line (`--account`, `--private-key` or `--unlocked`), never in env files.
contract Deploy is DeployBase {
    function run() external returns (PegangAgent agent, PegangPass pass) {
        address deployer = vm.envAddress("PEGANG_DEPLOYER");
        address attester = vm.envAddress("PEGANG_ATTESTER");
        string memory baseURI = vm.envString("PEGANG_BASE_URI");
        (address[] memory tokens, string[] memory symbols) = loadTokens(vm.envString("PEGANG_TOKENS_JSON"));
        vm.startBroadcast(deployer);
        (agent, pass) = _deployAll(deployer, attester, baseURI, tokens, symbols);
        vm.stopBroadcast();
        console2.log("PegangAgent", address(agent));
        console2.log("PegangPass", address(pass));
        console2.log("listed", tokens.length);
    }
}
