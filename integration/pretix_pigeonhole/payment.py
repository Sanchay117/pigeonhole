import base64
import hashlib
import json

from django.dispatch import receiver
from django.utils.html import format_html
from django.utils.timezone import now
from pretix.base.payment import BasePaymentProvider, PaymentException
from pretix.base.signals import register_payment_providers

USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'


def reference(payment):
    order = payment.order
    if not order.secret or len(order.secret) < 16:
        raise PaymentException('Order has no private binding')
    data = ['pigeonhole/pretix/v1', USDC, order.event.slug, order.code, order.secret,
            str(payment.pk), str(int(payment.amount * 10_000_000))]
    digest = hashlib.sha256(json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()).digest()
    return 'PH-' + base64.urlsafe_b64encode(digest).decode().rstrip('=')


def eligible(payment):
    order = payment.order
    return (order.testmode and order.event.testmode and order.event.currency == 'USD'
            and not (payment.info_data or {}).get('held_at_close')
            and order.status == 'n' and order.expires > now()
            and not order.require_approval and not order.valid_if_pending
            and payment.provider == 'pigeonhole' and payment.state in ('created', 'pending')
            and 0 < payment.amount == order.total == order.pending_sum <= 90
            and not order.refunds.exists()
            and not order.payments.exclude(pk=payment.pk).exclude(state__in=('canceled', 'failed')).exists())


class Pigeonhole(BasePaymentProvider):
    identifier = 'pigeonhole'
    verbose_name = 'Pigeonhole (Stellar testnet)'
    public_name = 'Test USDC on Stellar'
    execute_payment_needs_user = False

    @property
    def is_enabled(self):
        return self.event.testmode and self.event.currency == 'USD' and super().is_enabled

    def is_allowed(self, request, total=None):
        return bool(self.is_enabled and total and 0 < total <= 90 and super().is_allowed(request, total))

    def payment_form_render(self, request, total=None, order=None):
        return 'Test orders only. Each test dollar is one test USDC. Your payment address appears after the organizer opens the till.'

    def checkout_prepare(self, request, cart):
        return self.is_enabled

    def payment_prepare(self, request, payment):
        return self.is_enabled and eligible(payment)

    def payment_is_valid_session(self, request):
        return self.is_enabled

    def checkout_confirm_render(self, request, order=None, info_data=None):
        return self.payment_form_render(request)

    def execute_payment(self, request, payment):
        if not self.is_enabled or not eligible(payment):
            raise PaymentException('Use a pending, full-price USD test order')
        if not payment.info_data:
            payment.info_data = {'ref': reference(payment)}
            payment.save(update_fields=['info'])

    def payment_pending_render(self, request, payment):
        if (payment.info_data or {}).get('held_at_close'):
            return 'This till is closed. Do not send payment. Contact the organizer.'
        if not self.is_enabled or not eligible(payment):
            return 'Order unavailable. Do not send payment.'
        info = payment.info_data
        if not info.get('address') or info.get('ref') != reference(payment):
            return 'Waiting for the organizer to open this test till. Do not send payment yet.'
        return format_html('<p>Stellar testnet only. Send {} test USDC using a direct SAC transfer.</p>'
                           '<p>Test asset contract <code>{}</code></p><p>Invoice address <code>{}</code></p>',
                           payment.amount, USDC, info['address'])


@receiver(register_payment_providers, dispatch_uid='pigeonhole.register')
def register(sender, **kwargs):
    return Pigeonhole
