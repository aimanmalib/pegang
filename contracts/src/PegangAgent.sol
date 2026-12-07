// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @title PegangAgent
/// @notice Registry of monitored tokenized stocks and an onchain notice log written by the Pegang agent.
/// @dev Accepts no ether, has no proxy and holds no assets. Deployed as is on Base mainnet, or as
/// `PegangAgentMirror` on Base Sepolia, where the mainnet token addresses carry no code. See ADR 0029.
contract PegangAgent is Ownable2Step {
    /// @notice Maximum tokens per `listMany` call.
    uint256 public constant MAX_LIST_BATCH = 40;

    uint8 public constant KIND_TOKEN_LISTED = 1;
    uint8 public constant KIND_MULTIPLIER_SCHEDULED = 2;
    uint8 public constant KIND_MULTIPLIER_EFFECTIVE = 3;
    uint8 public constant KIND_MULTIPLIER_CANCELLED = 4;
    uint8 public constant KIND_PAUSE_CHANGED = 5;
    uint8 public constant KIND_WEEKLY_REPORT = 6;

    /// @notice Whether `list` requires the token address to hold code on this chain. False only in mirror mode.
    bool public immutable requireCode;

    /// @notice Hot key of the agent; may list tokens and post notices.
    address public attester;
    /// @notice Whether a token is monitored.
    mapping(address token => bool) public listed;
    /// @notice Number of notices posted; also the id of the latest notice.
    uint256 public noticeCount;

    event Listed(address indexed token, string symbol);
    event Unlisted(address indexed token);
    event Notice(uint256 indexed id, address indexed token, uint8 indexed kind, bytes32 dataHash, string uri);
    event AttesterChanged(address indexed previousAttester, address indexed newAttester);

    error RenounceDisabled();
    error NotAttester();
    error NotAttesterOrOwner();
    error NoCode(address token);
    error AlreadyListed(address token);
    error NotListed(address token);
    error BatchSize(uint256 length);
    error LengthMismatch();
    error BadKind(uint8 kind);
    error ReportTokenMustBeZero();

    constructor(address initialOwner) Ownable(initialOwner) {
        requireCode = !_mirrorMode();
    }

    modifier onlyAttesterOrOwner() {
        if (msg.sender != attester && msg.sender != owner()) revert NotAttesterOrOwner();
        _;
    }

    /// @notice Start monitoring one token.
    function list(address token, string calldata symbol) external onlyAttesterOrOwner {
        _list(token, symbol);
    }

    /// @notice Start monitoring up to `MAX_LIST_BATCH` tokens.
    function listMany(address[] calldata tokens, string[] calldata symbols) external onlyAttesterOrOwner {
        uint256 n = tokens.length;
        if (n == 0 || n > MAX_LIST_BATCH) revert BatchSize(n);
        if (symbols.length != n) revert LengthMismatch();
        for (uint256 i; i < n; ++i) {
            _list(tokens[i], symbols[i]);
        }
    }

    /// @notice Stop monitoring a token. Existing club memberships in the pass contract are kept.
    function unlist(address token) external onlyOwner {
        if (!listed[token]) revert NotListed(token);
        listed[token] = false;
        emit Unlisted(token);
    }

    /// @notice Record a notice. `dataHash` is keccak256 of the canonical JSON document served at `uri`.
    function post(address token, uint8 kind, bytes32 dataHash, string calldata uri) external returns (uint256 id) {
        if (msg.sender != attester) revert NotAttester();
        if (kind < KIND_TOKEN_LISTED || kind > KIND_WEEKLY_REPORT) revert BadKind(kind);
        if (kind == KIND_WEEKLY_REPORT) {
            if (token != address(0)) revert ReportTokenMustBeZero();
        } else if (!listed[token]) {
            revert NotListed(token);
        }
        id = ++noticeCount;
        emit Notice(id, token, kind, dataHash, uri);
    }

    /// @notice Replace the agent hot key. Setting zero disables listing by the agent and all posting.
    function setAttester(address newAttester) external onlyOwner {
        emit AttesterChanged(attester, newAttester);
        attester = newAttester;
    }

    /// @notice Disabled. Without an owner the attester could never be replaced after a key leak.
    function renounceOwnership() public pure override {
        revert RenounceDisabled();
    }

    /// @dev Fixed at construction. Overridden only by `PegangAgentMirror`.
    function _mirrorMode() internal pure virtual returns (bool) {
        return false;
    }

    function _list(address token, string calldata symbol) private {
        if (requireCode && token.code.length == 0) revert NoCode(token);
        if (listed[token]) revert AlreadyListed(token);
        listed[token] = true;
        emit Listed(token, symbol);
    }
}

/// @title PegangAgentMirror
/// @notice Base Sepolia registry that mirrors Base mainnet token addresses, which hold no code on the testnet.
contract PegangAgentMirror is PegangAgent {
    constructor(address initialOwner) PegangAgent(initialOwner) {}

    function _mirrorMode() internal pure override returns (bool) {
        return true;
    }
}
