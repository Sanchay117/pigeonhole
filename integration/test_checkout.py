"""Exercise the provider with real test orders and synthetic settlement rows."""
from django.test import TransactionTestCase
from django_scopes import scopes_disabled

from integration.bridge import OrderPayment, checkout, update, payment_drafts, cancel_order


class CheckoutTest(TransactionTestCase):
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
