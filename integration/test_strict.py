"""Exercise the review gate against real test orders, then simulate settlement."""
import json
import os
import subprocess

from django.test import TransactionTestCase
from django_scopes import scopes_disabled
from integration.bridge import (ROOT, OrderPayment, checkout, inspect_orders, payment_drafts, update)
from integration.test_comparison import ImportHarness


def preflight(cases, current):
    return json.loads(subprocess.check_output(
        ['node', '--import', 'tsx', 'scripts/strict-trial.ts', *(['--current'] if current else [])], input=json.dumps(cases),
        cwd=ROOT, text=True, timeout=90))


class StrictTrial(ImportHarness, TransactionTestCase):
    def test_review_and_resolution(self):
        self.exercise(False)

    def test_current_imports(self):
        self.exercise(True)

    @scopes_disabled()
    def exercise(self, current):
        specs = json.loads((ROOT/'examples/checkout-trial.json').read_text())
        cases = []
        for key, _, _, _ in specs:
            rows = checkout()
            ids = [row['id'] for row in rows]
            cases.append(dict(id=key+'-routed', invoices=rows, initial=inspect_orders(ids, True)))
        for case, plan in zip(cases, preflight(cases, current), strict=True):
            rows = case['invoices']
            for row, address in zip(rows, plan['addresses'], strict=True):
                row['address'] = address
            self.assertEqual(update(rows, plan, True), ['address shown']*2)
            case['drafts'] = payment_drafts(plan['vault'], plan['treasury'], [r['id'] for r in rows])
            case['receipt'] = dict(vault=plan['vault'], treasury=plan['treasury'], close='simulated-close')
        result = {}
        for case, outcome, spec in zip(cases, preflight(cases, current), specs, strict=True):
            rows = case['invoices']
            orders = {}
            for label, row, state in zip('AB', rows, outcome['states'], strict=True):
                orders[label] = OrderPayment.objects.get(pk=row['id']).order
                row['state'] = state
            self.assertEqual(self.paid(orders), [])
            if spec[3] == 'cancel':
                self.cancel(orders, {'canceled': ['A']})  # after close, before import
            decisions = update(rows, case['receipt'], False)
            paid = self.paid(orders)
            self.assertNotIn('confirmed', update(rows, case['receipt'], False))
            self.assertEqual(self.paid(orders), paid)
            result[case['id']] = dict(**outcome, paid=paid, decisions=decisions)
        path = ROOT/'proof'/('current-trial.json' if current else 'strict-trial.json')
        if current:
            self.assertEqual(sum(len(r['paid']) for r in result.values()), 28)
            self.assertEqual(sum(r['received']-r['returned']-12*len(r['paid']) for r in result.values()), 12)
            self.assertNotIn('A', result['cancel-routed']['paid'])
        if os.environ.get('PIGEONHOLE_STRICT_CAPTURE') == '1':
            path.write_text(json.dumps(result, indent=2)+'\n')
        else:
            self.assertEqual(result, json.loads(path.read_text()))
