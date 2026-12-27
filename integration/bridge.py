"""Local-only pretix checkout drill. Run from the repository root."""
import json
import os
import subprocess
import sys
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
os.environ.update(PRETIX_CONFIG_FILE=str(ROOT / 'integration/pretix.cfg'),
                  DATA_DIR=str(ROOT / '.local/pretix-data'), DJANGO_SETTINGS_MODULE='pretix.settings')
import django
django.setup()

from django.conf import settings
from django.db import transaction
from django.utils.timezone import now
from django_scopes import scopes_disabled
from pretix.base.models import OrderRefund, Organizer, Event, Order, OrderPayment, CartPosition
from pretix.base.services.orders import perform_order, cancel_order
from pretix_pigeonhole.payment import reference, eligible

settings.EMAIL_BACKEND = settings.EMAIL_CUSTOM_SMTP_BACKEND = 'django.core.mail.backends.locmem.EmailBackend'


def create_orders(plugin, method, slug, prices=('12', '12')):
    org = Organizer.objects.create(name='Print lab', slug='lab-' + uuid4().hex[:12],
                                   plugins=plugin if method == 'banktransfer' else '')
    event = Event.objects.create(organizer=org, name='Print night', slug=slug,
                                 date_from=now() + timedelta(days=14), currency='USD', testmode=True,
                                 plugins=plugin)
    provider = event.get_payment_providers()[method]
    provider.settings.set('_enabled', True)
    assert provider.is_enabled and provider.checkout_prepare(None, {})
    quota = event.quotas.create(name='Room', size=12)
    results, items = [], {}
    for price in prices:
        amount = Decimal(price)
        if amount not in items:
            items[amount] = event.items.create(name='Workshop', default_price=amount, admission=True)
            quota.items.add(items[amount])
        item = items[amount]
        cart = CartPosition.objects.create(event=event, item=item, price=amount, cart_id=uuid4().hex,
                                           expires=now()+timedelta(minutes=20))
        response = perform_order.run(event, [{'provider':method,'info_data':{}}], [cart.pk],
                                     locale='en', shown_total=amount, cart_id=cart.cart_id)
        results.append(Order.objects.get(pk=response['order_id']))
    return results


def checkout(prices=('12','12')):
    results = []
    for order in create_orders('pretix_pigeonhole', 'pigeonhole', 'print-night', prices):
        payment = order.payments.get()
        if not payment.info_data:
            payment.payment_provider.execute_payment(None, payment)
        assert payment.info_data['ref'] == reference(payment) and order.status == 'n'
        results.append({'ref':reference(payment), 'id':str(payment.pk), 'due':str(payment.amount)})
    return results


def checkout_group(count):
    # pretix opens a durable transaction per order. Publish the group only after all succeed.
    if not 2 <= count <= 5:
        raise ValueError('Choose two to five concurrent buyers')
    orders = checkout(['12'] * (2 * count))
    return [orders[i:i + 2] for i in range(0, len(orders), 2)]


def ledger(action, identifier):
    # Only accept the local verifier's output, never a caller-provided payment status.
    output = subprocess.check_output(
        ['node', '--import', 'tsx', 'scripts/pretix-record.ts', action, identifier],
        cwd=ROOT, timeout=100, text=True)
    return json.loads(output)


@transaction.atomic
def update(rows, receipt, opening):
    result = []
    for row in sorted(rows, key=lambda r: int(r['id'])):
        payment = OrderPayment.objects.select_for_update().get(pk=int(row['id']), provider='pigeonhole')
        order = Order.objects.select_for_update().get(pk=payment.order_id)
        payment.order = order
        info = payment.info_data
        if (not order.event.testmode or not order.testmode or order.event.currency != 'USD' or
                reference(payment) != row['ref'] or info.get('ref') != row['ref'] or
                payment.amount != Decimal(row['due'])):
            raise ValueError('Wrong order commitment or amount')
        if opening:
            if not eligible(payment) or info.get('vault') not in (None, receipt['vault']):
                raise ValueError('Order closed or already assigned')
            if info.get('vault') and (info.get('address'), info.get('treasury')) != (
                    row['address'], receipt['treasury']):
                raise ValueError('Checkout destination changed')
            info.update(vault=receipt['vault'], treasury=receipt['treasury'], address=row['address'])
            payment.info_data = info
            payment.save(update_fields=['info'])
            rendered = payment.payment_provider.payment_pending_render(None, payment)
            if row['address'] not in rendered:
                raise ValueError('Missing checkout address')
            result.append('address shown')
            continue
        if (receipt['vault'], receipt['treasury'], row['address']) != (
                info.get('vault'), info.get('treasury'), info.get('address')):
            raise ValueError('Till mismatch')
        if order.status == 'c' and info.get('merchant_refund'):
            result.append('canceled, refunded')
            continue
        if order.status == 'c':
            result.append('canceled, excluded at close' if row['state'] == 'Canceled'
                          else 'canceled, hold for review')
        elif info.get('close') == receipt['close'] and payment.state == 'confirmed':
            result.append('already confirmed')
            continue
        elif row['state'] != 'Matched' or not eligible(payment):
            result.append('hold for review')
        else:
            payment.info_data = dict(info, close=receipt['close'])
            payment.confirm(send_mail=False, generate_invoice=False)
            order.refresh_from_db()
            if order.status != 'p':
                raise ValueError('Order did not become paid')
            result.append('confirmed')
            continue
        # A held order can still be pending in pretix after its one-use till closes.
        if not info.get('held_at_close'):
            payment.info_data = dict(info, held_at_close=receipt['close'])
            payment.save(update_fields=['info'])
    return result


