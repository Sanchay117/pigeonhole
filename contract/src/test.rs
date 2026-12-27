use super::*;
use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    vec, IntoVal,
};

struct Case {
    env: Env,
    vault: Address,
    asset: Address,
    shop: Address,
    reviewer: Address,
    a: Address,
    b: Address,
}
fn key(e: &Env, k: u8) -> BytesN<32> {
    BytesN::from_array(e, &[k; 32])
}
impl Case {
    fn new(balance: i128) -> Self {
        let env = Env::default();
        let shop = Address::generate(&env);
        let reviewer = Address::generate(&env);
        let asset = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let orders = vec![
            &env,
            (0u64, 12i128, String::from_str(&env, "A")),
            (u64::MAX, 18i128, String::from_str(&env, "B")),
        ];
        let vault = env.register(Pigeonhole, (&asset, &shop, &reviewer, &orders));
        let a = Address::generate(&env);
        let b = Address::generate(&env);
        env.mock_all_auths();
        token::StellarAssetClient::new(&env, &asset).mint(&vault, &balance);
        Self {
            env,
            vault,
            asset,
            shop,
            reviewer,
            a,
            b,
        }
    }
    fn client(&self) -> PigeonholeClient<'_> {
        PigeonholeClient::new(&self.env, &self.vault)
    }
    fn payment(&self, k: u8, sender: &Address, id: Option<u64>, amount: i128) -> Payment {
        (key(&self.env, k), sender.clone(), id, amount)
    }
    fn rows(&self) -> Vec<Payment> {
        vec![
            &self.env,
            self.payment(1, &self.a, Some(0), 12),
            self.payment(2, &self.b, Some(u64::MAX), 6),
            self.payment(3, &self.b, Some(u64::MAX), 12),
            self.payment(4, &self.a, None, 12),
        ]
    }
    fn balances(&self) -> (i128, i128, i128, i128) {
        let t = token::TokenClient::new(&self.env, &self.asset);
        (
            t.balance(&self.vault),
            t.balance(&self.shop),
            t.balance(&self.a),
            t.balance(&self.b),
        )
    }
    fn close(&self, rows: &Vec<Payment>) -> Result<i128, Error> {
        match self.client().try_close(
            &key(&self.env, 90),
            &key(&self.env, 91),
            rows,
            &key(&self.env, 92),
        ) {
            Ok(Ok(n)) => Ok(n),
            Err(Ok(err)) => Err(err),
            _ => panic!("unexpected host failure"),
        }
    }
}

#[test]
fn split_and_missing_id_move_once() {
    let c = Case::new(42);
    assert_eq!(c.close(&c.rows()), Ok(30));
    assert_eq!(c.balances(), (0, 30, 12, 0));
    assert_eq!(c.close(&c.rows()), Err(Error::AlreadyClosed));
    assert_eq!(c.client().inspect().digest, Some(key(&c.env, 92)));
}
#[test]
fn excess_partial_and_unknown_go_to_each_sender() {
    let c = Case::new(39);
    let rows = vec![
        &c.env,
        c.payment(1, &c.a, Some(0), 12),
        c.payment(2, &c.b, Some(0), 1),
        c.payment(3, &c.a, Some(u64::MAX), 16),
        c.payment(4, &c.b, Some(99), 10),
    ];
    assert_eq!(c.close(&rows), Ok(0));
    assert_eq!(c.balances(), (0, 0, 28, 11));
}
#[test]
fn stale_close_rolls_back() {
    let c = Case::new(43);
    assert_eq!(c.close(&c.rows()), Err(Error::BalanceChanged));
    assert_eq!(c.balances(), (43, 0, 0, 0));
    assert_eq!(c.client().inspect().digest, None);
}
#[test]
fn duplicates_and_negative_payments_rejected() {
    let c = Case::new(42);
    let mut p = c.rows();
    p.set(3, c.payment(1, &c.b, None, 12));
    assert_eq!(c.close(&p), Err(Error::Duplicate));
    p.set(3, c.payment(4, &c.b, None, -1));
    assert_eq!(c.close(&p), Err(Error::InvalidAmount));
    p.set(3, c.payment(4, &c.shop, None, 12));
    assert_eq!(c.close(&p), Err(Error::InvalidParty));
    assert_eq!(c.balances(), (42, 0, 0, 0));
}

