
import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import { strict as assert } from "assert";
import { SolVaultCpi } from "../target/types/sol_vault_cpi";

describe("SOL Vault CPI - Day 4", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.SolVaultCpi as Program<SolVaultCpi>;
  const connection = provider.connection;

  // Two separate users
  const alice = Keypair.generate();
  const bob = Keypair.generate();

  // One shared central vault
  const [vaultPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault")],
    program.programId
  );

  // Unique deposit PDA per user
  const getDepositPda = (user: PublicKey) => {
    return PublicKey.findProgramAddressSync(
      [Buffer.from("user_deposit"), user.toBuffer()],
      program.programId
    )[0];
  };

  const aliceDepositPda = getDepositPda(alice.publicKey);
  const bobDepositPda = getDepositPda(bob.publicKey);

  const toLamports = (sol: number) => sol * LAMPORTS_PER_SOL;
  const bn = (sol: number) => new anchor.BN(toLamports(sol));

  // Common account mapping
  const accounts = (payer: PublicKey, depositPda: PublicKey) => ({
    payer,
    vault: vaultPda,
    userDeposit: depositPda,
    systemProgram: SystemProgram.programId,
  });

  // Fund both users on local validator
  before(async () => {
    for (const user of [alice, bob]) {
      const signature = await connection.requestAirdrop(
        user.publicKey,
        toLamports(5)
      );

      await connection.confirmTransaction(signature, "confirmed");
    }

    console.log("Alice:", alice.publicKey.toBase58());
    console.log("Bob:", bob.publicKey.toBase58());
    console.log("Central Vault:", vaultPda.toBase58());
  });

  // TEST 1
  it("Initializes Alice's deposit record", async () => {
    await program.methods
      .initialize()
      .accountsStrict({
        payer: alice.publicKey,
        userDeposit: aliceDepositPda,
        systemProgram: SystemProgram.programId,
      })
      .signers([alice])
      .rpc();

    const record = await program.account.userDeposit.fetch(
      aliceDepositPda
    );

    assert.ok(record.user.equals(alice.publicKey));
    assert.equal(record.amount.toNumber(), 0);
  });

  // TEST 2
  it("Initializes Bob's deposit record", async () => {
    await program.methods
      .initialize()
      .accountsStrict({
        payer: bob.publicKey,
        userDeposit: bobDepositPda,
        systemProgram: SystemProgram.programId,
      })
      .signers([bob])
      .rpc();

    const record = await program.account.userDeposit.fetch(
      bobDepositPda
    );

    assert.ok(record.user.equals(bob.publicKey));
    assert.equal(record.amount.toNumber(), 0);

    assert.ok(!aliceDepositPda.equals(bobDepositPda));
  });

  // TEST 3
  it("Alice deposits 1 SOL", async () => {
    await program.methods
      .deposit(bn(1))
      .accountsStrict(
        accounts(alice.publicKey, aliceDepositPda)
      )
      .signers([alice])
      .rpc();

    const vaultBalance = await connection.getBalance(vaultPda);
    const record = await program.account.userDeposit.fetch(
      aliceDepositPda
    );

    assert.equal(vaultBalance, toLamports(1));
    assert.equal(record.amount.toNumber(), toLamports(1));

    console.log("Vault after Alice deposit:", vaultBalance);
  });

  // TEST 4
  it("Bob deposits 2 SOL into the same vault", async () => {
    await program.methods
      .deposit(bn(2))
      .accountsStrict(
        accounts(bob.publicKey, bobDepositPda)
      )
      .signers([bob])
      .rpc();

    const vaultBalance = await connection.getBalance(vaultPda);

    const aliceRecord = await program.account.userDeposit.fetch(
      aliceDepositPda
    );

    const bobRecord = await program.account.userDeposit.fetch(
      bobDepositPda
    );

    assert.equal(vaultBalance, toLamports(3));
    assert.equal(aliceRecord.amount.toNumber(), toLamports(1));
    assert.equal(bobRecord.amount.toNumber(), toLamports(2));

    console.log("Central vault:", vaultBalance);
    console.log("Alice balance:", aliceRecord.amount.toString());
    console.log("Bob balance:", bobRecord.amount.toString());
  });

  // TEST 5 - SECURITY TEST
  it("Bob cannot withdraw using Alice's deposit record", async () => {
    const balanceBefore = await connection.getBalance(vaultPda);

    await assert.rejects(
      async () => {
        await program.methods
          .withdraw(bn(1))
          .accountsStrict(
            accounts(bob.publicKey, aliceDepositPda)
          )
          .signers([bob])
          .rpc();
      },
      (err: any) => {
        const details = [
          err?.error?.errorCode?.code,
          err?.message,
          ...(err?.logs ?? []),
          ...(err?.errorLogs ?? []),
        ].filter(Boolean).join("\n");

        console.log("Rejected attack:", details);

        assert.match(
          details,
          /ConstraintSeeds|Error Number:\s*2006|0x7d6/i
        );

        return true;
      }
    );

    const balanceAfter = await connection.getBalance(vaultPda);
    assert.equal(balanceAfter, balanceBefore);

    const aliceRecord = await program.account.userDeposit.fetch(
      aliceDepositPda
    );

    assert.equal(aliceRecord.amount.toNumber(), toLamports(1));
  });

  // TEST 6 - BALANCE SECURITY TEST
  it("Alice cannot withdraw more than her recorded balance", async () => {
    const balanceBefore = await connection.getBalance(vaultPda);

    await assert.rejects(
      async () => {
        await program.methods
          .withdraw(bn(4))
          .accountsStrict(
            accounts(alice.publicKey, aliceDepositPda)
          )
          .signers([alice])
          .rpc();
      },
      (err: any) => {
        const details = [
          err?.error?.errorCode?.code,
          err?.message,
          ...(err?.logs ?? []),
          ...(err?.errorLogs ?? []),
        ].filter(Boolean).join("\n");

        assert.match(
          details,
          /InvalidAmount|Invalid amount|InsufficientBalance|Insufficient balance/i
        );

        return true;
      }
    );

    const balanceAfter = await connection.getBalance(vaultPda);
    const record = await program.account.userDeposit.fetch(
      aliceDepositPda
    );

    assert.equal(balanceAfter, balanceBefore);
    assert.equal(record.amount.toNumber(), toLamports(1));
  });

  // TEST 7 - PDA SIGNED CPI
  it("Alice withdraws 0.5 SOL successfully", async () => {
    await program.methods
      .withdraw(bn(0.5))
      .accountsStrict(
        accounts(alice.publicKey, aliceDepositPda)
      )
      .signers([alice])
      .rpc();

    const vaultBalance = await connection.getBalance(vaultPda);

    const aliceRecord = await program.account.userDeposit.fetch(
      aliceDepositPda
    );

    const bobRecord = await program.account.userDeposit.fetch(
      bobDepositPda
    );

    assert.equal(vaultBalance, toLamports(2.5));
    assert.equal(aliceRecord.amount.toNumber(), toLamports(0.5));
    assert.equal(bobRecord.amount.toNumber(), toLamports(2));

    console.log("Final central vault balance:", vaultBalance);
    console.log("Alice remaining:", aliceRecord.amount.toString());
  });
});