@transaction.atomic
def payment_drafts(vault, treasury, ids, *, settling=False):
    """Read fresh payment instructions for a single local test checkout."""
    if not 2 <= len(ids) <= 20 or len(set(ids)) != len(ids):
        raise ValueError('Select distinct payment IDs')
    drafts = []
    events = set()
    total = Decimal('0')
    for identifier in ids:
        payment = OrderPayment.objects.select_for_update().get(pk=identifier, provider='pigeonhole')
        payment.order = Order.objects.select_for_update().get(pk=payment.order_id)
        events.add(payment.order.event_id)
        info = payment.info_data or {}
        order = payment.order
        canceled = (settling and order.status == 'c' and order.testmode and order.event.testmode
                    and order.event.currency == 'USD' and 0 < payment.amount == order.total <= 90
                    and not info.get('held_at_close') and not info.get('close')
                    and payment.state in ('created', 'pending', 'canceled') and not order.refunds.exists()
                    and not order.payments.exclude(pk=payment.pk).exclude(state__in=('canceled', 'failed')).exists())
        if (not payment.payment_provider.is_enabled or not (canceled or eligible(payment)) or
                info.get('ref') != reference(payment) or info.get('vault') != vault or
                info.get('treasury') != treasury or not info.get('address')):
            raise ValueError('Checkout is no longer payable. Review all selected orders.')
        total += payment.amount
        drafts.append(dict(ref=info['ref'], amount=str(payment.amount), address=info['address']))
        if canceled:
            drafts[-1]['canceled'] = True
    if len(events) != 1 or total > 90:
        raise ValueError('Expected one event and a total of at most 90 test USDC')
    return drafts


def inspect_orders(ids, enrollment=False):
    if not 2 <= len(ids) <= 20 or len(set(ids)) != len(ids):
        raise ValueError('Expected distinct local order IDs')
    result = []
    for pk in ids:
        payment = OrderPayment.objects.get(pk=int(pk), provider='pigeonhole')
        order = payment.order
        if (not order.testmode or not order.event.testmode or
                not order.event.organizer.slug.startswith('lab-') or
                payment.info_data.get('ref') != reference(payment)):
            raise ValueError('Expected a bound test order')
        if enrollment:
            if not eligible(payment) or payment.info_data.get('vault'):
                raise ValueError('Expected an unassigned open order')
            result.append(dict(ref=reference(payment), amount=format(payment.amount, 'f').rstrip('0').rstrip('.'),
                               address=payment.info_data.get('address', '')))
        else:
            status = {'p': 'paid', 'n': 'pending', 'c': 'canceled'}.get(order.status, 'other')
            result.append(dict(route=str(pk), status=status, payment=payment.state,
                               confirmations=order.payments.filter(state='confirmed').count()))
    return result


def refund_payment(route, vault, treasury, close):
    payment = OrderPayment.objects.select_for_update().get(pk=int(route), provider='pigeonhole')
    order = Order.objects.select_for_update().get(pk=payment.order_id)
    payment.order = order
    info = payment.info_data or {}
    if (not order.testmode or not order.event.testmode or order.event.currency != 'USD'
            or not order.event.organizer.slug.startswith('lab-') or order.status != 'c'
            or not payment.payment_provider.is_enabled or not 0 < payment.amount == order.total <= 90
            or not close or (info.get('close') or info.get('held_at_close')) != close
            or info.get('vault') != vault or info.get('treasury') != treasury
            or not info.get('address') or reference(payment) != info.get('ref')
            or order.payments.exclude(pk=payment.pk).exclude(state__in=('canceled','failed')).exists()):
        raise ValueError('Expected a canceled order bound to this settlement')
    return payment


