// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Test stand-in for a passkey smart account (Base Account style): ERC-1271 over a replay-safe hash that binds
/// the signature to this wallet and this chain. One ECDSA owner keeps the mock small; used by the API's anvil tests only.
contract MockSmartWallet {
    bytes4 internal constant MAGIC = 0x1626ba7e;
    address public immutable owner;

    constructor(address owner_) {
        owner = owner_;
    }

    function replaySafeHash(bytes32 hash) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), block.chainid, hash));
    }

    function isValidSignature(bytes32 hash, bytes calldata sig) external view returns (bytes4) {
        if (sig.length != 65) return 0xffffffff;
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        address got = ecrecover(replaySafeHash(hash), v, r, s);
        return got != address(0) && got == owner ? MAGIC : bytes4(0xffffffff);
    }
}

/// @notice CREATE2 factory for MockSmartWallet, so an account can sign before it exists (ERC-6492).
contract MockSmartWalletFactory {
    function deploy(address owner, bytes32 salt) external returns (address) {
        return address(new MockSmartWallet{salt: salt}(owner));
    }

    function predict(address owner, bytes32 salt) external view returns (address) {
        bytes32 code = keccak256(abi.encodePacked(type(MockSmartWallet).creationCode, abi.encode(owner)));
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), salt, code)))));
    }
}
