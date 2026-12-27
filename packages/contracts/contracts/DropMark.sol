// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @notice Draws the drop mark: a picture of the first 8 bytes of a root.
/// @dev Same geometry as `markSvg` in packages/brand, on a fixed paper background, because wallets show images on
/// light and dark pages.
library DropMark {
    using Strings for uint256;

    function svg(bytes32 root) internal pure returns (string memory) {
        // Segment 0 of each ring, inner ring first. Every other segment is the same arc turned.
        string[4] memory arcs = [
            "M50.489 36.009A14 14 0 0 1 54.903 36.887",
            "M50.803 27.014A23 23 0 0 1 58.055 28.457",
            "M51.117 18.019A32 32 0 0 1 61.207 20.026",
            "M51.431 9.025A41 41 0 0 1 64.359 11.596"
        ];
        bytes memory on;
        for (uint256 i = 0; i < 64; i++) {
            if ((uint256(root) >> (255 - i)) & 1 == 0) continue;
            uint256 tenths = (i % 16) * 225; // 22.5 degrees each
            on = abi.encodePacked(
                on,
                '<path d="',
                arcs[i / 16],
                '" transform="rotate(',
                (tenths / 10).toString(),
                ".",
                (tenths % 10).toString(),
                ' 50 50)"/>'
            );
        }
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#fbfaf7" d="M0 0h100v100H0z"/>',
            '<circle cx="50" cy="50" r="5" fill="#1b2329"/><g fill="none" stroke="#1b2329" stroke-width="6">',
            string(on),
            "</g></svg>"
        );
    }
}
