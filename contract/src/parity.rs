//! Exercise the distributed Wasm with the same inputs and financial oracle
//! as the TypeScript planner and the two real pretix imports. The host
//! supplies signers and payment facts, not a simulated Horizon index.
use super::*;
use serde_json::Value;
use soroban_sdk::{
    testutils::{Address as _, MuxedAddress as _},
    vec,
};

const UNIT: i128 = 10_000_000;

#[test]
fn compiled_till_matches_nine_paired_imports() {
    let specs: Value =
        serde_json::from_str(include_str!("../../examples/settlement/cases.json")).unwrap();
    let oracle: Value =
        serde_json::from_str(include_str!("../../proof/settlement-atomic.json")).unwrap();
    let cases = specs.as_array().unwrap();
    assert_eq!(cases.len(), 9);
    for spec in cases {
        let w = &oracle["cases"][spec["id"].as_str().unwrap()]["W"];
        let dollars = |key: &str| i128::from(w[key].as_i64().unwrap()) * UNIT;
        let e = Env::default();
        let addr = || Address::generate(&e);
        let (shop, reviewer, buyer) = (addr(), addr(), addr());
        let asset = e.register_stellar_asset_contract_v2(addr()).address();
        let price = 12 * UNIT;
        let orders = vec![
            &e,
            (1u64, price, String::from_str(&e, "A")),
            (2u64, price, String::from_str(&e, "B")),
        ];
        let wasm: &[u8] = include_bytes!("../../public/pigeonhole.wasm");
        let vault = e.register(wasm, (&asset, &shop, &reviewer, &orders));
        let client = PigeonholeClient::new(&e, &vault);
        let token = token::TokenClient::new(&e, &asset);
        e.mock_all_auths();
        token::StellarAssetClient::new(&e, &asset).mint(&buyer, &dollars("received"));
        let id = |n| BytesN::from_array(&e, &[n; 32]);
        let mut payments = Vec::<Payment>::new(&e);
        let lines = vec![
            &e,
            (MuxedAddress::new(&vault, 1), price),
            (MuxedAddress::new(&vault, 2), price),
        ];
        client.buy(&buyer, &asset, &lines);
        assert_eq!(e.auths().len(), 1);
        assert_eq!(e.auths()[0].1.sub_invocations.len(), 2);
        assert_eq!(w["purchaseApprovals"], 1);
        for route in [1, 2] {
            payments.push_back((id(1), buyer.clone(), Some(route), price));
        }
        if let Some(n) = spec["extraA"].as_i64() {
            let amount = i128::from(n) * UNIT;
            token.transfer(&buyer, &vault, &amount);
            payments.push_back((id(3), buyer.clone(), Some(1), amount));
        }
        let mut canceled = Vec::new(&e);
        if spec["cancelB"] == "before" {
            canceled.push_back(2u64);
        }
        assert_eq!(w["states"][1] == "Canceled", !canceled.is_empty());
        let (upload, deploy, digest, close) = (id(51), id(52), id(53), id(54));
        let pair = |first: &Address| {
            let auths = e.auths();
            assert_eq!(auths.len(), 2);
            assert!(auths.iter().any(|a| a.0 == *first));
            assert!(auths.iter().any(|a| a.0 == reviewer));
        };
        let adjusted = !canceled.is_empty() || spec["extraA"].is_number();
        assert_eq!(w["exceptions"] == 1, adjusted);
        let paid = if adjusted {
            client.adjust(&upload, &deploy, &payments, &digest, &canceled)
        } else {
            client.close(&upload, &deploy, &payments, &digest)
        };
        pair(&shop);
        assert_eq!(paid, dollars("released"));
        assert_eq!(token.balance(&vault), 0);
        assert_eq!(token.balance(&shop), paid);
        if let Some(n) = spec["lateA"].as_i64() {
            let late = i128::from(n) * UNIT;
            token.transfer(&buyer, &vault, &late);
            assert_eq!(client.late(&close, &id(4), &buyer, &late, &digest), late);
            pair(&buyer);
            assert_eq!(w["payerReturns"], 1);
            assert_eq!(w["reviewReturns"], 1);
            assert!(client
                .try_late(&close, &id(4), &buyer, &late, &digest)
                .is_err());
        }
        assert_eq!(token.balance(&buyer), dollars("returned"));
        assert_eq!(token.balance(&vault), dollars("held"));
        let admitted = w["paid"].as_array().unwrap().len() as i128 * price;
        assert_eq!(paid - admitted, dollars("unresolved"));
        // Only after measuring the original cutoff can a returning organizer
        // authorize an additional transfer out of its own balance.
        if spec["cancelB"] == "after" {
            assert!(client
                .mock_auths(&[])
                .try_cancel(&close, &2, &digest)
                .is_err());
            e.mock_all_auths();
            assert_eq!(token.balance(&shop), paid);
            assert_eq!(client.cancel(&close, &2, &digest), price);
            pair(&shop);
            assert!(client.try_cancel(&close, &2, &digest).is_err());
        }
        assert_eq!(token.balance(&shop), admitted);
        assert_eq!(token.balance(&buyer), dollars("received") - admitted);
        assert_eq!(token.balance(&vault), 0);
    }
}
