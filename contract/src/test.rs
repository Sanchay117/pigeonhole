use super::*;
use soroban_sdk::testutils::Address as _;

struct Fixture {
    env: Env,
    vault: Address,
    asset: Address,
    owner: Address,
    digest: BytesN<32>,
}

impl Fixture {
    fn new() -> Self {
        let env = Env::default();
        let owner = Address::generate(&env);
        let asset = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let vault = env.register(Pigeonhole, (&asset, &owner));
        let digest = BytesN::from_array(&env, &[7; 32]);
        env.mock_all_auths();
        token::StellarAssetClient::new(&env, &asset).mint(&vault, &265);
        Self {
            env,
            vault,
            asset,
            owner,
            digest,
        }
    }

    fn client(&self) -> PigeonholeClient<'_> {
        PigeonholeClient::new(&self.env, &self.vault)
    }

    fn balances(&self) -> (i128, i128) {
        let token = token::TokenClient::new(&self.env, &self.asset);
        (token.balance(&self.vault), token.balance(&self.owner))
    }
}

#[test]
fn close_releases_only_selected_funds_once() {
    let f = Fixture::new();
    let c = f.client();
    assert_eq!(c.close(&0, &265, &240, &f.digest), 25);
    assert_eq!(f.balances(), (25, 240));
    assert_eq!(c.inspect().last_digest, f.digest);
    assert_eq!(
        c.try_close(&0, &25, &25, &f.digest),
        Err(Ok(Error::StaleBatch))
    );
    assert_eq!(c.close(&1, &25, &25, &f.digest), 0);
    assert_eq!(f.balances(), (0, 265));
}

#[test]
fn rejects_stale_report_without_mutations() {
    let f = Fixture::new();
    let c = f.client();
    for expected in [240, 266] {
        assert_eq!(
            c.try_close(&0, &expected, &240, &f.digest),
            Err(Ok(Error::BalanceChanged))
        );
    }
    assert_eq!(c.inspect().batch, 0);
    assert_eq!(f.balances(), (265, 0));
}

#[test]
fn refuses_invalid_settlements() {
    let f = Fixture::new();
    let c = f.client();
    for amount in [-1, 0, 266] {
        assert_eq!(
            c.try_close(&0, &265, &amount, &f.digest),
            Err(Ok(Error::InvalidAmount))
        );
    }
    let empty = BytesN::from_array(&f.env, &[0; 32]);
    assert_eq!(
        c.try_close(&0, &265, &240, &empty),
        Err(Ok(Error::EmptyDigest))
    );
    assert_eq!(f.balances(), (265, 0));
}

#[test]
fn missing_treasury_auth_cannot_move_funds() {
    let f = Fixture::new();
    f.env.mock_auths(&[]);
    assert!(f.client().try_close(&0, &265, &240, &f.digest).is_err());
    assert_eq!(f.balances(), (265, 0));
}
