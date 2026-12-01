import { expect } from "chai";
import { network } from "hardhat";

describe("MultiSigWallet", function () {
  const REQUIRED_CONFIRMATIONS = 2n;

  async function deployWalletFixture() {
    const { ethers } = await network.connect();
    const [owner1, owner2, owner3, nonOwner, recipient] =
      await ethers.getSigners();

    const owners = [owner1.address, owner2.address, owner3.address];
    const MultiSigWallet = await ethers.getContractFactory("MultiSigWallet");
    const wallet = await MultiSigWallet.deploy(owners, REQUIRED_CONFIRMATIONS);
    await wallet.waitForDeployment();

    // Fund the wallet with 5 ETH for tests
    await owner1.sendTransaction({
      to: wallet.target,
      value: ethers.parseEther("5"),
    });

    return {
      ethers,
      wallet,
      MultiSigWallet,
      owners,
      owner1,
      owner2,
      owner3,
      nonOwner,
      recipient,
    };
  }

  // -- Deployment & Initialization --
  describe("Deployment & Initialization", function () {
    it("Should initialize owners and required confirmations", async function () {
      const { wallet, owners } = await deployWalletFixture();

      expect(await wallet.getOwners()).to.deep.equal(owners);
      expect(await wallet.numConfirmationsRequired()).to.equal(
        REQUIRED_CONFIRMATIONS
      );

      for (const owner of owners) {
        expect(await wallet.isOwner(owner)).to.equal(true);
      }
    });

    it("Should revert if no owners are provided", async function () {
      const { ethers } = await network.connect();
      const MultiSigWallet = await ethers.getContractFactory("MultiSigWallet");

      await expect(
        MultiSigWallet.deploy([], 1)
      ).to.be.revertedWithCustomError(MultiSigWallet, "OwnersRequired");
    });

    it("Should revert if required confirmations is 0 or exceeds owners count", async function () {
      const { ethers } = await network.connect();
      const [owner1, owner2] = await ethers.getSigners();
      const MultiSigWallet = await ethers.getContractFactory("MultiSigWallet");

      await expect(
        MultiSigWallet.deploy([owner1.address, owner2.address], 0)
      ).to.be.revertedWithCustomError(
        MultiSigWallet,
        "InvalidRequiredConfirmations"
      );

      await expect(
        MultiSigWallet.deploy([owner1.address, owner2.address], 3)
      ).to.be.revertedWithCustomError(
        MultiSigWallet,
        "InvalidRequiredConfirmations"
      );
    });

    it("Should revert if an owner is zero address or duplicated", async function () {
      const { ethers } = await network.connect();
      const [owner1] = await ethers.getSigners();
      const MultiSigWallet = await ethers.getContractFactory("MultiSigWallet");

      await expect(
        MultiSigWallet.deploy([owner1.address, ethers.ZeroAddress], 1)
      ).to.be.revertedWithCustomError(MultiSigWallet, "InvalidOwner");

      await expect(
        MultiSigWallet.deploy([owner1.address, owner1.address], 1)
      ).to.be.revertedWithCustomError(MultiSigWallet, "OwnerNotUnique");
    });
  });

  // -- Deposits --
  describe("Deposits", function () {
    it("Should accept ETH deposits and emit Deposit event", async function () {
      const { ethers, wallet, owner2 } = await deployWalletFixture();
      const depositAmount = ethers.parseEther("1");
      const expectedBalance = ethers.parseEther("6");

      await expect(
        owner2.sendTransaction({ to: wallet.target, value: depositAmount })
      )
        .to.emit(wallet, "Deposit")
        .withArgs(owner2.address, depositAmount, expectedBalance);
    });
  });

  // -- Submission --
  describe("Transaction Submission", function () {
    it("Owner can submit a transaction and emit SubmitTransaction", async function () {
      const { ethers, wallet, owner1, recipient } = await deployWalletFixture();
      const amount = ethers.parseEther("1");

      await expect(
        wallet.connect(owner1).submitTransaction(recipient.address, amount, "0x")
      )
        .to.emit(wallet, "SubmitTransaction")
        .withArgs(owner1.address, 0n, recipient.address, amount, "0x");

      expect(await wallet.getTransactionCount()).to.equal(1n);

      const [to, value, data, executed, numConfirmations] =
        await wallet.getTransaction(0);
      expect(to).to.equal(recipient.address);
      expect(value).to.equal(amount);
      expect(data).to.equal("0x");
      expect(executed).to.equal(false);
      expect(numConfirmations).to.equal(0n);
    });

    it("Non-owner cannot submit a transaction", async function () {
      const { ethers, wallet, nonOwner, recipient } =
        await deployWalletFixture();

      await expect(
        wallet
          .connect(nonOwner)
          .submitTransaction(recipient.address, ethers.parseEther("1"), "0x")
      ).to.be.revertedWithCustomError(wallet, "NotOwner");
    });

    it("Should revert if recipient is zero address", async function () {
      const { ethers, wallet, owner1 } = await deployWalletFixture();

      await expect(
        wallet
          .connect(owner1)
          .submitTransaction(ethers.ZeroAddress, ethers.parseEther("1"), "0x")
      ).to.be.revertedWithCustomError(wallet, "InvalidRecipient");
    });
  });

  // -- Confirmation & Revocation --
  describe("Confirmation & Revocation", function () {
    it("Multiple owners can confirm a transaction", async function () {
      const { ethers, wallet, owner1, owner2, recipient } =
        await deployWalletFixture();

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("1"), "0x");

      await expect(wallet.connect(owner1).confirmTransaction(0))
        .to.emit(wallet, "ConfirmTransaction")
        .withArgs(owner1.address, 0n);

      await expect(wallet.connect(owner2).confirmTransaction(0))
        .to.emit(wallet, "ConfirmTransaction")
        .withArgs(owner2.address, 0n);

      expect(await wallet.isConfirmed(0, owner1.address)).to.equal(true);
      expect(await wallet.isConfirmed(0, owner2.address)).to.equal(true);

      const [, , , , numConfirmations] = await wallet.getTransaction(0);
      expect(numConfirmations).to.equal(2n);
    });

    it("Should revert on duplicate confirmation by the same owner", async function () {
      const { ethers, wallet, owner1, recipient } = await deployWalletFixture();

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).confirmTransaction(0);

      await expect(
        wallet.connect(owner1).confirmTransaction(0)
      ).to.be.revertedWithCustomError(wallet, "TxAlreadyConfirmed");
    });

    it("Owner can revoke confirmation before execution", async function () {
      const { ethers, wallet, owner1, recipient } = await deployWalletFixture();

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).confirmTransaction(0);

      await expect(wallet.connect(owner1).revokeConfirmation(0))
        .to.emit(wallet, "RevokeConfirmation")
        .withArgs(owner1.address, 0n);

      expect(await wallet.isConfirmed(0, owner1.address)).to.equal(false);
      const [, , , , numConfirmations] = await wallet.getTransaction(0);
      expect(numConfirmations).to.equal(0n);
    });

    it("Should revert revocation if owner has not confirmed", async function () {
      const { ethers, wallet, owner1, owner2, recipient } =
        await deployWalletFixture();

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("1"), "0x");

      await expect(
        wallet.connect(owner2).revokeConfirmation(0)
      ).to.be.revertedWithCustomError(wallet, "TxNotConfirmed");
    });

    it("Non-owner cannot confirm or revoke", async function () {
      const { ethers, wallet, owner1, nonOwner, recipient } =
        await deployWalletFixture();

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("1"), "0x");

      await expect(
        wallet.connect(nonOwner).confirmTransaction(0)
      ).to.be.revertedWithCustomError(wallet, "NotOwner");

      await expect(
        wallet.connect(nonOwner).revokeConfirmation(0)
      ).to.be.revertedWithCustomError(wallet, "NotOwner");
    });
  });

  // -- Execution & Edge Cases --
  describe("Execution & Edge Cases", function () {
    it("Should revert execution before reaching threshold", async function () {
      const { ethers, wallet, owner1, recipient } = await deployWalletFixture();

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).confirmTransaction(0); // Only 1 of 2

      await expect(
        wallet.connect(owner1).executeTransaction(0)
      ).to.be.revertedWithCustomError(wallet, "InsufficientConfirmations");
    });

    it("Should execute transaction once threshold is reached", async function () {
      const { ethers, wallet, owner1, owner2, recipient } =
        await deployWalletFixture();
      const amount = ethers.parseEther("2");
      const recipientBalanceBefore = await ethers.provider.getBalance(
        recipient.address
      );

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, amount, "0x");
      await wallet.connect(owner1).confirmTransaction(0);
      await wallet.connect(owner2).confirmTransaction(0);

      await expect(wallet.connect(owner1).executeTransaction(0))
        .to.emit(wallet, "ExecuteTransaction")
        .withArgs(owner1.address, 0n);

      const [, , , executed] = await wallet.getTransaction(0);
      expect(executed).to.equal(true);

      const recipientBalanceAfter = await ethers.provider.getBalance(
        recipient.address
      );
      expect(recipientBalanceAfter - recipientBalanceBefore).to.equal(amount);
    });

    it("Should prevent execution after confirmation is revoked below threshold", async function () {
      const { ethers, wallet, owner1, owner2, recipient } =
        await deployWalletFixture();

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).confirmTransaction(0);
      await wallet.connect(owner2).confirmTransaction(0);

      // owner2 revokes -> back to 1 confirmation
      await wallet.connect(owner2).revokeConfirmation(0);

      await expect(
        wallet.connect(owner1).executeTransaction(0)
      ).to.be.revertedWithCustomError(wallet, "InsufficientConfirmations");
    });

    it("Should revert duplicate execution, confirmation, or revocation after execution", async function () {
      const { ethers, wallet, owner1, owner2, owner3, recipient } =
        await deployWalletFixture();

      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).confirmTransaction(0);
      await wallet.connect(owner2).confirmTransaction(0);
      await wallet.connect(owner1).executeTransaction(0);

      await expect(
        wallet.connect(owner1).executeTransaction(0)
      ).to.be.revertedWithCustomError(wallet, "TxAlreadyExecuted");

      await expect(
        wallet.connect(owner3).confirmTransaction(0)
      ).to.be.revertedWithCustomError(wallet, "TxAlreadyExecuted");

      await expect(
        wallet.connect(owner1).revokeConfirmation(0)
      ).to.be.revertedWithCustomError(wallet, "TxAlreadyExecuted");
    });

    it("Should revert for non-existent transaction index", async function () {
      const { wallet, owner1 } = await deployWalletFixture();

      await expect(
        wallet.connect(owner1).confirmTransaction(99)
      ).to.be.revertedWithCustomError(wallet, "TxDoesNotExist");

      await expect(
        wallet.connect(owner1).executeTransaction(99)
      ).to.be.revertedWithCustomError(wallet, "TxDoesNotExist");

      await expect(
        wallet.connect(owner1).revokeConfirmation(99)
      ).to.be.revertedWithCustomError(wallet, "TxDoesNotExist");

      await expect(wallet.getTransaction(99)).to.be.revertedWithCustomError(
        wallet,
        "TxDoesNotExist"
      );
    });

    it("Should revert with TxFailed when wallet has insufficient ETH", async function () {
      const { ethers, wallet, owner1, owner2, recipient } =
        await deployWalletFixture();

      // Wallet only has 5 ETH; try to send 10 ETH
      await wallet
        .connect(owner1)
        .submitTransaction(recipient.address, ethers.parseEther("10"), "0x");
      await wallet.connect(owner1).confirmTransaction(0);
      await wallet.connect(owner2).confirmTransaction(0);

      await expect(
        wallet.connect(owner1).executeTransaction(0)
      ).to.be.revertedWithCustomError(wallet, "TxFailed");
    });
  });
});