#[test]
fn either_signer_alone_is_insufficient() {
    let c = Case::new(42);
    let e = &c.env;
    let upload = key(e, 90);
    let deploy = key(e, 91);
    let digest = key(e, 92);
    let rows = c.rows();
    let invoke = MockAuthInvoke {
        contract: &c.vault,
        fn_name: "close",
        args: (&upload, &deploy, &rows, &digest).into_val(e),
        sub_invokes: &[],
    };
    for only in [&c.shop, &c.reviewer] {
        e.mock_auths(&[MockAuth {
            address: only,
            invoke: &invoke,
        }]);
        assert!(c
            .client()
            .try_close(&upload, &deploy, &rows, &digest)
            .is_err());
        assert_eq!(c.balances(), (42, 0, 0, 0));
    }
    e.mock_auths(&[
        MockAuth {
            address: &c.shop,
            invoke: &invoke,
        },
        MockAuth {
            address: &c.reviewer,
            invoke: &invoke,
        },
    ]);
    assert_eq!(c.close(&rows), Ok(30));
}

#[test]
fn late_returns_cannot_spend_original_or_already_returned_deposits() {
    let c = Case::new(42);
    let e = &c.env;
    let try_late = |id, payer: &Address, n, digest| {
        c.client()
            .try_late(&key(e, 93), &key(e, id), payer, &n, &key(e, digest))
    };
    assert_eq!(try_late(5, &c.a, 4, 92), Err(Ok(Error::NotClosed)));
    assert_eq!(c.close(&c.rows()), Ok(30));
    token::StellarAssetClient::new(e, &c.asset).mint(&c.vault, &10);
    assert_eq!(try_late(1, &c.a, 4, 92), Err(Ok(Error::Duplicate)));
    assert_eq!(try_late(5, &c.a, 4, 94), Err(Ok(Error::InvalidProof)));
    assert_eq!(try_late(5, &c.shop, 4, 92), Err(Ok(Error::InvalidParty)));
    assert_eq!(try_late(5, &c.a, 11, 92), Err(Ok(Error::InvalidAmount)));
    assert_eq!(try_late(5, &c.a, 4, 92), Ok(Ok(4)));
    assert_eq!(try_late(5, &c.b, 4, 92), Err(Ok(Error::Duplicate)));
    assert_eq!(c.balances(), (6, 30, 16, 0));
    assert_eq!(try_late(6, &c.b, 6, 92), Ok(Ok(6)));
    assert_eq!(c.balances(), (0, 30, 16, 6));
    assert_eq!(c.client().inspect().digest, Some(key(e, 92)));
}

#[test]
fn late_requires_payer_and_reviewer_even_if_shop_approves() {
    let c = Case::new(42);
    let e = &c.env;
    assert_eq!(c.close(&c.rows()), Ok(30));
    token::StellarAssetClient::new(e, &c.asset).mint(&c.vault, &4);
    let close = key(e, 93);
    let tx = key(e, 5);
    let digest = key(e, 92);
    let invoke = MockAuthInvoke {
        contract: &c.vault,
        fn_name: "late",
        args: (&close, &tx, &c.a, 4i128, &digest).into_val(e),
        sub_invokes: &[],
    };
    for pair in [[&c.shop, &c.a], [&c.shop, &c.reviewer], [&c.a, &c.reviewer]] {
        e.mock_auths(&pair.map(|address| MockAuth {
            address,
            invoke: &invoke,
        }));
        let result = c.client().try_late(&close, &tx, &c.a, &4, &digest);
        if pair[0] == &c.shop {
            assert!(result.is_err());
            assert_eq!(c.balances(), (4, 30, 12, 0));
        } else {
            assert_eq!(result, Ok(Ok(4)));
            assert_eq!(c.balances(), (0, 30, 16, 0));
        }
    }
}

