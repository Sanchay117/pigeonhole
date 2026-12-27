#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN,
    Env, Map, MuxedAddress, String, Vec,
};

const LIMIT: u32 = 20;
type Order = (u64, i128, String);
// Transaction hash, sender, optional CAP-84 route, token base units.
// Both signers attest to the observed SAC transfers. Soroban cannot read history.
type Payment = (BytesN<32>, Address, Option<u64>, i128);

#[contracttype]
#[derive(Clone)]
pub struct Till {
    pub asset: Address,
    pub treasury: Address,
    pub reviewer: Address,
    pub orders: Vec<Order>,
    pub digest: Option<BytesN<32>>,
}

#[contracttype]
enum Key {
    Till,
    Cart,
    Original,
    Refundable,
    Canceled,
    Reserve,
    Refunded(BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyClosed = 1,
    InvalidAmount = 2,
    BalanceChanged = 3,
    InvalidProof = 4,
    Duplicate = 5,
    InvalidParty = 6,
    InvalidSize = 7,
    NotClosed = 8,
}

#[contractevent]
pub struct Closed {
    pub released: i128,
    pub returned: i128,
    pub digest: BytesN<32>,
}

#[contractevent]
pub struct Recovered {
    pub deposit: BytesN<32>,
    pub payer: Address,
    pub amount: i128,
}

#[contract]
pub struct Pigeonhole;

#[contractimpl]
impl Pigeonhole {
    pub fn __constructor(
        env: Env,
        asset: Address,
        treasury: Address,
        reviewer: Address,
        orders: Vec<Order>,
    ) -> Result<(), Error> {
        if treasury == reviewer || treasury == env.current_contract_address() {
            return Err(Error::InvalidParty);
        }
        if orders.is_empty() || orders.len() > LIMIT {
            return Err(Error::InvalidSize);
        }
        let mut refs = Map::new(&env);
        let mut ids = Map::new(&env);
        for (id, due, label) in orders.iter() {
            if due <= 0 || label.is_empty() || label.len() > 48 {
                return Err(Error::InvalidAmount);
            }
            if refs.contains_key(label.clone()) || ids.contains_key(id) {
                return Err(Error::Duplicate);
            }
            refs.set(label, true);
            ids.set(id, true);
        }
        let till = Till {
            asset,
            treasury,
            reviewer,
            orders,
            digest: None,
        };
        env.storage().instance().set(&Key::Till, &till);
        Ok(())
    }

    pub fn inspect(env: Env) -> Till {
        env.storage().instance().get(&Key::Till).unwrap()
    }

    // One purchase per till. The buyer authorizes the entire ordered cart
    // and each nested SAC transfer in the same source-account invocation.
    pub fn buy(
        env: Env,
        payer: Address,
        asset: Address,
        lines: Vec<(MuxedAddress, i128)>,
    ) -> Result<(), Error> {
        let till = Self::inspect(env.clone());
        let here = env.current_contract_address();
        if till.digest.is_some() || env.storage().instance().has(&Key::Cart) {
            return Err(Error::AlreadyClosed);
        }
        if payer == here || payer == till.treasury || payer == till.reviewer || asset != till.asset
        {
            return Err(Error::InvalidParty);
        }
        if lines.len() != till.orders.len() || lines.len() < 2 {
            return Err(Error::InvalidSize);
        }
        for ((to, amount), (id, due, _)) in lines.iter().zip(till.orders.iter()) {
            if to.address() != here || to.id() != Some(id) || amount != due {
                return Err(Error::InvalidProof);
            }
        }
        payer.require_auth();
        env.storage().instance().set(&Key::Cart, &payer);
        let token = token::TokenClient::new(&env, &asset);
        for (to, amount) in lines.iter() {
            token.transfer(&payer, &to, &amount);
        }
        Ok(())
    }

    // Permissionless upkeep. Only touch existing records. The caller pays
    // rent and cannot change any approval, payer or refundable balance.
    pub fn maintain(env: Env, deposits: Vec<BytesN<32>>) -> Result<(), Error> {
        if deposits.len() > LIMIT {
            return Err(Error::InvalidSize);
        }
        let store = env.storage();
        let target = store.max_ttl().min(518400);
        store.instance().extend_ttl(target / 2, target);
        for tx in deposits.iter() {
            let marker = Key::Refunded(tx);
            if !store.persistent().has(&marker) {
                return Err(Error::InvalidProof);
            }
            store.persistent().extend_ttl(&marker, target / 2, target);
        }
        Ok(())
    }

    // One collection window per till. There is no payout amount or arbitrary
    // refund recipient input. All exceptions go back to the attested senders.
    pub fn close(
        env: Env,
        upload: BytesN<32>,
        deploy: BytesN<32>,
        payments: Vec<Payment>,
        digest: BytesN<32>,
    ) -> Result<i128, Error> {
        settle(env, upload, deploy, payments, digest, 0, None)
    }