@transaction.atomic
def refund_ready(route, vault, treasury, close):
    p = refund_payment(route, vault, treasury, close)
    if p.info_data.get('merchant_refund') or p.order.refunds.exists() or p.state not in ('confirmed', 'canceled'):
        raise ValueError('Refund already recorded or requires review')
    return [dict(ref=reference(p), amount=str(p.amount), address=p.info_data['address'], canceled=True)]


@transaction.atomic
def import_refund(receipt):
    c = receipt['cancellation']
    p = refund_payment(c['route'], receipt['vault'], receipt['treasury'], receipt['close'])
    row = next(r for r in receipt['rows'] if r['id'] == c['route'])
    info = p.info_data
    if (row['state'] != 'Matched' or row['ref'] != reference(p) or row['address'] != info['address']
            or Decimal(row['due']) != p.amount or Decimal(c['amount']) != p.amount):
        raise ValueError('Wrong canceled seat or amount')
    if info.get('merchant_refund') == c['refund'] and p.order.refunds.filter(
            payment=p, state='done', amount=p.amount, provider='pigeonhole').count() == 1:
        return 'already refunded'
    refund_ready(c['route'], receipt['vault'], receipt['treasury'], receipt['close'])
    refund = OrderRefund(order=p.order, payment=p, source='external', amount=p.amount,
                         provider=p.provider, local_id=1, state='created')
    refund.info_data = dict(close=receipt['close'], transaction=c['refund'])
    refund.done()
    p.info_data = dict(info, merchant_refund=c['refund'])
    p.save(update_fields=['info'])
    return 'refunded'


def main():
    if sys.argv[1] == 'bindings':
        # Only public commitments and aggregate state leave this test shop.
        from django.db import connection
        with connection.cursor() as cur:
            cur.execute('PRAGMA query_only = ON')
        rows = inspect_orders(sys.argv[2:])
        for row in rows:
            payment = OrderPayment.objects.get(pk=int(row['route']), provider='pigeonhole')
            info = payment.info_data
            row.update(ref=reference(payment), due=str(payment.amount), close=info.get('close'),
                       address=info['address'], treasury=info['treasury'])
        return rows
    if sys.argv[1] in ('states', 'enroll'):
        return inspect_orders(sys.argv[2:], sys.argv[1] == 'enroll')
    if sys.argv[1]=='group':
        return checkout_group(int(sys.argv[2]))
    if sys.argv[1]=='checkout':
        return checkout()
    if sys.argv[1] in ('drafts', 'settlement'):
        return payment_drafts(sys.argv[2], sys.argv[3], [int(i) for i in sys.argv[4:]],
                              settling=sys.argv[1] == 'settlement')
    if sys.argv[1] == 'refund-ready':
        return refund_ready(*sys.argv[2:])
    if sys.argv[1] == 'refund-sync':
        receipt = ledger('sync', sys.argv[2])
        if (receipt.get('cancellation') or {}).get('refund') != sys.argv[2]:
            raise ValueError('Expected a verified merchant refund')
        return import_refund(receipt)
    if sys.argv[1] in ('attach', 'sync'):
        opening = sys.argv[1]=='attach'
        receipt = ledger(sys.argv[1], sys.argv[2])
        if opening and receipt['treasury'] != sys.argv[3]:
            raise ValueError('Treasury mismatch')
        return update(receipt['rows'], receipt, opening)
    if sys.argv[1]=='cancel-test':
        p = OrderPayment.objects.get(pk=int(sys.argv[2]), provider='pigeonhole')
        confirmed = (p.state == 'confirmed' and p.order.status == 'p' and p.order.testmode
                     and p.order.event.testmode and p.info_data.get('close') and not p.order.refunds.exists())
        if not (eligible(p) or confirmed) or p.info_data.get('vault') != sys.argv[3] or not p.order.event.organizer.slug.startswith('lab-'):
            raise ValueError('Expected a pending local test checkout')
        cancel_order.run(p.order.pk,send_mail=False,try_auto_refund=False)
        p.order.refresh_from_db()
        if p.order.status != 'c':
            raise ValueError('Cancellation failed')
        return 'canceled'
    raise ValueError('Unknown action')


if __name__=='__main__':
    with scopes_disabled():
        print(json.dumps(main()))
