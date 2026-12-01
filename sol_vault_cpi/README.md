# Solana Central SOL Vault — Anchor CPI

A hands-on Solana smart-contract project built with **Rust** and **Anchor 0.32.1**. It demonstrates **Cross-Program Invocations (CPIs)**, **Program Derived Addresses (PDAs)**, **PDA signer authorization**, and **per-user on-chain accounting** through a shared native-SOL vault.

> **Project status:** Local development and integration testing. **7 integration tests passed** in the author's local Anchor environment. This is an educational project, **not an audited production vault**.

## What it does

- Maintains **one central SOL vault PDA** for deposits from multiple users.
- Creates a separate, program-owned **`UserDeposit` PDA** for each user.
- Transfers native SOL into the central vault through a **System Program CPI**.
- Checks recorded balances before allowing withdrawals.
- Transfers SOL out through a **PDA-signed System Program CPI**.
- Rejects attempts to withdraw against another user's deposit record.

## Architecture

```mermaid
flowchart TD
    A[Alice's wallet] -->|Deposit SOL| P[Anchor program]
    B[Bob's wallet] -->|Deposit SOL| P
    P -->|System Program CPI| V[Central vault PDA\nSeeds: vault]
    P -->|Update ledger| AR[Alice's UserDeposit PDA]
    P -->|Update ledger| BR[Bob's UserDeposit PDA]
    V -->|PDA-signed withdrawal CPI| P
    P -->|Authorized withdrawal| A
    P -->|Authorized withdrawal| B
```

| Account | PDA seeds | On-chain owner | Purpose |
| --- | --- | --- | --- |
| Central vault | `b"vault"` | System Program | Holds pooled native SOL; no custom account data |
| User deposit record | `b"user_deposit"`, user's public key | This Anchor program | Stores `user: Pubkey` and `amount: u64` |

The central vault address is deterministic for a given program ID. **It is not initialized with Anchor's `init` constraint**: a System Program transfer can fund its zero-data address on the first deposit. `UserDeposit` accounts *are* initialized with `init`, using 48 bytes (`8` discriminator + `32` public key + `8` amount).

## Instructions

| Instruction | Purpose | Key authorization |
| --- | --- | --- |
| `initialize()` | Creates a user's deposit-record PDA with an initial amount of zero | User signs and pays for account initialization |
| `deposit(amount: u64)` | Transfers lamports from user to central vault and credits their record | User signs the source transfer; no PDA signature needed |
| `withdraw(amount: u64)` | Checks the user's recorded balance, debits it, and transfers lamports back | User signs; central vault PDA is authorized with signer seeds |

The amount is expressed in **lamports** (`1 SOL = 1,000,000,000 lamports`).

### Regular CPI vs. PDA-signed CPI

**Deposit** invokes the System Program using `CpiContext::new(...)` because the user's wallet authorizes the outgoing SOL transfer.

**Withdrawal** invokes the System Program using `CpiContext::new(...).with_signer(...)` with vault seeds `b"vault"` and the verified bump. The Solana runtime validates the PDA derivation and grants the vault signer privilege for the CPI; **a PDA does not have a private key**.

A PDA's signer privilege is **not** the same as an account's owner. The central vault is **System Program-owned**, while its address is **derived from this Anchor program's ID**.

## Security checks

- `Signer<'info>` verifies the requesting user signed the transaction.
- PDA seed constraints tie the user's ledger account to their public key.
- The stored `user` field must match the signer.
- Withdrawals cannot exceed the caller's recorded `amount`.
- `checked_add` and `checked_sub` protect ledger arithmetic against overflow and underflow.
- The central vault's address is constrained to the expected PDA.
- SOL transfers and balance updates happen atomically within a Solana transaction: if an instruction returns an error, its state changes are rolled back (transaction fees can still apply).

**Limitations:** This is a learning implementation, not a security audit. It does not implement rewards, interest, token deposits, protocol fees, emergency controls, or comprehensive adversarial testing. SOL can also be transferred directly to the vault address without crediting any user's ledger; the vault's actual lamports can therefore exceed the sum of recorded user balances.

## Run locally

**Prerequisites:** Rust, Solana CLI/toolchain, Anchor CLI **0.32.1**, Node.js, and Yarn (or the package manager configured in the project).

From the project root:

```bash
anchor --version
anchor keys list
anchor build
anchor test
```

`anchor test` uses the local validator under the standard localnet Anchor configuration and runs the TypeScript integration tests. Check `Anchor.toml` if your cluster, test script, or wallet setup differs.

## Integration test coverage

The `tests/sol_vault_cpi.ts` suite covers seven scenarios:

1. Initialize Alice's deposit record.
2. Initialize Bob's independent deposit record.
3. Deposit 1 SOL for Alice.
4. Deposit 2 SOL for Bob into the **same central vault**.
5. Reject Bob's attempt to withdraw using Alice's deposit record (PDA seed mismatch).
6. Reject Alice's attempt to withdraw more than her credited balance.
7. Allow Alice to withdraw 0.5 SOL via a PDA-signed CPI and verify updated balances.

**Reported local result:** 7 passing tests. The suite assumes a fresh local validator and executes state-dependent tests in order.

## Tech stack

**Solana · Rust · Anchor 0.32.1 · TypeScript · Mocha · PDAs · System Program CPI · On-chain account validation**

## Learning outcomes

This project explores the difference between **transaction signatures**, **PDA signer privileges**, **account ownership**, and **application-level authorization**. It also demonstrates how to keep user-specific ledger data in program-owned accounts while pooling SOL in a single System-owned account.

---

**Connect with the developer:** [LinkedIn — Venkata Edara (Rust & Infrastructure)](https://www.linkedin.com/in/venkata-edara-rust-infra/)
