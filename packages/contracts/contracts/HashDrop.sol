// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {DropMark} from "./DropMark.sol";

/// @title HashDrop
/// @notice Records that an account had a fingerprint at a certain time. Predictions are numbered, can be opened by
/// anyone after their date, and hold a deposit until then. No owner, no fee, no upgrade, no pause.
/// @dev The format is described in docs/SPEC.md.
contract HashDrop is ERC721 {
    using Strings for uint256;
    using Strings for address;

    struct Drop {
        address author;
        uint64 at;
        uint32 number; // more than 0 means it is a prediction: the author's 1st, 2nd, 3rd …
        uint64 opensAt;
        uint64 openedAt;
        uint128 bond; // what was deposited. Kept after it is paid back
        uint64 block_;
        bytes32 root;
    }

    struct Stats {
        uint32 made;
        uint32 opened;
        uint128 bonded;
    }

    uint64 public constant GRACE = 30 days;
    uint256 private constant MIN_WAIT = 1 hours;
    uint256 private constant MAX_WAIT = 5 * 365 days;
    uint256 private constant MAX_SEALED = 2048;
    /// Enough for a smart wallet to receive ETH. Capped so an author can't make opening their prediction expensive.
    uint256 private constant PAY_GAS = 50_000;

    uint256 public immutable MIN_BOND;

    mapping(bytes32 id => Drop) private _drops;
    bytes32[] private _all;
    mapping(address author => bytes32[]) private _byAuthor;

    /// @notice Predictions made, predictions opened (late ones too), and deposits in predictions not opened yet.
    mapping(address author => Stats) public stats;
    /// @notice The asking price of a certificate. 0 means it isn't for sale.
    mapping(uint256 tokenId => uint256) public priceOf;
    /// @notice Money a payment could not deliver. Its owner collects it with `withdraw`.
    mapping(address account => uint256) public owed;

    event Recorded(bytes32 indexed id, address indexed author, bytes32 indexed root);
    event Predicted(
        bytes32 indexed id,
        address indexed author,
        bytes32 indexed root,
        uint32 number,
        uint64 opensAt,
        bytes sealed_
    );
    event Opened(bytes32 indexed id, address indexed author, bytes32 salt, string text, bool onTime);
    event Listed(uint256 indexed tokenId, uint256 price);
    event Sold(uint256 indexed tokenId, address from, address to, uint256 price);

    error AlreadyRecorded();
    error DepositTooSmall();
    error OpensAtOutOfRange();
    error SealedTooLong();
    error NotAPrediction();
    error TooEarly();
    error AlreadyOpened();
    error DoesNotMatch();
    error NotAuthor();
    error NotOwner();
    error NotForSale();
    error WrongPrice();
    error NothingOwed();
    error PaymentFailed();

    constructor(uint256 minBond) ERC721("HashDrop", "HASHDROP") {
        MIN_BOND = minBond;
    }

    // ------------------------------------------------------------------ drops

    function idOf(address author, bytes32 root) public pure returns (bytes32) {
        return keccak256(abi.encode(author, root));
    }

    function record(bytes32 root) external returns (bytes32 id) {
        id = _record(root, 0, 0);
        emit Recorded(id, msg.sender, root);
    }

    function predict(bytes32 root, uint64 opensAt, bytes calldata sealed_) external payable returns (bytes32 id) {
        if (msg.value < MIN_BOND) revert DepositTooSmall();
        if (opensAt < block.timestamp + MIN_WAIT || opensAt > block.timestamp + MAX_WAIT) revert OpensAtOutOfRange();
        if (sealed_.length > MAX_SEALED) revert SealedTooLong();

        Stats storage s = stats[msg.sender];
        uint32 number = ++s.made;
        s.bonded += uint128(msg.value); // all the ETH there is fits in 87 bits
        id = _record(root, number, opensAt);
        emit Predicted(id, msg.sender, root, number, opensAt, sealed_);
    }

    /// @notice Anyone can open a prediction once its date has passed. The deposit goes to the author, or stays here for
    /// good if this comes more than `GRACE` after the date.
    function open(bytes32 id, bytes32 salt, string calldata text) external {
        Drop storage d = _drops[id];
        if (d.number == 0) revert NotAPrediction();
        if (block.timestamp < d.opensAt) revert TooEarly();
        if (d.openedAt != 0) revert AlreadyOpened();
        if (_predictionRoot(d.author, salt, text) != d.root) revert DoesNotMatch();

        d.openedAt = uint64(block.timestamp);
        Stats storage s = stats[d.author];
        s.opened++;
        s.bonded -= d.bond;
        bool onTime = block.timestamp <= uint256(d.opensAt) + GRACE;
        emit Opened(id, d.author, salt, text, onTime);
        if (onTime) _pay(d.author, d.bond);
    }

    function drops(bytes32 id) external view returns (Drop memory) {
        return _drops[id];
    }

    function count() external view returns (uint256) {
        return _all.length;
    }

    function countOf(address author) external view returns (uint256) {
        return _byAuthor[author].length;
    }

    /// @notice Up to `n` drops from everyone, oldest first, starting at index `start`.
    function page(uint256 start, uint256 n) external view returns (bytes32[] memory ids, Drop[] memory) {
        return _page(_all, start, n);
    }

    /// @notice Up to `n` drops of one author, oldest first, starting at index `start`.
    function pageOf(
        address author,
        uint256 start,
        uint256 n
    ) external view returns (bytes32[] memory, Drop[] memory) {
        return _page(_byAuthor[author], start, n);
    }

    // ----------------------------------------------------------- certificates

    /// @notice Turns your drop into an NFT you can sell. The drop's author stays you.
    function mint(bytes32 id) external {
        if (_drops[id].author != msg.sender) revert NotAuthor();
        _mint(msg.sender, uint256(id));
    }

    /// @notice Sets an asking price in wei. 0 removes the listing.
    function list(uint256 tokenId, uint256 price) external {
        if (_ownerOf(tokenId) != msg.sender) revert NotOwner();
        priceOf[tokenId] = price;
        emit Listed(tokenId, price);
    }

    function buy(uint256 tokenId) external payable {
        uint256 price = priceOf[tokenId];
        if (price == 0) revert NotForSale();
        if (msg.value != price) revert WrongPrice();
        address seller = _ownerOf(tokenId);
        _transfer(seller, msg.sender, tokenId); // also removes the listing
        emit Sold(tokenId, seller, msg.sender, price);
        _pay(seller, price);
    }

    function withdraw() external {
        uint256 amount = owed[msg.sender];
        if (amount == 0) revert NothingOwed();
        owed[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        if (!ok) revert PaymentFailed();
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        Drop memory d = _drops[bytes32(tokenId)];
        string memory root = uint256(d.root).toHexString(32);
        string memory author = d.author.toChecksumHexString();
        string memory json = string.concat(
            '{"name":"Drop ',
            _first8(root),
            '","description":"Fingerprint ',
            root,
            ", recorded by ",
            author,
            " in block ",
            uint256(d.block_).toString(),
            '. Owning this certificate does not make you the author.","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(DropMark.svg(d.root))),
            '","attributes":[{"trait_type":"Author","value":"',
            author,
            '"},{"trait_type":"Recorded","display_type":"date","value":',
            uint256(d.at).toString()
        );
        if (d.number > 0) {
            json = string.concat(
                json,
                '},{"trait_type":"Prediction number","value":"',
                uint256(d.number).toString(),
                '"},{"trait_type":"Opens","display_type":"date","value":',
                uint256(d.opensAt).toString()
            );
        }
        return string.concat("data:application/json;base64,", Base64.encode(bytes(string.concat(json, "}]}"))));
    }

    // --------------------------------------------------------------- internal

    function _record(bytes32 root, uint32 number, uint64 opensAt) private returns (bytes32 id) {
        id = idOf(msg.sender, root);
        if (_drops[id].author != address(0)) revert AlreadyRecorded();
        _drops[id] = Drop({
            author: msg.sender,
            at: uint64(block.timestamp),
            number: number,
            opensAt: opensAt,
            openedAt: 0,
            bond: uint128(msg.value),
            block_: uint64(block.number),
            root: root
        });
        _all.push(id);
        _byAuthor[msg.sender].push(id);
    }

    /// @dev H("prediction", author, salt, text) from docs/SPEC.md.
    function _predictionRoot(address author, bytes32 salt, string calldata text) private pure returns (bytes32) {
        return
            sha256(
                abi.encodePacked(
                    "hashdrop/1/prediction",
                    bytes1(0),
                    uint32(20),
                    author,
                    uint32(32),
                    salt,
                    uint32(bytes(text).length),
                    text
                )
            );
    }

    function _page(
        bytes32[] storage from,
        uint256 start,
        uint256 n
    ) private view returns (bytes32[] memory ids, Drop[] memory found) {
        uint256 left = start < from.length ? from.length - start : 0;
        if (n > left) n = left;
        ids = new bytes32[](n);
        found = new Drop[](n);
        for (uint256 i = 0; i < n; i++) {
            ids[i] = from[start + i];
            found[i] = _drops[ids[i]];
        }
    }

    /// @dev Always the last thing a function does. A receiver that refuses the money, or needs more than `PAY_GAS`,
    /// gets it through `withdraw` instead, so it can't block an opening or a sale. The reply is never copied, so it
    /// can't cost the caller anything either.
    function _pay(address to, uint256 amount) private {
        bool ok;
        assembly ("memory-safe") {
            ok := call(PAY_GAS, to, amount, 0, 0, 0, 0)
        }
        if (!ok) owed[to] += amount;
    }

    /// @dev Any change of owner removes the listing, so an old price can't sell it for the next owner.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (priceOf[tokenId] != 0) {
            priceOf[tokenId] = 0;
            emit Listed(tokenId, 0);
        }
        return super._update(to, tokenId, auth);
    }

    /// @dev The 8 characters after "0x".
    function _first8(string memory hex_) private pure returns (string memory) {
        bytes memory out = new bytes(8);
        for (uint256 i = 0; i < 8; i++) out[i] = bytes(hex_)[i + 2];
        return string(out);
    }
}