    // The reviewer independently checks the extra deposits before signing.
    // They can never increase a matched invoice or be paid to the shop.
    pub fn segregate(
        env: Env,
        upload: BytesN<32>,
        deploy: BytesN<32>,
        payments: Vec<Payment>,
        digest: BytesN<32>,
        reserve: i128,
    ) -> Result<i128, Error> {
        if reserve <= 0 {
            return Err(Error::InvalidAmount);
        }
        settle(env, upload, deploy, payments, digest, reserve, None)
    }

    // A single enrolled payer may have several payments per seat. Both
    // signers attest the canceled routes. No recipient or release amount
    // comes from the caller. The contract derives both from the deposits.
    pub fn adjust(
        env: Env,
        upload: BytesN<32>,
        deploy: BytesN<32>,
        payments: Vec<Payment>,
        digest: BytesN<32>,
        canceled: Vec<u64>,
    ) -> Result<i128, Error> {
        settle(env, upload, deploy, payments, digest, 0, Some(canceled))
    }

    // A canceled sale is a new payment from the treasury. Never spend
    // other customers' late deposits or reserve to cover the merchant's debt.
    pub fn cancel(
        env: Env,
        close: BytesN<32>,
        route: u64,
        digest: BytesN<32>,
    ) -> Result<i128, Error> {
        let till = Self::inspect(env.clone());
        if till.digest.ok_or(Error::NotClosed)? != digest
            || close == BytesN::from_array(&env, &[0; 32])
        {
            return Err(Error::InvalidProof);
        }
        till.treasury.require_auth();
        till.reviewer.require_auth();
        let mut payable: Map<u64, Address> = env
            .storage()
            .instance()
            .get(&Key::Refundable)
            .ok_or(Error::InvalidProof)?;
        let who = payable.get(route).ok_or(Error::InvalidProof)?;
        let (_, price, _) = till
            .orders
            .iter()
            .find(|o| o.0 == route)
            .ok_or(Error::InvalidProof)?;
        payable.remove(route);
        env.storage().instance().set(&Key::Refundable, &payable);
        token::TokenClient::new(&env, &till.asset).transfer(&till.treasury, &who, &price);
        Ok(price)
    }

    pub fn reserved(env: Env) -> i128 {
        env.storage().instance().get(&Key::Reserve).unwrap_or(0)
    }

    pub fn late(
        env: Env,
        close: BytesN<32>,
        deposit: BytesN<32>,
        payer: Address,
        amount: i128,
        digest: BytesN<32>,
    ) -> Result<i128, Error> {
        refund(env, close, deposit, payer, amount, digest, false)
    }

