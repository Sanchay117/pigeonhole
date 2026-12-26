"""Exercise the provider with real test orders and synthetic settlement rows."""
import json
import subprocess

from django.test import TransactionTestCase
from django_scopes import scopes_disabled

from integration.bridge import ROOT, OrderPayment, checkout, update, payment_drafts, cancel_order


class CheckoutTest(TransactionTestCase):
    def test_two_seats_with_preflight_corrections_and_idempotent_import(self):
        with scopes_disabled():
            orders = checkout()

            def rehearse(**kwargs):
                output = subprocess.check_output(
                    ['node', '--import', 'tsx', 'scripts/rehearse-pretix.ts'], cwd=ROOT,
                    text=True, timeout=30, input=json.dumps(dict(orders=orders, **kwargs)))
                return json.loads(output)

            receipt = rehearse()
            update(receipt['rows'], receipt, True)
            ids = [int(o['id']) for o in orders]
            drafts = payment_drafts(receipt['vault'], receipt['treasury'], ids)
            swapped = [dict(drafts[0], address=drafts[1]['address']),
                       dict(drafts[1], address=drafts[0]['address'])]
            self.assertIn('Wrong seat', rehearse(drafts=swapped)['blocked'])
            self.assertIn('one transfer', rehearse(drafts=[dict(drafts[0], amount='24')])['blocked'])
            self.assertFalse(OrderPayment.objects.filter(pk__in=ids, state='confirmed').exists())
            result = rehearse(drafts=drafts)
            self.assertEqual((result['paid'], result['returned']), ('24', '0'))
            receipt['close'] = 'simulated-checkout-close'
            self.assertEqual(update(result['rows'], receipt, False), ['confirmed'] * 2)
            self.assertEqual(update(result['rows'], receipt, False), ['already confirmed'] * 2)
            self.assertEqual(OrderPayment.objects.filter(pk__in=ids, order__status='p').count(), 2)
            with self.assertRaisesRegex(ValueError, 'no longer payable'):
                payment_drafts(receipt['vault'], receipt['treasury'], ids)

    def test_fresh_cart_blocks_changed_instructions_and_cancellation(self):
        with scopes_disabled():
            rows = checkout()
            ids = [int(row['id']) for row in rows]
            receipt = {'vault': 'test-till', 'treasury': 'test-shop'}
            for row in rows:
                row['address'] = 'test-address-' + row['id']
            def read(selected=ids):
                return payment_drafts('test-till', 'test-shop', selected)
            with self.assertRaisesRegex(ValueError, 'no longer payable'):
                read()
            update(rows, receipt, True)
            self.assertEqual(read(), [dict(ref=r['ref'], amount=r['due'], address=r['address'])
                                       for r in rows])
            with self.assertRaisesRegex(ValueError, 'distinct'):
                read([ids[0], ids[0]])
            with self.assertRaisesRegex(ValueError, 'no longer payable'):
                payment_drafts('test-till', 'other-shop', ids)
            with self.assertRaisesRegex(ValueError, 'destination changed'):
                update([dict(rows[0], address=rows[1]['address'])], receipt, True)
            payment = OrderPayment.objects.get(pk=ids[1])
            cancel_order.run(payment.order_id, send_mail=False, try_auto_refund=False)
            with self.assertRaisesRegex(ValueError, 'no longer payable'):
                read()

    def test_closed_till_stops_requesting_payment(self):
        with scopes_disabled():
            rows = checkout()
            for row, state in zip(rows, ('Matched', 'Open')):
                row.update(address='test-address-' + row['id'], state=state)
            receipt = {'vault': 'test-till', 'treasury': 'test-shop', 'close': 'test-close'}
            self.assertEqual(update(rows, receipt, True), ['address shown', 'address shown'])
            self.assertEqual(update(rows, receipt, False), ['confirmed', 'hold for review'])
            self.assertEqual(update(rows, receipt, False), ['already confirmed', 'hold for review'])
            payment = OrderPayment.objects.get(pk=rows[1]['id'])
            provider = payment.payment_provider
            message = provider.payment_pending_render(None, payment)
            self.assertNotIn(rows[1]['address'], message)
            self.assertIn('Do not send payment', message)
            self.assertFalse(provider.payment_prepare(None, payment))
            self.assertEqual(payment.order.status, 'n')
            with self.assertRaisesRegex(ValueError, 'Order closed'):
                update(rows[1:], receipt, True)

    @scopes_disabled()
    def test_merchant_returns_before_and_after_import(self):
        from integration.bridge import refund_ready, import_refund
        for imported in (True, False):
            rows = checkout()
            for r in rows:
                r.update(address='route-' + r['id'], state='Matched')
            receipt = dict(close='verified-close', vault='test-vault', treasury='shop', rows=rows)
            update(rows, receipt, True)
            b = rows[1]['id']
            payment = OrderPayment.objects.get(pk=b)
            if imported:
                update(rows, receipt, False)
            with self.assertRaises(ValueError):
                refund_ready(b, 'test-vault', 'shop', 'verified-close')
            cancel_order.run(payment.order_id, send_mail=False, try_auto_refund=False)
            update(rows, receipt, False)
            self.assertTrue(refund_ready(b, 'test-vault', 'shop', 'verified-close')[0]['canceled'])
            receipt.update(cancellation=dict(route=b, amount='12', refund='merchant-tx'))
            with self.assertRaises(ValueError):
                import_refund(dict(receipt, cancellation=dict(receipt['cancellation'], amount='14')))
            self.assertEqual(import_refund(receipt), 'refunded')
            self.assertEqual(import_refund(receipt), 'already refunded')
            self.assertEqual(update(rows, receipt, False), ['already confirmed', 'canceled, refunded'])
            with self.assertRaises(ValueError):
                import_refund(dict(receipt, cancellation=dict(receipt['cancellation'], refund='other')))
            payment.refresh_from_db()
            self.assertEqual(payment.order.status, 'c')
            self.assertEqual(payment.state, 'refunded')
            self.assertEqual(payment.order.refunds.filter(state='done').count(), 1)