#[test]
fn unrelated_deposits_cannot_block_or_increase_the_payout() {
    let c = Case::new(47);
    let e = &c.env;
    let client = c.client();
    let close = |n| client.try_segregate(&key(e, 90), &key(e, 91), &c.rows(), &key(e, 92), &n);
    assert_eq!(c.close(&c.rows()), Err(Error::BalanceChanged));
    for n in [4, 6] {
        assert_eq!(close(n), Err(Ok(Error::BalanceChanged)));
    }
    assert_eq!(close(5), Ok(Ok(30)));
    assert_eq!(c.balances(), (5, 30, 12, 0));
    assert_eq!(client.reserved(), 5);
    assert_eq!(
        client.try_late(&key(e, 93), &key(e, 5), &c.b, &1, &key(e, 92)),
        Err(Ok(Error::InvalidAmount))
    );
    token::StellarAssetClient::new(e, &c.asset).mint(&c.vault, &2);
    let reclaim = |id, n| client.try_reclaim(&key(e, 93), &key(e, id), &c.b, &n, &key(e, 92));
    assert_eq!(reclaim(1, 1), Err(Ok(Error::Duplicate)));
    assert_eq!(reclaim(5, 6), Err(Ok(Error::InvalidAmount)));
    assert_eq!(reclaim(5, 5), Ok(Ok(5)));
    assert_eq!(client.reserved(), 0);
    assert_eq!(
        client.try_late(&key(e, 93), &key(e, 5), &c.b, &1, &key(e, 92)),
        Err(Ok(Error::Duplicate))
    );
    assert_eq!(
        client.late(&key(e, 93), &key(e, 6), &c.a, &2, &key(e, 92)),
        2
    );
    assert_eq!(c.balances(), (0, 30, 14, 5));
}
#[test]
fn twenty_invoices_and_payments_fit_the_contract_limit() {
    let c = Case::new(20);
    let e = &c.env;
    let mut orders = Vec::new(e);
    let mut rows = Vec::new(e);
    for i in 1..=20u8 {
        orders.push_back((u64::from(i), 1i128, String::from_bytes(e, &[64 + i])));
        rows.push_back(c.payment(i, &c.a, Some(i.into()), 1));
    }
    let v = e.register(Pigeonhole, (&c.asset, &c.shop, &c.reviewer, &orders));
    token::StellarAssetClient::new(e, &c.asset).mint(&v, &20);
    let p = PigeonholeClient::new(e, &v);
    let mut too_many = rows.clone();
    too_many.push_back(c.payment(21, &c.a, None, 1));
    assert_eq!(
        p.try_close(&key(e, 90), &key(e, 91), &too_many, &key(e, 92)),
        Err(Ok(Error::InvalidSize))
    );
    assert_eq!(p.close(&key(e, 90), &key(e, 91), &rows, &key(e, 92)), 20);
}

#[test]
fn early_close_releases_only_the_paid_seat_once() {
    let c = Case::new(12);
    let rows = vec![&c.env, c.payment(1, &c.a, Some(0), 12)];
    assert_eq!(c.close(&rows), Ok(12));
    assert_eq!(c.balances(), (0, 12, 0, 0));
    assert_eq!(c.close(&rows), Err(Error::AlreadyClosed));
    assert_eq!(c.balances(), (0, 12, 0, 0));
}

impl Case {
    fn adjust(&self, rows: &Vec<Payment>, canceled: &Vec<u64>) -> Result<i128, Error> {
        let e = &self.env;
        match self
            .client()
            .try_adjust(&key(e, 90), &key(e, 91), rows, &key(e, 92), canceled)
        {
            Ok(Ok(n)) => Ok(n),
            Err(Ok(err)) => Err(err),
            _ => panic!("unexpected host failure"),
        }
    }
}

#[test]
fn adjust_caps_the_price_and_returns_canceled_credits_once() {
    let c = Case::new(32);
    let e = &c.env;
    let rows = vec![
        e,
        c.payment(1, &c.a, Some(0), 12),
        c.payment(2, &c.a, Some(0), 2),
        c.payment(3, &c.a, Some(u64::MAX), 18),
    ];
    let canceled = vec![e, u64::MAX];
    assert_eq!(c.adjust(&rows, &canceled), Ok(12));
    assert_eq!(c.balances(), (0, 12, 20, 0));
    assert_eq!(c.adjust(&rows, &canceled), Err(Error::AlreadyClosed));
    assert_eq!(c.close(&rows), Err(Error::AlreadyClosed));
    assert_eq!(
        c.client()
            .try_late(&key(e, 93), &key(e, 2), &c.a, &2, &key(e, 92)),
        Err(Ok(Error::Duplicate))
    );
}