    pub fn reclaim(
        env: Env,
        close: BytesN<32>,
        deposit: BytesN<32>,
        payer: Address,
        amount: i128,
        digest: BytesN<32>,
    ) -> Result<i128, Error> {
        refund(env, close, deposit, payer, amount, digest, true)
    }
}

fn settle(
    env: Env,
    upload: BytesN<32>,
    deploy: BytesN<32>,
    payments: Vec<Payment>,
    digest: BytesN<32>,
    reserve: i128,
    canceled: Option<Vec<u64>>,
) -> Result<i128, Error> {
    let mut till = Pigeonhole::inspect(env.clone());
    if till.digest.is_some() {
        return Err(Error::AlreadyClosed);
    }
    till.treasury.require_auth();
    till.reviewer.require_auth();
    if payments.is_empty() || payments.len() > LIMIT {
        return Err(Error::InvalidSize);
    }
    let zero = BytesN::from_array(&env, &[0; 32]);
    if digest == zero || upload == zero || deploy == zero || upload == deploy {
        return Err(Error::InvalidProof);
    }

    let payer = payments.get(0).unwrap().1;
    let mut excluded = Map::new(&env);
    if let Some(ids) = &canceled {
        if ids.len() > till.orders.len() {
            return Err(Error::InvalidSize);
        }
        let mut prior = None;
        for id in ids.iter() {
            if prior.is_some_and(|last| last >= id) {
                return Err(Error::InvalidProof);
            }
            excluded.set(id, true);
            prior = Some(id);
        }
    }
    let here = env.current_contract_address();
    let mut seen = Map::new(&env);
    let mut payers: Map<u64, Address> = Map::new(&env);
    let mut totals: Map<u64, i128> = Map::new(&env);
    let mut total = 0i128;
    // Only an executed cart may share a hash across rows. Its entire
    // manifest must occupy the first contiguous group, in signed order.
    let cart: Option<Address> = env.storage().instance().get(&Key::Cart);
    let group = if cart.is_some() { till.orders.len() } else { 0 };
    if payments.len() < group {
        return Err(Error::InvalidProof);
    }
    let first = payments.get(0).unwrap().0;
    for (i, (tx, from, route, amount)) in payments.iter().enumerate() {
        if tx == zero || tx == upload || tx == deploy {
            return Err(Error::InvalidProof);
        }
        if (i as u32) < group {
            let (id, due, _) = till.orders.get(i as u32).unwrap();
            if tx != first || Some(&from) != cart.as_ref() || route != Some(id) || due != amount {
                return Err(Error::InvalidProof);
            }
        } else if seen.contains_key(tx.clone()) {
            return Err(Error::Duplicate);
        }
        seen.set(tx, true);
        if from == here
            || from == till.treasury
            || from == till.reviewer
            || (canceled.is_some() && from != payer)
        {
            return Err(Error::InvalidParty);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        total = total.checked_add(amount).ok_or(Error::InvalidAmount)?;
        if let Some(id) = route {
            // The contract address cannot be a payer. Use it to flag mixed
            // funding on one route, which needs an external allocation decision.
            if payers.get(id).is_some_and(|p| p != from) {
                payers.set(id, here.clone());
            } else {
                payers.set(id, from);
            }
            totals.set(id, totals.get(id).unwrap_or(0) + amount);
        }
    }

    let token = token::TokenClient::new(&env, &till.asset);
    if token.balance(&here) != total.checked_add(reserve).ok_or(Error::InvalidAmount)? {
        return Err(Error::BalanceChanged);
    }
    let mut matched = Map::new(&env);
    let mut refundable = Map::new(&env);
    let mut released = 0;
    for (id, due, _) in till.orders.iter() {
        if excluded.contains_key(id) {
            excluded.remove(id);
            continue;
        }
        let paid = totals.get(id).unwrap_or(0);
        if paid == due || (canceled.is_some() && paid > due) {
            matched.set(id, true);
            let owner = payers.get(id).ok_or(Error::InvalidProof)?;
            if owner != here {
                refundable.set(id, owner);
            }
            released += due;
        }
    }
    if !excluded.is_empty() {
        return Err(Error::InvalidProof);
    }

    env.storage().instance().set(&Key::Reserve, &reserve);
    env.storage().instance().set(&Key::Original, &seen.keys());
    env.storage().instance().set(&Key::Refundable, &refundable);
    till.digest = Some(digest.clone());
    env.storage().instance().set(&Key::Till, &till);
    if released > 0 {
        token.transfer(&here, &till.treasury, &released);
    }
    if let Some(ids) = canceled {
        env.storage().instance().set(&Key::Canceled, &ids);
        if total > released {
            token.transfer(&here, &payer, &(total - released));
        }
    } else {
        for (_, from, route, amount) in payments.iter() {
            if !route.is_some_and(|id| matched.contains_key(id)) {
                token.transfer(&here, &from, &amount);
            }
        }
    }
    if token.balance(&here) != reserve {
        return Err(Error::BalanceChanged);
    }
    Closed {
        released,
        returned: total - released,
        digest,
    }
    .publish(&env);
    Ok(released)
}

// Distinct authorization roots and a shared replay marker for both pools.
fn refund(
    env: Env,
    close: BytesN<32>,
    deposit: BytesN<32>,
    payer: Address,
    amount: i128,
    digest: BytesN<32>,
    held: bool,
) -> Result<i128, Error> {
    let till = Pigeonhole::inspect(env.clone());
    let committed = till.digest.ok_or(Error::NotClosed)?;
    let zero = BytesN::from_array(&env, &[0; 32]);
    if close == zero || deposit == zero || deposit == close || digest != committed {
        return Err(Error::InvalidProof);
    }
    let here = env.current_contract_address();
    if payer == here || payer == till.treasury || payer == till.reviewer {
        return Err(Error::InvalidParty);
    }
    payer.require_auth();
    till.reviewer.require_auth();
    let original: Vec<BytesN<32>> = env.storage().instance().get(&Key::Original).unwrap();
    let marker = Key::Refunded(deposit.clone());
    if original.contains(&deposit) || env.storage().persistent().has(&marker) {
        return Err(Error::Duplicate);
    }
    let token = token::TokenClient::new(&env, &till.asset);
    let reserve = Pigeonhole::reserved(env.clone());
    let balance = token.balance(&here);
    if balance < reserve {
        return Err(Error::BalanceChanged);
    }
    let available = if held { reserve } else { balance - reserve };
    if amount <= 0 || amount > available {
        return Err(Error::InvalidAmount);
    }
    if held {
        env.storage()
            .instance()
            .set(&Key::Reserve, &(reserve - amount));
    }
    env.storage().persistent().set(&marker, &true);
    token.transfer(&here, &payer, &amount);
    Recovered {
        deposit,
        payer,
        amount,
    }
    .publish(&env);
    Ok(amount)
}

#[cfg(test)]
mod test;

#[cfg(test)]
mod parity;
