
import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { SplTokenVault } from "../target/types/spl_token_vault";
import { assert } from "chai";

import {
  PublicKey,
  Keypair,
  SystemProgram,
  Transaction,
  LAMPORTS_PER_SOL,
  ConfirmOptions,
} from "@solana/web3.js";

import {
  TOKEN_PROGRAM_ID,
  createMint,
  mintTo,
  getMint,
  getAccount,
  getOrCreateAssociatedTokenAccount,
} from "@solana/spl-token";

describe("spl_token_vault - Day 5", function () {
  this.timeout(120000);

  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program =
    anchor.workspace.SplTokenVault as Program<SplTokenVault>;

  const connection = provider.connection;

  const alice = Keypair.generate();
  const bob = Keypair.generate();

  const DECIMALS = 6;

  const opts: ConfirmOptions = {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  };

  const units = (amount: number): number =>
    amount * 10 ** DECIMALS;

  const bn = (amount: number): anchor.BN =>
    new anchor.BN(units(amount));

  let mint: PublicKey;
  let vault: PublicKey;

  let aliceATA: PublicKey;
  let bobATA: PublicKey;

  let aliceDeposit: PublicKey;
  let bobDeposit: PublicKey;

  // ==========================================
  // HELPER FUNCTIONS
  // ==========================================

  function deriveDeposit(user: PublicKey): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("user_deposit"),
        user.toBuffer(),
        mint.toBuffer(),
      ],
      program.programId
    );

    return pda;
  }

  async function tokenBalance(
    address: PublicKey
  ): Promise<string> {
    const account = await getAccount(
      connection,
      address,
      "confirmed"
    );

    return account.amount.toString();
  }

  async function depositBalance(
    address: PublicKey
  ): Promise<string> {
    const account =
      await program.account.userDeposit.fetch(
        address,
        "confirmed"
      );

    return account.amount.toString();
  }

  function modifyAccounts(
    user: Keypair,
    depositPDA: PublicKey,
    tokenAccount: PublicKey
  ) {
    return {
      authority: user.publicKey,
      mint,
      userDeposit: depositPDA,
      vault,
      userTokenAccount: tokenAccount,
      tokenProgram: TOKEN_PROGRAM_ID,
    };
  }

  async function assertState(
    aliceTokens: number,
    bobTokens: number,
    vaultTokens: number,
    aliceRecorded: number,
    bobRecorded: number
  ) {
    assert.strictEqual(
      await tokenBalance(aliceATA),
      units(aliceTokens).toString(),
      "Alice ATA balance mismatch"
    );

    assert.strictEqual(
      await tokenBalance(bobATA),
      units(bobTokens).toString(),
      "Bob ATA balance mismatch"
    );

    assert.strictEqual(
      await tokenBalance(vault),
      units(vaultTokens).toString(),
      "Vault balance mismatch"
    );

    assert.strictEqual(
      await depositBalance(aliceDeposit),
      units(aliceRecorded).toString(),
      "Alice deposit balance mismatch"
    );

    assert.strictEqual(
      await depositBalance(bobDeposit),
      units(bobRecorded).toString(),
      "Bob deposit balance mismatch"
    );
  }

  async function expectFailure(
    action: () => Promise<unknown>,
    expectedCodes: string[]
  ) {
    let caughtError: any;

    try {
      await action();
    } catch (error) {
      caughtError = error;
    }

    assert.exists(
      caughtError,
      "Expected transaction to fail"
    );

    const errorCode =
      caughtError?.error?.errorCode?.code;

    console.log("Error type:", caughtError?.name);
    console.log("Anchor error code:", errorCode);
    console.log("Error message:", caughtError?.message);

    assert.include(
      expectedCodes,
      errorCode,
      `Unexpected error: ${String(caughtError)}`
    );
  }

  // ==========================================
  // INITIAL SETUP
  // ==========================================

  before(async () => {
    console.log("\nSetting up SPL Token Vault tests");

    // Fund Alice and Bob with SOL.
    const fundingTx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: provider.wallet.publicKey,
        toPubkey: alice.publicKey,
        lamports: LAMPORTS_PER_SOL,
      }),
      SystemProgram.transfer({
        fromPubkey: provider.wallet.publicKey,
        toPubkey: bob.publicKey,
        lamports: LAMPORTS_PER_SOL,
      })
    );

    await provider.sendAndConfirm(
      fundingTx,
      [],
      opts
    );

    // Create our EDR token mint.
    // Alice is the mint authority.
    mint = await createMint(
      connection,
      alice,
      alice.publicKey,
      null,
      DECIMALS,
      undefined,
      opts
    );

    // Create Alice's Associated Token Account.
    aliceATA = (
      await getOrCreateAssociatedTokenAccount(
        connection,
        alice,
        mint,
        alice.publicKey,
        false,
        "confirmed",
        opts
      )
    ).address;

    // Create Bob's Associated Token Account.
    bobATA = (
      await getOrCreateAssociatedTokenAccount(
        connection,
        bob,
        mint,
        bob.publicKey,
        false,
        "confirmed",
        opts
      )
    ).address;

    // Mint 1000 EDR to Alice.
    await mintTo(
      connection,
      alice,
      mint,
      aliceATA,
      alice,
      units(1000),
      [],
      opts
    );

    // Mint 1000 EDR to Bob.
    await mintTo(
      connection,
      alice,
      mint,
      bobATA,
      alice,
      units(1000),
      [],
      opts
    );

    // Derive the shared vault PDA.
    [vault] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("vault"),
        mint.toBuffer(),
      ],
      program.programId
    );

    // Derive individual deposit PDAs.
    aliceDeposit = deriveDeposit(alice.publicKey);
    bobDeposit = deriveDeposit(bob.publicKey);

    console.log("Program ID:", program.programId.toBase58());
    console.log("EDR Mint:", mint.toBase58());
    console.log("Vault PDA:", vault.toBase58());
    console.log("Alice:", alice.publicKey.toBase58());
    console.log("Bob:", bob.publicKey.toBase58());
    console.log("Alice ATA:", aliceATA.toBase58());
    console.log("Bob ATA:", bobATA.toBase58());
    console.log("Alice Deposit PDA:", aliceDeposit.toBase58());
    console.log("Bob Deposit PDA:", bobDeposit.toBase58());

    const mintInfo = await getMint(
      connection,
      mint,
      "confirmed"
    );

    assert.strictEqual(
      mintInfo.supply.toString(),
      units(2000).toString()
    );

    assert.strictEqual(
      mintInfo.decimals,
      DECIMALS
    );

    assert.strictEqual(
      await tokenBalance(aliceATA),
      units(1000).toString()
    );

    assert.strictEqual(
      await tokenBalance(bobATA),
      units(1000).toString()
    );

    console.log("Setup completed\n");
  });

  // ==========================================
  // TEST 1: Initialize shared vault
  // ==========================================

  it("Initializes the shared token vault", async () => {
    await program.methods
      .initializeVault()
      .accountsPartial({
        authority: alice.publicKey,
        mint,
        vault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([alice])
      .rpc(opts);

    const vaultAccount = await getAccount(
      connection,
      vault,
      "confirmed"
    );

    // Verify token mint.
    assert.isTrue(
      vaultAccount.mint.equals(mint)
    );

    // Verify token authority.
    assert.isTrue(
      vaultAccount.owner.equals(vault)
    );

    // Verify initial token balance.
    assert.strictEqual(
      vaultAccount.amount.toString(),
      "0"
    );

    // Verify Solana runtime program owner.
    const accountInfo =
      await connection.getAccountInfo(
        vault,
        "confirmed"
      );

    assert.exists(accountInfo);

    assert.isTrue(
      accountInfo!.owner.equals(TOKEN_PROGRAM_ID)
    );

    console.log("Vault initialized successfully");
    console.log("Token authority:", vaultAccount.owner.toBase58());
    console.log("Program owner:", accountInfo!.owner.toBase58());
  });

  // ==========================================
  // TEST 2: Initialize user deposit records
  // ==========================================

  it("Initializes Alice and Bob deposit PDAs", async () => {
    for (const user of [alice, bob]) {
      const userDeposit =
        deriveDeposit(user.publicKey);

      await program.methods
        .initializeDeposit()
        .accountsPartial({
          authority: user.publicKey,
          mint,
          userDeposit,
          systemProgram: SystemProgram.programId,
        })
        .signers([user])
        .rpc(opts);

      const record =
        await program.account.userDeposit.fetch(
          userDeposit,
          "confirmed"
        );

      assert.isTrue(
        record.authority.equals(user.publicKey)
      );

      assert.isTrue(
        record.mint.equals(mint)
      );

      assert.strictEqual(
        record.amount.toString(),
        "0"
      );

      const accountInfo =
        await connection.getAccountInfo(
          userDeposit,
          "confirmed"
        );

      assert.exists(accountInfo);

      // Deposit record belongs to our Anchor program.
      assert.isTrue(
        accountInfo!.owner.equals(program.programId)
      );
    }

    assert.isFalse(
      aliceDeposit.equals(bobDeposit)
    );

    await assertState(1000, 1000, 0, 0, 0);

    console.log("Both deposit records initialized");
  });

  // ==========================================
  // TEST 3: Alice deposits 100 EDR
  // ==========================================

  it("Alice deposits 100 EDR", async () => {
    await program.methods
      .deposit(bn(100))
      .accountsPartial(
        modifyAccounts(
          alice,
          aliceDeposit,
          aliceATA
        )
      )
      .signers([alice])
      .rpc(opts);

    await assertState(
      900,  // Alice ATA
      1000, // Bob ATA
      100,  // Vault
      100,  // Alice deposit record
      0     // Bob deposit record
    );

    console.log("Alice deposited 100 EDR");
  });

  // ==========================================
  // TEST 4: Bob deposits 200 EDR
  // ==========================================

  it("Bob deposits 200 EDR", async () => {
    await program.methods
      .deposit(bn(200))
      .accountsPartial(
        modifyAccounts(
          bob,
          bobDeposit,
          bobATA
        )
      )
      .signers([bob])
      .rpc(opts);

    await assertState(
      900,
      800,
      300,
      100,
      200
    );

    console.log("Bob deposited 200 EDR");
  });

  // ==========================================
  // TEST 5: Alice withdraws 40 EDR
  // ==========================================

  it("Alice withdraws 40 EDR", async () => {
    await program.methods
      .withdraw(bn(40))
      .accountsPartial(
        modifyAccounts(
          alice,
          aliceDeposit,
          aliceATA
        )
      )
      .signers([alice])
      .rpc(opts);

    await assertState(
      940,
      800,
      260,
      60,
      200
    );

    console.log("Alice withdrew 40 EDR");
  });

  // ==========================================
  // TEST 6: Reject excessive withdrawal
  // ==========================================

  it("Bob cannot withdraw more than his deposit", async () => {
    await expectFailure(
      () =>
        program.methods
          .withdraw(bn(250))
          .accountsPartial(
            modifyAccounts(
              bob,
              bobDeposit,
              bobATA
            )
          )
          .signers([bob])
          .rpc(opts),
      ["InsufficientBalance"]
    );

    // Verify no balances changed.
    await assertState(
      940,
      800,
      260,
      60,
      200
    );
  });

  // ==========================================
  // TEST 7: Account substitution attack
  // ==========================================

  it("Bob cannot withdraw using Alice's deposit PDA", async () => {
    await expectFailure(
      () =>
        program.methods
          .withdraw(bn(50))
          .accountsPartial(
            modifyAccounts(
              bob,
              aliceDeposit,
              bobATA
            )
          )
          .signers([bob])
          .rpc(opts),
      [
        "ConstraintSeeds",
        "ConstraintHasOne",
        "Unauthorized",
      ]
    );

    await assertState(
      940,
      800,
      260,
      60,
      200
    );

    console.log("Account substitution attack prevented");
  });

  // ==========================================
  // TEST 8: Reject zero amount operations
  // ==========================================

  it("Rejects zero-amount deposits and withdrawals", async () => {
    await expectFailure(
      () =>
        program.methods
          .deposit(bn(0))
          .accountsPartial(
            modifyAccounts(
              alice,
              aliceDeposit,
              aliceATA
            )
          )
          .signers([alice])
          .rpc(opts),
      ["InvalidAmount"]
    );

    await expectFailure(
      () =>
        program.methods
          .withdraw(bn(0))
          .accountsPartial(
            modifyAccounts(
              alice,
              aliceDeposit,
              aliceATA
            )
          )
          .signers([alice])
          .rpc(opts),
      ["InvalidAmount"]
    );

    await assertState(
      940,
      800,
      260,
      60,
      200
    );
  });

  // ==========================================
  // TEST 9: Reject insufficient token balance
  // ==========================================

  it("Alice cannot deposit more tokens than she owns", async () => {
    // Alice owns only 940 EDR in her ATA.
    await expectFailure(
      () =>
        program.methods
          .deposit(bn(1000))
          .accountsPartial(
            modifyAccounts(
              alice,
              aliceDeposit,
              aliceATA
            )
          )
          .signers([alice])
          .rpc(opts),
      ["InsufficientBalance"]
    );

    await assertState(
      940,
      800,
      260,
      60,
      200
    );
  });

  // ==========================================
  // TEST 10: Token Account authority check
  // ==========================================

  it("Bob cannot deposit tokens from Alice's ATA", async () => {
    await expectFailure(
      () =>
        program.methods
          .deposit(bn(50))
          .accountsPartial(
            modifyAccounts(
              bob,
              bobDeposit,
              aliceATA
            )
          )
          .signers([bob])
          .rpc(opts),
      ["ConstraintTokenOwner"]
    );

    await assertState(
      940,
      800,
      260,
      60,
      200
    );

    console.log("Unauthorized token transfer prevented");
  });

  // ==========================================
  // TEST 11: Bob withdraws his entire deposit
  // ==========================================

  it("Bob withdraws his entire 200 EDR deposit", async () => {
    await program.methods
      .withdraw(bn(200))
      .accountsPartial(
        modifyAccounts(
          bob,
          bobDeposit,
          bobATA
        )
      )
      .signers([bob])
      .rpc(opts);

    await assertState(
      940,
      1000,
      60,
      60,
      0
    );

    // Verify total token supply has not changed.
    const mintInfo = await getMint(
      connection,
      mint,
      "confirmed"
    );

    assert.strictEqual(
      mintInfo.supply.toString(),
      units(2000).toString()
    );

    console.log("Bob withdrew his entire deposit");
  });

  // ==========================================
  // FINAL STATE
  // ==========================================

  after(async () => {
    if (!mint || !vault || !aliceDeposit || !bobDeposit) {
      return;
    }

    try {
      console.log("\n========== FINAL VAULT STATE ==========");

      console.log(
        "Alice ATA:",
        Number(await tokenBalance(aliceATA)) / 10 ** DECIMALS,
        "EDR"
      );

      console.log(
        "Bob ATA:",
        Number(await tokenBalance(bobATA)) / 10 ** DECIMALS,
        "EDR"
      );

      console.log(
        "Vault:",
        Number(await tokenBalance(vault)) / 10 ** DECIMALS,
        "EDR"
      );

      console.log(
        "Alice Deposit:",
        Number(await depositBalance(aliceDeposit)) / 10 ** DECIMALS,
        "EDR"
      );

      console.log(
        "Bob Deposit:",
        Number(await depositBalance(bobDeposit)) / 10 ** DECIMALS,
        "EDR"
      );

      console.log("=======================================\n");
    } catch (error) {
      console.log("Unable to print final state:", error);
    }
  });
});
