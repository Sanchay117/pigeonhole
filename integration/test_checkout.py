"""Exercise the provider with real test orders and synthetic settlement rows."""
from django.test import TransactionTestCase
from django_scopes import scopes_disabled

from integration.bridge import OrderPayment, checkout, update


class CheckoutTest(TransactionTestCase):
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
