# Assignment 7 — Multi-Signature Wallet (`MultiSigWallet`)

## 1. Contract Design & Multi-Signature Enforcement

[`MultiSigWallet.sol`](contracts/MultiSigWallet.sol) is a Solidity `^0.8.24` smart contract implementing an **M-of-N** multi-signature wallet. No single owner can move funds or execute arbitrary calls alone; an action is executed only after reaching `numConfirmationsRequired` distinct owner approvals.

### Core Data Structures
- **`owners` (`address[]`) & `isOwner` (`mapping(address => bool)`)**: Stores the list of authorized signers and allows `O(1)` access-control checks via the `onlyOwner` modifier.
- **`numConfirmationsRequired` (`uint256`)**: The minimum threshold of owner confirmations required before any transaction can be executed (`1 <= M <= N`).
- **`Transaction` struct & `transactions` array**: Each proposed transaction stores `to`, `value`, `data`, `executed`, and `numConfirmations`, identified by its index `txIndex`.
- **`isConfirmed` (`mapping(uint256 => mapping(address => bool))`)**: Tracks whether a specific owner has already confirmed a given `txIndex`, preventing duplicate votes.

### Transaction Lifecycle
1. **Deposit (`receive`)**: Anyone can send ETH to the wallet; emits `Deposit(sender, amount, balance)`.
2. **Submit (`submitTransaction`)**: An owner proposes `(to, value, data)`. A new `Transaction` is pushed with `executed = false` and `numConfirmations = 0`; emits `SubmitTransaction`.
3. **Confirm (`confirmTransaction`)**: Owners approve a pending `txIndex`. Requires `onlyOwner`, `txExists`, `notExecuted`, and `notConfirmed`; increments `numConfirmations` and emits `ConfirmTransaction`.
4. **Revoke (`revokeConfirmation`)**: Before execution, an owner who previously confirmed can withdraw approval (`isConfirmed == true`), decrementing `numConfirmations` and emitting `RevokeConfirmation`.
5. **Execute (`executeTransaction`)**: Once `numConfirmations >= numConfirmationsRequired`, any owner can trigger execution. The contract sets `executed = true`, performs `to.call{value: value}(data)`, and emits `ExecuteTransaction`.

---

## 2. How to Build, Test, and Deploy

### Install & Compile
```powershell
cd assignment-7
npm install
node_modules\.bin\hardhat.cmd build
```

### Run Unit Tests
```powershell
node_modules\.bin\hardhat.cmd test
```
All 19 unit tests in [`test/MultiSigWallet.test.ts`](test/MultiSigWallet.test.ts) cover initialization validation, deposits, submission, multi-owner confirmation, revocation, execution thresholds, event emissions, and edge cases.

### Deploy to Arbitrum Sepolia (Testnet)
[`scripts/deploy.ts`](scripts/deploy.ts) deploys `MultiSigWallet` with 3 owner addresses and a 2-of-3 confirmation threshold.

```powershell
$env:OWNER2_ADDRESS="0x<OWNER_2_ADDRESS>"
$env:OWNER3_ADDRESS="0x<OWNER_3_ADDRESS>"
.\node_modules\.bin\hardhat.cmd run scripts/deploy.ts --network arbitrumSepolia
```

*(For local testing without a testnet, run `.\node_modules\.bin\hardhat.cmd run scripts/deploy.ts --network hardhat`.)*

### Deployed & Verified Contract
- **Network**: Arbitrum Sepolia Testnet
- **Contract Address**: `0x4433b4e6Bc6B6781160826b217992dF43A33e295`
- **Arbiscan**: https://sepolia.arbiscan.io/address/0x4433b4e6Bc6B6781160826b217992dF43A33e295

### Interacting with the Contract (via Arbiscan & MetaMask)
1. **Fund the wallet**: Send ETH from Owner 1 (MetaMask) to `0x4433b4e6Bc6B6781160826b217992dF43A33e295` (triggers `receive()` and emits `Deposit`).
2. **Propose a transfer**: On Arbiscan **Write Contract**, connect Owner 1 and call `submitTransaction(recipient, amount, "0x")` -> creates `txIndex = 0`.
3. **Confirm**: Owner 1 and Owner 2 each call `confirmTransaction(0)` (reaching 2 of 3 confirmations).
4. **Optional revocation**: Before execution, an owner who confirmed can call `revokeConfirmation(0)` to drop confirmations back to 1.
5. **Execute**: Any owner calls `executeTransaction(0)` to transfer the ETH to the recipient.

---

## 3. Security Considerations & Addressed Vulnerabilities

| Vulnerability / Risk | Mitigation in `MultiSigWallet.sol` |
|---|---|
| **Reentrancy Attack** | Uses the **Checks-Effects-Interactions** pattern in `executeTransaction`: `transaction.executed = true` is set *before* the external `transaction.to.call{value: ...}(...)`. Any re-entrant call back into `executeTransaction` or `revokeConfirmation` immediately reverts with `TxAlreadyExecuted()`. |
| **Unauthorized Access** | `onlyOwner` modifier restricts `submitTransaction`, `confirmTransaction`, `revokeConfirmation`, and `executeTransaction` strictly to registered owners (`NotOwner()`). |
| **Duplicate / Sybil Voting** | Constructor enforces unique, non-zero owner addresses (`InvalidOwner()`, `OwnerNotUnique()`). `notConfirmed` modifier guarantees each owner can confirm a transaction at most once (`TxAlreadyConfirmed()`). |
| **Replay / Double Execution** | `notExecuted` modifier ensures an already executed transaction cannot be executed, confirmed, or revoked again (`TxAlreadyExecuted()`). |
| **Locked Wallet (Unreachable Threshold)** | Constructor enforces `_owners.length > 0` and `1 <= _numConfirmationsRequired <= _owners.length`, preventing deployment of a permanently frozen wallet. |
| **Accidental Burn / Invalid Target** | `submitTransaction` rejects `address(0)` as a recipient (`InvalidRecipient()`). |
| **Silent Call Failures** | Checks the boolean return value of `.call{...}(...)` and reverts with `TxFailed()` if the external call fails, rolling back `executed = true`. |
| **Gas Optimization & Pinned Compiler** | Pinned `pragma solidity ^0.8.24;` (built-in overflow/underflow checks) and **Custom Errors** instead of string `require` messages to reduce deployment and execution gas costs. |

---

## 4. Reflection: Role of Multi-Sig Wallets in Decentralized Applications

Single-key wallets (EOAs) represent a **single point of failure**: if one private key is phished, leaked, or lost, all funds or admin privileges are permanently compromised.

Multi-signature wallets solve this by replacing individual trust with **distributed consensus (M-of-N)** directly on-chain:
- **DeFi & Treasury Management**: DAOs and DeFi protocols store treasury funds in multi-sig wallets (such as Safe) so no single founder or developer can unilaterally drain liquidity.
- **Upgrade & Admin Governance**: Privileged actions—such as upgrading proxy contracts, pausing protocols during an emergency, or changing fee parameters—require multiple independent signers to agree, drastically reducing insider risk and single-key hacks.
- **Resilience Against Key Loss**: With a threshold like 2-of-3 or 3-of-5, losing one hardware wallet does not lock the organization out of its assets.

