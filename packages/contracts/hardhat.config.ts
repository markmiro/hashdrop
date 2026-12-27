import hardhatKeystore from "@nomicfoundation/hardhat-keystore";
import hardhatNetworkHelpers from "@nomicfoundation/hardhat-network-helpers";
import hardhatNodeTestRunner from "@nomicfoundation/hardhat-node-test-runner";
import hardhatViem from "@nomicfoundation/hardhat-viem";
import hardhatViemAssertions from "@nomicfoundation/hardhat-viem-assertions";
import { configVariable, defineConfig } from "hardhat/config";

// Set with `pnpm hardhat keystore set HASHDROP_DEPLOYER_KEY`. Asked for only when one of these networks is used.
const accounts = [configVariable("HASHDROP_DEPLOYER_KEY")];

export default defineConfig({
  plugins: [hardhatViem, hardhatViemAssertions, hardhatNetworkHelpers, hardhatNodeTestRunner, hardhatKeystore],
  solidity: {
    version: "0.8.28",
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun" },
  },
  networks: {
    baseSepolia: { type: "http", chainType: "op", url: "https://sepolia.base.org", accounts },
    base: { type: "http", chainType: "op", url: "https://mainnet.base.org", accounts },
  },
});
