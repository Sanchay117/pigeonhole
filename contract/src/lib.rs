#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN, Env,
};

#[contracttype]
#[derive(Clone)]
pub struct Till {
    pub asset: Address,
    pub treasury: Address,
    pub batch: u32,
    pub last_digest: BytesN<32>,
}

#[contracttype]
enum Key {
    Till,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    StaleBatch = 1,
    InvalidAmount = 2,
    BalanceChanged = 3,
    EmptyDigest = 4,
}

#[contractevent]
pub struct Closed {
    #[topic]
    pub batch: u32,
    pub released: i128,
    pub retained: i128,
    pub digest: BytesN<32>,
}

#[contract]
pub struct Pigeonhole;

#[contractimpl]
impl Pigeonhole {
    pub fn __constructor(env: Env, asset: Address, treasury: Address) {
        let till = Till {
            asset,
            treasury,
            batch: 0,
            last_digest: BytesN::from_array(&env, &[0; 32]),
        };
        env.storage().instance().set(&Key::Till, &till);
    }

    pub fn inspect(env: Env) -> Till {
        env.storage().instance().get(&Key::Till).unwrap()
    }

    // Direct SAC transfers do not execute this contract. The treasury attests
    // to the invoice allocation. The contract enforces its balance and payee.
    pub fn close(
        env: Env,
        batch: u32,
        expected: i128,
        release: i128,
        digest: BytesN<32>,
    ) -> Result<i128, Error> {
        let mut till = Self::inspect(env.clone());
        till.treasury.require_auth();
        if batch != till.batch {
            return Err(Error::StaleBatch);
        }
        if release <= 0 || release > expected {
            return Err(Error::InvalidAmount);
        }
        if digest == BytesN::from_array(&env, &[0; 32]) {
            return Err(Error::EmptyDigest);
        }
        let token = token::TokenClient::new(&env, &till.asset);
        let here = env.current_contract_address();
        if token.balance(&here) != expected {
            return Err(Error::BalanceChanged);
        }
        till.batch += 1;
        till.last_digest = digest.clone();
        env.storage().instance().set(&Key::Till, &till);
        token.transfer(&here, &till.treasury, &release);
        let retained = expected - release;
        Closed {
            batch,
            released: release,
            retained,
            digest,
        }
        .publish(&env);
        Ok(retained)
    }
}

#[cfg(test)]
mod test;
