"""Replay a browser exercise only against new orders in the Django test database."""
import json
import os
from pathlib import Path
import subprocess

from django.test import TransactionTestCase
from django_scopes import scopes_disabled

from integration.bridge import ROOT, OrderPayment, checkout, update, cancel_order, import_refund


def plan(**data):
    result = subprocess.check_output(
        ['node', '--import', 'tsx', 'scripts/sandbox.ts'], cwd=ROOT,
        input=json.dumps(data), text=True, timeout=30)
    return json.loads(result)


class SandboxTest(TransactionTestCase):
    @scopes_disabled()
    def test_replay(self):
        path = os.environ.get('PH_EXERCISE')
        if path:
            self.assertLess(Path(path).stat().st_size, 65536)
            trials = [plan(sale=json.loads(Path(path).read_text()))]
        else:
            trials = [
                plan(prices=['12', '12'], actions=['cancel B', 'settle', 'import', 'import']),
                plan(prices=['14.25', '10'], actions=['lose response', 'recover', 'settle',
                     'import', 'cancel A', 'refund', 'refund', 'import']),
                plan(prices=['4', '8'], actions=['settle', 'cancel B', 'refund']),
            ]
        for trial in trials:
            orders = checkout(trial['prices'])
            result = plan(orders=orders, sale=trial['sale'])
            rows = sorted(result['rows'], key=lambda r: int(r['id']))
            update(rows, result, True)
            payments = [OrderPayment.objects.get(pk=o['id']) for o in orders]
            def apply():
                return update(rows, result, False)

            for action in result['actions']:
                if action in ('cancel A', 'cancel B'):
                    canceled = result['canceled']
                    cancel_order.run(payments[canceled].order_id, send_mail=False, try_auto_refund=False)
                elif action == 'import':
                    apply()
                elif action == 'refund':
                    apply()
                    result['cancellation'] = dict(route=orders[canceled]['id'],
                                                  amount=orders[canceled]['due'], refund='practice')
                    self.assertIn(import_refund(result), ['refunded', 'already refunded'])
            apply()
            self.assertNotIn('confirmed', apply())
            for i, payment in enumerate(payments):
                order = payment.order
                order.refresh_from_db()
                self.assertEqual(order.status, 'c' if i == result['canceled'] else 'p')
                self.assertEqual(order.refunds.filter(state='done').count(),
                                 int(i == result['canceled'] and result['refunded']))
                self.assertLessEqual(order.payments.filter(state='confirmed').count(), 1)

    @scopes_disabled()
    def test_five_buyers_same_event_reject_crossed_imports(self):
        from integration.bridge import checkout_group
        group = checkout_group(5)
        payments = [OrderPayment.objects.get(pk=row['id']) for pair in group for row in pair]
        self.assertEqual(len({p.order.event_id for p in payments}), 1)
        self.assertEqual(len({p.pk for p in payments}), 10)
        carts = [plan(prices=['12', '12'], actions=['settle', 'import'], orders=pair)
                 for pair in group]
        for receipt in carts:
            update(receipt['rows'], receipt, True)
        with self.assertRaisesRegex(ValueError, 'Till mismatch'):
            update(carts[1]['rows'], carts[0], False)
        for receipt in reversed(carts):
            self.assertEqual(update(receipt['rows'], receipt, False), ['confirmed']*2)
        for receipt in carts:
            self.assertEqual(update(receipt['rows'], receipt, False), ['already confirmed']*2)
        self.assertEqual(sum(p.order.payments.filter(state='confirmed').count() for p in payments), 10)
