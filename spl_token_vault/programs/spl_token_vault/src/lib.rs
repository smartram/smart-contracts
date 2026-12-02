use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked,};
declare_id!("FFhbesfpayUAtPMrnWQU8zZiNhPRUXczxyVbZHX95pbE");

#[program]
pub mod spl_token_vault {
    use super::*;

    // shared vault per mint.
    pub fn initialize_vault(ctx: Context<InitializeVault>) -> Result<()> {
        msg!("Greetings from: {:?}", ctx.program_id);
        Ok(())
    }
    pub fn initialize_deposit(ctx: Context<InitiateDeposit>) -> Result<()> {
        let user_deposit = &mut ctx.accounts.user_deposit;
        user_deposit.authority = ctx.accounts.authority.key();
        user_deposit.mint = ctx.accounts.mint.key();
        user_deposit.amount = 0;
        user_deposit.bump = ctx.bumps.user_deposit;
        Ok(())
    }
    pub fn deposit(ctx: Context<ModifyDeposit>, amount: u64) -> Result<()> {
        let user_deposit = &mut ctx.accounts.user_deposit;
        let vault = &ctx.accounts.vault;
        let user_token_account = &ctx.accounts.user_token_account;

        if amount <= 0 {
            return Err(VaultError::InvalidAmount.into());
        }
        // check if the user has enough balance in their token account.
        if user_token_account.amount < amount {
            return Err(VaultError::InsufficientBalance.into());
        }

        // Transfer tokens from the user's token account to the vault.
        let cpi_accounts = TransferChecked {
            from: user_token_account.to_account_info(),
            to: vault.to_account_info(),
            authority: ctx.accounts.authority.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
        };
        let cpi_program = ctx.accounts.token_program.to_account_info();
        let cpi_ctx = CpiContext::new(cpi_program, cpi_accounts);
        token::transfer_checked(cpi_ctx, amount, ctx.accounts.mint.decimals)?;

        // Update the user's deposit record.
        user_deposit.amount = user_deposit
            .amount
            .checked_add(amount)
            .ok_or(VaultError::ArithmeticOverflow)?;
        Ok(())
}
pub fn withdraw(ctx: Context<ModifyDeposit>, amount: u64) -> Result<()> {
        let user_deposit = &mut ctx.accounts.user_deposit;
        let vault = &ctx.accounts.vault;
        let user_token_account = &ctx.accounts.user_token_account;
         // check if the user has enough balance in their deposit record.
        require!(amount > 0, VaultError::InvalidAmount);
        require!(user_deposit.amount >= amount, 
            VaultError::InsufficientBalance);

     
        // Transfer tokens from the vault to the user's token account.
        let cpi_accounts = TransferChecked {
            from: vault.to_account_info(),
            to: user_token_account.to_account_info(),
            authority: vault.to_account_info(), // The vault is the authority for this transfer.
            mint: ctx.accounts.mint.to_account_info(),
        };
        let cpi_program = ctx.accounts.token_program.to_account_info();

        let mint_key = ctx.accounts.mint.key();
        let bump = [ctx.bumps.vault];

        let seeds: &[&[u8]] = &[
            b"vault",
            mint_key.as_ref(),
            &bump,
        ];

        let signer_seeds = &[seeds];

        let cpi_ctx = CpiContext::new_with_signer(cpi_program, cpi_accounts, signer_seeds);
        token::transfer_checked(cpi_ctx, amount, ctx.accounts.mint.decimals)?;

        // Update the user's deposit record.
        user_deposit.amount = user_deposit
            .amount
            .checked_sub(amount)
            .ok_or(VaultError::ArithmeticOverflow)?;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init,
        payer = authority,
        seeds = [b"vault", mint.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault,
    )]
    pub vault: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitiateDeposit<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    pub mint: Account<'info, Mint>,
    #[account(
        init,
        payer = authority,
        space  = 8 + UserDeposit::INIT_SPACE,
        seeds = [b"user_deposit", authority.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub user_deposit: Account<'info, UserDeposit>,
    pub system_program: Program<'info, System>,

}

#[derive(Accounts)]
pub struct ModifyDeposit<'info> {
    pub authority: Signer<'info>,
    pub mint: Account<'info, Mint>,
    #[account(
        mut,
        seeds = [b"user_deposit", authority.key().as_ref(), mint.key().as_ref()],
        bump = user_deposit.bump,
        has_one = authority,
        has_one = mint
    )]
    pub user_deposit: Account<'info, UserDeposit>,

    #[account(
        mut,
        seeds = [b"vault", mint.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(
        mut,
    token::mint = mint,
    token::authority = authority)]
    pub user_token_account: Account<'info, TokenAccount>,
    // programs. 
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct UserDeposit {
    pub authority: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub bump: u8,
}

#[error_code]
pub enum VaultError {
    #[msg("The amount provided is invalid.")]
    InvalidAmount,
    #[msg("The user is not authorized to perform this action.")]
    Unauthorized,
    #[msg("Insufficient funds")]
    InsufficientBalance,
    #[msg("Overflow error occurred.")]
    ArithmeticOverflow,
}