"""Compare two settlement policies on exactly the same temporary test orders."""
import hashlib
import json
import os
import subprocess
from time import perf_counter_ns

from django.db import transaction
from django.test import TransactionTestCase
from django_scopes import scopes_disabled
from pretix import __version__
from integration.bridge import ROOT, OrderPayment, checkout, inspect_orders, payment_drafts, update
from integration.test_comparison import ImportHarness
from integration.bridge import import_refund, refund_ready


def elapsed(start):
    return round((perf_counter_ns() - start) / 1e6, 3)


class SettlementTest(ImportHarness, TransactionTestCase):
    def exchange(self, **values):
        self.lab.stdin.write(json.dumps(values) + '\n')
        self.lab.stdin.flush()
        return json.loads(self.lab.stdout.readline())

    def exercise(self, spec, arm, plan, rows):
        ids = [r['id'] for r in rows]
        orders = {k: OrderPayment.objects.get(pk=r['id']).order for k, r in zip('AB', rows, strict=True)}
        start = perf_counter_ns()
        rows = [dict(r, address=a) for r, a in zip(rows, plan['addresses'], strict=True)]
        self.assertEqual(update(rows, plan, True), ['address shown']*2)
        def read():
            return payment_drafts(plan['vault'], plan['treasury'], ids)
        first = read()
        if spec.get('cancelB') == 'before':
            self.cancel(orders, {'canceled': ['B']})
            with self.assertRaisesRegex(ValueError, 'no longer payable'):
                read()
            drafts = payment_drafts(plan['vault'], plan['treasury'], ids, settling=True)
            self.assertEqual(drafts, [first[0], dict(first[1], canceled=True)])
        else:
            drafts = read()
        result = self.exchange(arm=arm, first=first, drafts=drafts)
        self.assertEqual(result['erased'], 2 if spec.get('erase') else 0)
        if spec.get('cancelB') == 'after':
            self.cancel(orders, {'canceled': ['B']})
        plan['close'] = result.pop('close')
        for row, state in zip(rows, result['states'], strict=True):
            row['state'] = state
        self.assertFalse(self.paid(orders))
        def apply():
            if plan['close']:
                return update(rows, plan, False)
            # Never synthesize a close when the real order read refused one.
            self.assertEqual([r['confirmations'] for r in inspect_orders(ids)], [0, 0])
            return ['no close']*2
        importing = perf_counter_ns()
        result['import'] = apply()
        timing = dict(firstImportMs=elapsed(importing), throughImportMs=elapsed(start))
        paid = self.paid(orders)
        before = inspect_orders(ids)
        repeating = perf_counter_ns()
        result['repeat'] = apply()
        timing['repeatImportMs'] = elapsed(repeating)
        after = inspect_orders(ids)
        self.assertEqual(before, after)
        self.assertEqual(self.paid(orders), paid)
        self.assertNotIn('confirmed', result['repeat'])
        active = ['A'] if spec.get('cancelB') else ['A', 'B']
        canceled_payout = 12 if spec.get('cancelB') == 'after' else 0
        result.update(paid=paid, active=active, canceledPayout=canceled_payout,
                      wrong=len(set(paid)-set(active)),
                      duplicates=sum(max(0, r['confirmations']-1) for r in after),
                      rebook=sum(k in active and state in ('Excess', 'Returned') for k, state in
                                 zip('AB', result['states'], strict=True)),
                      unresolved=result['held'] + canceled_payout)
        self.assertEqual(result['wrong'] + result['duplicates'], 0)
        self.assertEqual([r['confirmations'] for r in after], [int(k in paid) for k in 'AB'])
        self.assertEqual(result['received'], 24 + spec.get('extraA', 0) + spec.get('lateA', 0))
        self.assertEqual(result['released'], 12*len(paid) + canceled_payout)
        self.assertEqual(result['received'], 12*len(paid) + result['returned'] + result['unresolved'])
        # Preserve the historical cutoff above. Extend the three post-close
        # cases once the organizer is back, including a canceled, unpaid ticket.
        if arm == 'W' and canceled_payout:
            b = rows[1]['id']
            check = refund_ready(b, plan['vault'], plan['treasury'], plan['close'])
            self.assertEqual(check[0]['address'], rows[1]['address'])
            refund = dict(plan, rows=rows, cancellation=dict(route=b, amount='12', refund='simulated-return'))
            self.assertEqual(import_refund(refund), 'refunded')
            self.assertEqual(import_refund(refund), 'already refunded')
            self.assertEqual(apply(), ['already confirmed', 'canceled, refunded'])
            self.assertEqual(self.paid(orders), ['A'])
            self.assertEqual(orders['B'].refunds.filter(state='done').count(), 1)
        return result, timing

    @scopes_disabled()
    def test_paired_settlement(self):
        source = (ROOT/'examples/settlement/cases.json').read_bytes()
        cases, times = {}, {}
        with subprocess.Popen(['node', '--import', 'tsx', 'scripts/settlement-lab.ts'],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=ROOT,
                              text=True) as self.lab:
            try:
                for n, spec in enumerate(json.loads(source)):
                    name = spec['id']
                    start = perf_counter_ns()
                    rows = checkout()
                    order_ms = elapsed(start)
                    initial = inspect_orders([r['id'] for r in rows], True)
                    setup = perf_counter_ns()
                    plans = self.exchange(id=name, rows=rows, initial=initial)
                    times[name] = dict(ordersMs=order_ms, sharedSetupMs=elapsed(setup))
                    cases[name] = {}
                    for arm in ('WM' if n%2 else 'MW'):
                        with transaction.atomic():
                            cases[name][arm], times[name][arm] = self.exercise(spec, arm, plans[arm], rows)
                            transaction.set_rollback(True)
                        self.assertEqual(inspect_orders([r['id'] for r in rows], True), initial)
                # Separate warm repetitions of the clean case. Keep the nine
                # original paired observations and their timings untouched.
                clean = {'id': 'clean'}
                repeats = []
                for n in range(6):
                    start = perf_counter_ns()
                    rows = checkout()
                    order_ms = elapsed(start)
                    initial = inspect_orders([r['id'] for r in rows], True)
                    setup = perf_counter_ns()
                    plans = self.exchange(id='clean', rows=rows, initial=initial)
                    run = dict(ordersMs=order_ms, sharedSetupMs=elapsed(setup))
                    for arm in ('WM' if n%2 else 'MW'):
                        with transaction.atomic():
                            result, run[arm] = self.exercise(clean, arm, plans[arm], rows)
                            self.assertEqual(result, cases['clean'][arm])
                            transaction.set_rollback(True)
                    repeats.append(run)
            finally:
                self.lab.stdin.close()
        self.assertEqual(self.lab.returncode, 0)
        report = dict(pretix=__version__, sha256=hashlib.sha256(source).hexdigest(), cases=cases)
        previous = json.loads((ROOT/'proof/settlement.json').read_text())
        self.assertEqual(report['sha256'], previous['sha256'])
        for name, arms in cases.items():
            self.assertEqual(arms['M'], previous['cases'][name]['M'])
            self.assertEqual(arms['W']['paid'], arms['W']['active'])
            self.assertEqual(arms['W']['held'] + arms['W']['rebook'], 0)
        prior = json.loads((ROOT/'proof/settlement-adjusted.json').read_text())
        for name, arms in cases.items():
            self.assertEqual(arms['W'], dict(prior['cases'][name]['W'], purchaseApprovals=1))
        path = ROOT/'proof/settlement-atomic.json'
        if os.environ.get('PIGEONHOLE_SETTLEMENT_CAPTURE') == '1':
            path.write_text(json.dumps(dict(**report, times=times), indent=2)+'\n')
        else:
            saved = json.loads(path.read_text())
            self.assertEqual(saved.pop('times').keys(), times.keys())
            self.assertEqual(report, saved)
        extra = ROOT/'proof/atomic-repeat.json'
        if os.environ.get('PIGEONHOLE_REPEAT_CAPTURE') == '1':
            extra.write_text(json.dumps(repeats, indent=2)+'\n')
        else:
            self.assertEqual(len(repeats), len(json.loads(extra.read_text())))