#[test]
fn adjust_never_applies_surplus_to_a_short_or_unknown_seat() {
    let c = Case::new(35);
    let e = &c.env;
    let rows = vec![
        e,
        c.payment(1, &c.a, Some(0), 14),
        c.payment(2, &c.a, Some(u64::MAX), 17),
        c.payment(3, &c.a, Some(19), 4),
    ];
    assert_eq!(c.adjust(&rows, &vec![e]), Ok(12));
    assert_eq!(c.balances(), (0, 12, 23, 0));
}

#[test]
fn adjust_rejects_unknown_repeated_unordered_routes_and_mixed_senders() {
    let c = Case::new(30);
    let e = &c.env;
    let mut rows = vec![
        e,
        c.payment(1, &c.a, Some(0), 12),
        c.payment(2, &c.b, Some(u64::MAX), 18),
    ];
    assert_eq!(c.adjust(&rows, &vec![e]), Err(Error::InvalidParty));
    rows.set(1, c.payment(2, &c.a, Some(u64::MAX), 18));
    for bad in [vec![e, 9u64], vec![e, 0u64, 0u64], vec![e, u64::MAX, 0u64]] {
        assert_eq!(c.adjust(&rows, &bad), Err(Error::InvalidProof));
        assert_eq!(c.balances(), (30, 0, 0, 0));
    }
    assert_eq!(c.adjust(&rows, &vec![e, 0u64, u64::MAX]), Ok(0));
    assert_eq!(c.balances(), (0, 0, 30, 0));
}

#[test]
fn adjust_requires_both_signers_on_the_exact_cancellation_list() {
    let c = Case::new(14);
    let e = &c.env;
    let rows = vec![e, c.payment(1, &c.a, Some(0), 14)];
    let canceled = vec![e, u64::MAX];
    let invoke = MockAuthInvoke {
        contract: &c.vault,
        fn_name: "adjust",
        args: (&key(e, 90), &key(e, 91), &rows, &key(e, 92), &canceled).into_val(e),
        sub_invokes: &[],
    };
    for only in [&c.shop, &c.reviewer] {
        e.mock_auths(&[MockAuth {
            address: only,
            invoke: &invoke,
        }]);
        assert!(c
            .client()
            .try_adjust(&key(e, 90), &key(e, 91), &rows, &key(e, 92), &canceled)
            .is_err());
    }
    e.mock_auths(&[
        MockAuth {
            address: &c.shop,
            invoke: &invoke,
        },
        MockAuth {
            address: &c.reviewer,
            invoke: &invoke,
        },
    ]);
    assert!(c
        .client()
        .try_adjust(&key(e, 90), &key(e, 91), &rows, &key(e, 92), &vec![e, 0u64])
        .is_err());
    e.mock_auths(&[
        MockAuth {
            address: &c.shop,
            invoke: &invoke,
        },
        MockAuth {
            address: &c.reviewer,
            invoke: &invoke,
        },
    ]);
    assert_eq!(c.adjust(&rows, &canceled), Ok(12));
    assert_eq!(c.balances(), (0, 12, 2, 0));
}

#[test]
fn merchant_refunds_only_the_kept_price_and_only_once() {
    let c = Case::new(32);
    let e = &c.env;
    let close = key(e, 93);
    let digest = key(e, 92);
    assert_eq!(
        c.client().try_cancel(&close, &0, &digest),
        Err(Ok(Error::NotClosed))
    );
    let rows = vec![
        e,
        c.payment(1, &c.a, Some(0), 14),
        c.payment(2, &c.a, Some(u64::MAX), 18),
    ];
    c.client()
        .adjust(&key(e, 90), &key(e, 91), &rows, &digest, &vec![e, u64::MAX]);
    assert_eq!(c.balances(), (0, 12, 20, 0));
    token::StellarAssetClient::new(e, &c.asset).mint(&c.vault, &5);
    assert!(c.client().try_cancel(&close, &0, &key(e, 1)).is_err());
    assert!(c.client().try_cancel(&close, &u64::MAX, &digest).is_err());
    assert!(c.client().try_cancel(&close, &1, &digest).is_err());
    assert_eq!(c.client().cancel(&close, &0, &digest), 12);
    let auth = e.auths();
    assert_eq!(auth.len(), 2);
    assert!(auth.iter().any(|(who, _)| who == &c.shop));
    assert!(auth.iter().any(|(who, _)| who == &c.reviewer));
    assert!(c.client().try_cancel(&key(e, 94), &0, &digest).is_err());
    assert_eq!(c.balances(), (5, 0, 32, 0));
}

