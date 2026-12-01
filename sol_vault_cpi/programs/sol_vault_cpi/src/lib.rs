use anchor_lang::prelude::*;
use anchor_lang::system_program::{Transfer, transfer};
declare_id!("E6XgMs7AAm4Hhzi56wEPj4fUSFmkKf7E1nmHmq8GQWSm");

// Define the errors 
#[error_code]
enum VaultError {
    #[msg("Invalid amount")]
    InvalidAmount,
    #[msg("Overflow error")]
    Overflow,
    #[msg("Underflow error")]
    Underflow,
    #[msg("Unauthorized access")]
    Unauthorized,
}
// program to use CPI to transfer SOL  to vault and withdraw SOL from vault. 
#[program]
pub mod sol_vault_cpi {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        msg!("Greetings from: {:?}", ctx.program_id);
        let user_deposit = &mut ctx.accounts.user_deposit;
        user_deposit.user = ctx.accounts.payer.key();
        user_deposit.amount = 0;

        Ok(())
    }
    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, VaultError::InvalidAmount);

        let cpi_program = ctx.accounts.system_program.to_account_info();
        let cpi_accounts = Transfer {
            from: ctx.accounts.payer.to_account_info(),
            to: ctx.accounts.vault.to_account_info(),
        };
       
        let cpi_ctx = CpiContext::new(cpi_program, cpi_accounts);
        transfer(cpi_ctx, amount)?;
        // update user deposits on-chain. 
        let user_deposit = &mut ctx.accounts.user_deposit;
        user_deposit.amount = user_deposit.amount.checked_add(amount).ok_or(VaultError::Overflow)?;
        Ok(())
    }
    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        require!(amount > 0, VaultError::InvalidAmount);
        let cpi_program = ctx.accounts.system_program.to_account_info();
        // before transferring, check if the user has enough balance to withdraw.
        let user_deposit = &mut ctx.accounts.user_deposit;
        require!(user_deposit.amount >= amount, VaultError::InvalidAmount);
        let cpi_accounts = Transfer {
            from: ctx.accounts.vault.to_account_info(),
            to: ctx.accounts.payer.to_account_info(),
        };
        let bump = ctx.bumps.vault;
        let signer_seeds: &[&[&[u8]]] = &[&[b"vault",&[bump],]]; 

        let cpi_ctx = CpiContext::new(cpi_program, cpi_accounts).with_signer(signer_seeds);
        // transfer is done from vault to user, so now update the user deposit account
        
        transfer(cpi_ctx, amount)?;
        user_deposit.amount = user_deposit.amount.checked_sub(amount).ok_or(VaultError::Underflow)?;

        Ok(())
    }   
}

#[account]
pub struct UserDeposit {
    pub user: Pubkey,
    pub amount: u64,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account( 
    init,
    payer = payer,
    space = 8 + 32 + 8,
    seeds = [b"user_deposit", payer.key().as_ref()],
    bump)]
    pub user_deposit: Account<'info, UserDeposit>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump)]
    pub vault: SystemAccount<'info>,
    #[account(mut, seeds = [b"user_deposit", payer.key().as_ref()], bump,
constraint = user_deposit.user == payer.key() @ VaultError::Unauthorized)]
    pub user_deposit: Account<'info, UserDeposit>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [b"vault"], bump)]
    pub vault: SystemAccount<'info>,
    #[account(mut, seeds = [b"user_deposit", payer.key().as_ref()], bump, 
    constraint = user_deposit.user == payer.key() @ VaultError::Unauthorized)]
    pub user_deposit: Account<'info, UserDeposit>,
    pub system_program: Program<'info, System>,
}