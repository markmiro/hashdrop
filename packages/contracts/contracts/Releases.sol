// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title Update notices
/// @notice Anyone can announce. A reader looks only at the publisher it already trusts, and checks the signature inside
/// the manifest, so this contract doesn't check anything.
contract Releases {
    mapping(address publisher => bytes signedManifest) public latest;

    event Announced(address indexed publisher, bytes signedManifest);

    function announce(bytes calldata signedManifest) external {
        latest[msg.sender] = signedManifest;
        emit Announced(msg.sender, signedManifest);
    }
}
