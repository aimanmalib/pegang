// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IERC5192} from "./IERC5192.sol";
import {PegangAgent} from "./PegangAgent.sol";

/// @title PegangPass
/// @notice Free, non-transferable holder pass. The contract checks the caller's token balance itself.
/// @dev Accepts no ether, has no proxy and never takes custody of tokens.
contract PegangPass is ERC721, Ownable2Step, EIP712, IERC5192 {
    /// @notice Maximum tokens per `mint` or `join` call.
    uint256 public constant MAX_TOKENS_PER_CALL = 32;
    /// @notice Maximum clubs one holder can be in.
    uint256 public constant MAX_CLUBS = 72;

    bytes32 public constant RECEIPT_TYPEHASH =
        keccak256("Receipt(address holder,address token,uint256 updateBlock,uint256 shareDeltaE18,uint64 deadline)");

    /// @notice The agent registry. Fixed at deploy.
    PegangAgent public immutable agent;

    /// @notice Number of passes ever minted; also the latest token id.
    uint256 public minted;
    uint256 private _burned;
    string private _base;

    mapping(address holder => uint256) public passOf;
    mapping(uint256 tokenId => uint256) public since;
    mapping(address holder => mapping(address token => bool)) public inClub;
    mapping(address token => uint256) public clubSize;
    mapping(address holder => uint256) public receiptCount;
    mapping(address holder => mapping(address token => mapping(uint256 updateBlock => bool))) public collected;

    mapping(address holder => address[]) private _clubs;
    mapping(address holder => mapping(address token => uint256)) private _clubIndex; // index + 1

    event ClubJoined(address indexed holder, address indexed token);
    event ClubLeft(address indexed holder, address indexed token);
    event DividendCollected(address indexed holder, address indexed token, uint256 updateBlock, uint256 shareDeltaE18);
    event BaseURIChanged(string baseURI);

    error RenounceDisabled();
    error AlreadyHasPass();
    error NoPass();
    error TokenCount(uint256 length);
    error TooManyClubs();
    error DuplicateToken(address token);
    error AlreadyInClub(address token);
    error NotInClub(address token);
    error TokenNotListed(address token);
    error NoBalance(address token);
    error Soulbound();
    error Expired();
    error AlreadyCollected();
    error BadSignature();

    constructor(PegangAgent agent_, address initialOwner, string memory baseURI_)
        ERC721("Pegang Holder Pass", "PEGANG")
        Ownable(initialOwner)
        EIP712("Pegang", "1")
    {
        agent = agent_;
        _base = baseURI_;
    }

    // ---- pass lifecycle ----

    /// @notice Take a pass and join the clubs of `tokens`. Caller must hold a nonzero balance of each.
    function mint(address[] calldata tokens) external returns (uint256 tokenId) {
        if (passOf[msg.sender] != 0) revert AlreadyHasPass();
        _checkCount(tokens.length);
        tokenId = ++minted;
        passOf[msg.sender] = tokenId;
        since[tokenId] = block.timestamp;
        for (uint256 i; i < tokens.length; ++i) {
            if (inClub[msg.sender][tokens[i]]) revert DuplicateToken(tokens[i]);
            _join(tokens[i]);
        }
        _mint(msg.sender, tokenId);
        emit Locked(tokenId);
    }

    /// @notice Join more clubs. Caller must hold a pass and a nonzero balance of each token.
    function join(address[] calldata tokens) external {
        if (passOf[msg.sender] == 0) revert NoPass();
        _checkCount(tokens.length);
        for (uint256 i; i < tokens.length; ++i) {
            if (inClub[msg.sender][tokens[i]]) revert AlreadyInClub(tokens[i]);
            _join(tokens[i]);
        }
    }

    /// @notice Leave one club.
    function leave(address token) external {
        if (!inClub[msg.sender][token]) revert NotInClub(token);
        _leave(msg.sender, token);
    }

    /// @notice Destroy the caller's pass and leave every club.
    function burn() external {
        uint256 tokenId = passOf[msg.sender];
        if (tokenId == 0) revert NoPass();
        address[] storage clubs = _clubs[msg.sender];
        while (clubs.length > 0) {
            _leave(msg.sender, clubs[clubs.length - 1]);
        }
        delete passOf[msg.sender];
        delete since[tokenId];
        ++_burned;
        _burn(tokenId);
    }

    /// @notice Record a dividend receipt signed by the agent attester. Moves no value.
    function collect(address token, uint256 updateBlock, uint256 shareDeltaE18, uint64 deadline, bytes calldata sig)
        external
    {
        if (passOf[msg.sender] == 0) revert NoPass();
        if (deadline < block.timestamp) revert Expired();
        if (collected[msg.sender][token][updateBlock]) revert AlreadyCollected();
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(RECEIPT_TYPEHASH, msg.sender, token, updateBlock, shareDeltaE18, deadline))
        );
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecoverCalldata(digest, sig);
        if (err != ECDSA.RecoverError.NoError || signer != agent.attester()) revert BadSignature();
        collected[msg.sender][token][updateBlock] = true;
        ++receiptCount[msg.sender];
        emit DividendCollected(msg.sender, token, updateBlock, shareDeltaE18);
    }

    // ---- admin ----

    function setBaseURI(string calldata baseURI_) external onlyOwner {
        _base = baseURI_;
        emit BaseURIChanged(baseURI_);
    }

    /// @notice Disabled. Without an owner the attester could never be replaced after a key leak.
    function renounceOwnership() public pure override {
        revert RenounceDisabled();
    }

    // ---- views ----

    function clubsOf(address holder) external view returns (address[] memory) {
        return _clubs[holder];
    }

    /// @notice Passes currently alive.
    function totalPasses() external view returns (uint256) {
        return minted - _burned;
    }

    function locked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return true;
    }

    function contractURI() external view returns (string memory) {
        return string.concat(_base, "contract.json");
    }

    /// @notice EIP-712 domain separator used for receipts.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return interfaceId == type(IERC5192).interfaceId || super.supportsInterface(interfaceId);
    }

    // ---- soulbound ----

    function approve(address, uint256) public pure override {
        revert Soulbound();
    }

    function setApprovalForAll(address, bool) public pure override {
        revert Soulbound();
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) revert Soulbound();
        return super._update(to, tokenId, auth);
    }

    function _baseURI() internal view override returns (string memory) {
        return _base;
    }

    // ---- internal ----

    function _checkCount(uint256 n) private pure {
        if (n == 0 || n > MAX_TOKENS_PER_CALL) revert TokenCount(n);
    }

    function _join(address token) private {
        if (!agent.listed(token)) revert TokenNotListed(token);
        if (!_hasBalance(token, msg.sender)) revert NoBalance(token);
        address[] storage clubs = _clubs[msg.sender];
        if (clubs.length >= MAX_CLUBS) revert TooManyClubs();
        clubs.push(token);
        _clubIndex[msg.sender][token] = clubs.length;
        inClub[msg.sender][token] = true;
        ++clubSize[token];
        emit ClubJoined(msg.sender, token);
    }

    function _leave(address holder, address token) private {
        address[] storage clubs = _clubs[holder];
        uint256 idx = _clubIndex[holder][token] - 1;
        address last = clubs[clubs.length - 1];
        clubs[idx] = last;
        _clubIndex[holder][last] = idx + 1;
        clubs.pop();
        delete _clubIndex[holder][token];
        inClub[holder][token] = false;
        --clubSize[token];
        emit ClubLeft(holder, token);
    }

    /// @dev Low-level static call so a reverting token or one returning short data fails cleanly with NoBalance.
    function _hasBalance(address token, address holder) private view returns (bool) {
        (bool ok, bytes memory ret) = token.staticcall(abi.encodeWithSelector(0x70a08231, holder));
        if (!ok || ret.length < 32) return false;
        return abi.decode(ret, (uint256)) > 0;
    }
}
