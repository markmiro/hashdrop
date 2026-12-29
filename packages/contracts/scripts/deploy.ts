import { network } from "hardhat";
import { formatEther, getAddress, parseEther } from "viem";

const MIN_BOND = parseEther("0.002");

const { viem, networkName } = await network.create();
const client = await viem.getPublicClient();
const [deployer] = await viem.getWalletClients();
if (!deployer) throw new Error("No deployer account");

console.log(`Deploying to ${networkName} from ${getAddress(deployer.account.address)}, smallest deposit ${formatEther(MIN_BOND)} ETH`);
const hashDrop = await viem.deployContract("HashDrop", [MIN_BOND]);
const releases = await viem.deployContract("Releases");

console.log(`Add this to src/index.ts:
  ${await client.getChainId()}: {
    hashDrop: "${getAddress(hashDrop.address)}",
    releases: "${getAddress(releases.address)}",
  },`);
