import { network } from "hardhat";

async function main(): Promise<void> {
  const { ethers } = await network.connect();
  const signers = await ethers.getSigners();
  const owner1 = signers[0];

  const owner2Address = process.env.OWNER2_ADDRESS || signers[1]?.address;
  const owner3Address = process.env.OWNER3_ADDRESS || signers[2]?.address;

  if (!owner2Address || !owner3Address) {
    throw new Error(
      "Set OWNER2_ADDRESS and OWNER3_ADDRESS env variables for testnet deployment."
    );
  }

  const owners = [owner1.address, owner2Address, owner3Address];
  const requiredConfirmations = 2n;

  console.log("Deploying MultiSigWallet with account:", owner1.address);
  console.log("Owners (3):", owners);
  console.log("Required confirmations:", requiredConfirmations.toString());

  const MultiSigWallet = await ethers.getContractFactory("MultiSigWallet");
  const wallet = await MultiSigWallet.deploy(owners, requiredConfirmations);
  await wallet.waitForDeployment();

  console.log("\nMultiSigWallet deployed to:", wallet.target);
  console.log("Arbiscan link: https://sepolia.arbiscan.io/address/" + wallet.target);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});