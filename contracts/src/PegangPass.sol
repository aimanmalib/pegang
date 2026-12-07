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
/// @dev Accepts no ether, has no proxy and never takes custody of tokens. Deployed as is on Base mainnet, or as
/// `PegangPassMirror` on Base Sepolia. In mirror mode the tokens live on another chain, so the holder's
/// balance is checked off chain on Base mainnet and the agent attester signs an EIP-712 grant that anyone can submit,
/// recording the mainnet block and the hash of the holder's signed consent document. See ADR 0029 and ADR 0030.
contract PegangPass is ERC721, Ownable2Step, EIP712, IERC5192 {
    /// @notice Maximum tokens per `mint` or `join` call.
    uint256 public constant MAX_TOKENS_PER_CALL = 32;
    /// @notice Maximum clubs one holder can be in.
    uint256 public constant MAX_CLUBS = 72;

    bytes32 public constant RECEIPT_TYPEHASH =
        keccak256("Receipt(address holder,address token,uint256 updateBlock,uint256 shareDeltaE18,uint64 deadline)");
    /// @notice Mirror mode grant for `mintFor` and `joinFor`. `tokensHash` is keccak256 of the token addresses, each
    /// left-padded to 32 bytes and concatenated in call order (the EIP-712 encoding of `address[]`).
    bytes32 public constant PASS_GRANT_TYPEHASH = keccak256(
        "PassGrant(address holder,bytes32 tokensHash,uint256 mainnetBlock,bytes32 consentHash,uint64 deadline)"
    );
    /// @notice Mirror mode grant for `followFor`.
    bytes32 public constant FOLLOW_GRANT_TYPEHASH =
        keccak256("FollowGrant(address follower,address token,bool on,bytes32 consentHash,uint64 deadline)");

    /// @notice The agent registry. Fixed at deploy.
    PegangAgent public immutable agent;
    /// @notice Mirror mode (Base Sepolia): passes, clubs and follows need an attester grant; receipts are attester only.
    bool public immutable mirror;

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

    /// @notice Grant digests already used (mirror mode).
    mapping(bytes32 digest => bool) public usedGrant;
    /// @notice On-chain notice subscriptions (mirror mode). Open to anyone; no balance is checked.
    mapping(address follower => mapping(address token => bool)) public isFollowing;
    mapping(address token => uint256) public followerCount;

    event ClubJoined(address indexed holder, address indexed token);
    event ClubLeft(address indexed holder, address indexed token);
    event DividendCollected(address indexed holder, address indexed token, uint256 updateBlock, uint256 shareDeltaE18);
    event BaseURIChanged(string baseURI);
    event PassIssued(address indexed holder, uint256 indexed tokenId, uint256 mainnetBlock, bytes32 consentHash);
    event ClubsJoinedFor(address indexed holder, uint256 mainnetBlock, bytes32 consentHash);
    event Followed(address indexed follower, address indexed token, bytes32 consentHash);
    event Unfollowed(address indexed follower, address indexed token);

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
    error MirrorMode();
    error NotMirror();
    error NotAttester();
    error ZeroHolder();
    error BadGrant();
    error GrantExpired();
    error GrantUsed();
    error AlreadyFollowing();
    error NotFollowing();

    constructor(PegangAgent agent_, address initialOwner, string memory baseURI_)
        ERC721("Pegang Holder Pass", "PEGANG")
        Ownable(initialOwner)
        EIP712("Pegang", "1")
    {
        agent = agent_;
        mirror = _mirrorMode();
        _base = baseURI_;
    }

    modifier notMirror() {
        if (mirror) revert MirrorMode();
        _;
    }

    modifier onlyMirror() {
        if (!mirror) revert NotMirror();
        _;
    }

    modifier onlyMirrorAttester() {
        if (!mirror) revert NotMirror();
        if (msg.sender != agent.attester()) revert NotAttester();
        _;
    }

    // ---- pass lifecycle ----

    /// @notice Take a pass and join the clubs of `tokens`. Caller must hold a nonzero balance of each.
    function mint(address[] calldata tokens) external notMirror returns (uint256 tokenId) {
        tokenId = _issue(msg.sender, tokens, true);
    }

    /// @notice Join more clubs. Caller must hold a pass and a nonzero balance of each token.
    function join(address[] calldata tokens) external notMirror {
        _joinAll(msg.sender, tokens, true);
    }

    /// @notice Mirror mode only: issue a pass to `holder` whose Base mainnet balance of each token was nonzero at
    /// `mainnetBlock`, on an attester `PassGrant`. Anyone can submit the grant. `consentHash` is keccak256 of the
    /// public consent document the holder signed.
    function mintFor(
        address holder,
        address[] calldata tokens,
        uint256 mainnetBlock,
        bytes32 consentHash,
        uint64 deadline,
        bytes calldata sig
    ) external onlyMirror returns (uint256 tokenId) {
        if (holder == address(0)) revert ZeroHolder();
        _useGrant(hashPassGrant(holder, tokens, mainnetBlock, consentHash, deadline), deadline, sig);
        tokenId = _issue(holder, tokens, false);
        emit PassIssued(holder, tokenId, mainnetBlock, consentHash);
    }

    /// @notice Mirror mode only: add clubs to `holder`'s pass, on the same kind of grant as `mintFor`.
    function joinFor(
        address holder,
        address[] calldata tokens,
        uint256 mainnetBlock,
        bytes32 consentHash,
        uint64 deadline,
        bytes calldata sig
    ) external onlyMirror {
        _useGrant(hashPassGrant(holder, tokens, mainnetBlock, consentHash, deadline), deadline, sig);
        _joinAll(holder, tokens, false);
        emit ClubsJoinedFor(holder, mainnetBlock, consentHash);
    }

    /// @notice Mirror mode only: follow (`on`) or stop following a listed token's on-chain notices, on an attester
    /// `FollowGrant`. Anyone can submit the grant. Following needs no pass and no balance.
    function followFor(
        address follower,
        address token,
        bool on,
        bytes32 consentHash,
        uint64 deadline,
        bytes calldata sig
    ) external onlyMirror {
        if (follower == address(0)) revert ZeroHolder();
        _useGrant(hashFollowGrant(follower, token, on, consentHash, deadline), deadline, sig);
        if (on) {
            if (!agent.listed(token)) revert TokenNotListed(token);
            if (isFollowing[follower][token]) revert AlreadyFollowing();
            isFollowing[follower][token] = true;
            ++followerCount[token];
            emit Followed(follower, token, consentHash);
        } else {
            // A token delisted later can still be unfollowed.
            if (!isFollowing[follower][token]) revert NotFollowing();
            isFollowing[follower][token] = false;
            --followerCount[token];
            emit Unfollowed(follower, token);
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
        notMirror
    {
        _collect(msg.sender, token, updateBlock, shareDeltaE18, deadline, sig);
    }

    /// @notice Mirror mode only, attester only: record a receipt for `holder`. The voucher signature is still checked,
    /// so a receipt on the testnet is the same signed document as on mainnet.
    function collectFor(
        address holder,
        address token,
        uint256 updateBlock,
        uint256 shareDeltaE18,
        uint64 deadline,
        bytes calldata sig
    ) external onlyMirrorAttester {
        _collect(holder, token, updateBlock, shareDeltaE18, deadline, sig);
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

    /// @notice EIP-712 digest of a `PassGrant`.
    function hashPassGrant(
        address holder,
        address[] calldata tokens,
        uint256 mainnetBlock,
        bytes32 consentHash,
        uint64 deadline
    ) public view returns (bytes32) {
        bytes32 tokensHash = keccak256(abi.encodePacked(tokens));
        return _hashTypedDataV4(
            keccak256(abi.encode(PASS_GRANT_TYPEHASH, holder, tokensHash, mainnetBlock, consentHash, deadline))
        );
    }

    /// @notice EIP-712 digest of a `FollowGrant`.
    function hashFollowGrant(address follower, address token, bool on, bytes32 consentHash, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        return
            _hashTypedDataV4(keccak256(abi.encode(FOLLOW_GRANT_TYPEHASH, follower, token, on, consentHash, deadline)));
    }

    /// @notice EIP-712 domain separator used for receipts and grants.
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

    /// @dev Fixed at construction. Overridden only by `PegangPassMirror`.
    function _mirrorMode() internal pure virtual returns (bool) {
        return false;
    }

    /// @dev Grant order: expiry, reuse, then signer, so each failure has its own error.
    function _useGrant(bytes32 digest, uint64 deadline, bytes calldata sig) private {
        if (deadline < block.timestamp) revert GrantExpired();
        if (usedGrant[digest]) revert GrantUsed();
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecoverCalldata(digest, sig);
        if (err != ECDSA.RecoverError.NoError || signer != agent.attester()) revert BadGrant();
        usedGrant[digest] = true;
    }

    function _checkCount(uint256 n) private pure {
        if (n == 0 || n > MAX_TOKENS_PER_CALL) revert TokenCount(n);
    }

    function _issue(address holder, address[] calldata tokens, bool checkBalance) private returns (uint256 tokenId) {
        if (passOf[holder] != 0) revert AlreadyHasPass();
        _checkCount(tokens.length);
        tokenId = ++minted;
        passOf[holder] = tokenId;
        since[tokenId] = block.timestamp;
        for (uint256 i; i < tokens.length; ++i) {
            if (inClub[holder][tokens[i]]) revert DuplicateToken(tokens[i]);
            _join(holder, tokens[i], checkBalance);
        }
        _mint(holder, tokenId);
        emit Locked(tokenId);
    }

    function _joinAll(address holder, address[] calldata tokens, bool checkBalance) private {
        if (passOf[holder] == 0) revert NoPass();
        _checkCount(tokens.length);
        for (uint256 i; i < tokens.length; ++i) {
            if (inClub[holder][tokens[i]]) revert AlreadyInClub(tokens[i]);
            _join(holder, tokens[i], checkBalance);
        }
    }

    /// @dev `checkBalance` is false only in mirror mode, where the balance was checked on Base mainnet off chain.
    function _join(address holder, address token, bool checkBalance) private {
        if (!agent.listed(token)) revert TokenNotListed(token);
        if (checkBalance && !_hasBalance(token, holder)) revert NoBalance(token);
        address[] storage clubs = _clubs[holder];
        if (clubs.length >= MAX_CLUBS) revert TooManyClubs();
        clubs.push(token);
        _clubIndex[holder][token] = clubs.length;
        inClub[holder][token] = true;
        ++clubSize[token];
        emit ClubJoined(holder, token);
    }

    function _collect(
        address holder,
        address token,
        uint256 updateBlock,
        uint256 shareDeltaE18,
        uint64 deadline,
        bytes calldata sig
    ) private {
        if (passOf[holder] == 0) revert NoPass();
        if (deadline < block.timestamp) revert Expired();
        if (collected[holder][token][updateBlock]) revert AlreadyCollected();
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(RECEIPT_TYPEHASH, holder, token, updateBlock, shareDeltaE18, deadline))
        );
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecoverCalldata(digest, sig);
        if (err != ECDSA.RecoverError.NoError || signer != agent.attester()) revert BadSignature();
        collected[holder][token][updateBlock] = true;
        ++receiptCount[holder];
        emit DividendCollected(holder, token, updateBlock, shareDeltaE18);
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

/// @title PegangPassMirror
/// @notice Base Sepolia holder pass: passes, clubs and follows are issued on attester grants for holders whose
/// balances were checked on Base mainnet; the attester relays receipts. Holders need no testnet ether.
contract PegangPassMirror is PegangPass {
    constructor(PegangAgent agent_, address initialOwner, string memory baseURI_)
        PegangPass(agent_, initialOwner, baseURI_)
    {}

    function _mirrorMode() internal pure override returns (bool) {
        return true;
    }
}