#[test]
fn insufficient_shop_funds_do_not_consume_cancel_right_or_use_reserve() {
    let c = Case::new(16);
    let e = &c.env;
    let rows = vec![e, c.payment(1, &c.a, Some(0), 12)];
    c.client()
        .segregate(&key(e, 90), &key(e, 91), &rows, &key(e, 92), &4);
    let t = token::TokenClient::new(e, &c.asset);
    t.transfer(&c.shop, &c.b, &1);
    assert!(c.client().try_cancel(&key(e, 93), &0, &key(e, 92)).is_err());
    assert_eq!(c.balances(), (4, 11, 0, 1));
    t.transfer(&c.b, &c.shop, &1);
    assert_eq!(c.client().cancel(&key(e, 93), &0, &key(e, 92)), 12);
    assert_eq!(c.balances(), (4, 0, 12, 0));
}

#[test]
fn mixed_funding_on_one_seat_requires_manual_allocation() {
    let c = Case::new(12);
    let e = &c.env;
    let rows = vec![
        e,
        c.payment(1, &c.a, Some(0), 4),
        c.payment(2, &c.b, Some(0), 4),
        c.payment(3, &c.a, Some(0), 4),
    ];
    assert_eq!(c.close(&rows), Ok(12));
    assert!(c.client().try_cancel(&key(e, 93), &0, &key(e, 92)).is_err());
    assert_eq!(c.balances(), (0, 12, 0, 0));
}

#[test]
fn one_cart_one_authorization_exact_routes_and_one_close() {
    use soroban_sdk::testutils::MuxedAddress as _;
    let c = Case::new(0);
    let e = &c.env;
    let a = MuxedAddress::new(&c.vault, 0);
    let b = MuxedAddress::new(&c.vault, u64::MAX);
    let lines = vec![e, (a.clone(), 12i128), (b.clone(), 18i128)];
    let client = c.client();
    let mint = token::StellarAssetClient::new(e, &c.asset);
    mint.mint(&c.a, &29);
    assert!(client.try_buy(&c.a, &c.asset, &lines).is_err());
    assert_eq!(c.balances(), (0, 0, 29, 0));
    mint.mint(&c.a, &1);
    for wrong in [
        vec![e, (a.clone(), 12)],
        vec![e, (b.clone(), 12), (a.clone(), 18)],
        vec![e, (a.clone(), 13), (b.clone(), 17)],
        vec![
            e,
            (a.clone(), 12),
            (MuxedAddress::new(&c.shop, u64::MAX), 18),
        ],
        vec![e, (a.clone(), 12), (a.clone(), 18)],
    ] {
        assert!(client.try_buy(&c.a, &c.asset, &wrong).is_err());
    }
    assert!(client.try_buy(&c.a, &c.shop, &lines).is_err());
    client.buy(&c.a, &c.asset, &lines);
    let auth = e.auths();
    assert_eq!(auth.len(), 1);
    assert_eq!(auth[0].0, c.a);
    assert_eq!(auth[0].1.sub_invocations.len(), 2);
    assert_eq!(c.balances(), (30, 0, 0, 0));
    assert!(client.try_buy(&c.b, &c.asset, &lines).is_err());
    let mut rows = vec![
        e,
        c.payment(1, &c.a, Some(0), 12),
        c.payment(2, &c.a, Some(u64::MAX), 18),
    ];
    assert_eq!(c.close(&rows), Err(Error::InvalidProof));
    rows.set(1, c.payment(1, &c.b, Some(u64::MAX), 18));
    assert_eq!(c.close(&rows), Err(Error::InvalidProof));
    rows.set(1, c.payment(1, &c.a, Some(u64::MAX), 18));
    assert_eq!(c.close(&rows), Ok(30));
    assert_eq!(c.balances(), (0, 30, 0, 0));
}
