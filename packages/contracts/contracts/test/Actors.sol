// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {HashDrop} from "../HashDrop.sol";

/// @notice Test only. An account that is a contract, and behaves as told when it is sent ETH.
contract Actor {
    enum Mode {
        Accept,
        Reject,
        BurnGas,
        ReturnBomb,
        CallBack
    }

    Mode public mode;
    address private target;
    bytes private data;
    uint256 public callbacks;
    bool public callbackWorked;

    function setMode(Mode m) external {
        mode = m;
    }

    /// @notice What to call when ETH arrives in CallBack mode.
    function setCallback(address to, bytes calldata d) external {
        target = to;
        data = d;
        mode = Mode.CallBack;
    }

    function run(address to, bytes calldata d) external payable {
        (bool ok, bytes memory out) = to.call{value: msg.value}(d);
        if (!ok) {
            assembly {
                revert(add(out, 32), mload(out))
            }
        }
    }

    receive() external payable {
        if (mode == Mode.Reject) revert("no thanks");
        if (mode == Mode.BurnGas) while (true) {}
        if (mode == Mode.ReturnBomb) {
            assembly {
                revert(0, 100000)
            }
        }
        if (mode == Mode.CallBack) {
            callbacks++;
            // A failed call must not undo the payment, or the test would prove nothing.
            (bool ok, ) = target.call(data);
            if (ok) callbackWorked = true;
        }
    }
}

/// @notice Test only. Pushes ETH into a contract that has no way to accept it.
contract Forcer {
    constructor(address payable to) payable {
        selfdestruct(to);
    }
}
