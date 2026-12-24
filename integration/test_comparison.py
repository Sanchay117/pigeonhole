"""Run two independent pretix checkouts per synthetic case in Django's test DB."""
import json
import os
import subprocess
from time import perf_counter_ns

from django.test import TransactionTestCase
from django_scopes import scopes_disabled
from pretix import __version__
from pretix.base.models import Order
from pretix.base.services.orders import cancel_order
from pretix.plugins.banktransfer.models import BankImportJob
from pretix.plugins.banktransfer.tasks import process_banktransfers

from integration.bridge import ROOT, OrderPayment, checkout, create_orders, update


class ImportHarness:
    def measure(self, action):
        start = perf_counter_ns()
        result = action()
        if hasattr(self, 'samples'):
            self.samples.append(round((perf_counter_ns() - start) / 1_000_000, 3))
        return result

    def cancel(self, orders, batch):
        for key in batch['canceled']:
            cancel_order.run(orders[key].pk, send_mail=False, try_auto_refund=False)

    def paid(self, orders):
        result = []
        for key, order in orders.items():
            order.refresh_from_db()
            if order.status == Order.STATUS_PAID:
                result.append(key)
        return result

    def bank(self, batch):
        placed = create_orders('pretix.plugins.banktransfer', 'banktransfer', 'ink')
        orders = {}
        for spec, order in zip(self.specs, placed, strict=True):
            self.assertEqual(order.total, spec['due'])
            # Fix test codes before import so each run sees the literal fixture text.
            order.code = spec['code']
            order.save(update_fields=['code'])
            orders[spec['key']] = order
        self.cancel(orders, batch)
        event = placed[0].event
        rows = [dict(amount=str(p['amount']), reference=p['reference'], payer=p['sender'],
                     date=f'2026-12-{i:02}', external_id=f'{batch["id"]}-{i}')
                for i, p in enumerate(batch['payments'], 1)]

        def run():
            job = BankImportJob.objects.create(event=event, organizer=event.organizer, currency='USD')
            process_banktransfers.run(job.pk, rows)
            job.refresh_from_db()
            self.assertEqual(job.state, BankImportJob.STATE_COMPLETED)
            return list(job.transactions.order_by('pk').values_list('state', flat=True))

        states = self.measure(run)
        self.assertEqual(len(states), len(rows))
        paid = self.paid(orders)
        self.assertEqual(self.measure(run), [])
        self.assertEqual(self.paid(orders), paid)
        return dict(paid=paid, transactions=states)

    def routed(self, batch):
        rows = checkout()
        orders = {}
        for spec, row, state in zip(self.specs, rows, batch['settlement']['states'], strict=True):
            payment = OrderPayment.objects.get(pk=row['id'])
            self.assertEqual(payment.amount, spec['due'])
            orders[spec['key']] = payment.order
            # Each checkout gets fresh private identities. Bind A and B by slot.
            row.update(address='simulated-route-' + spec['route'], state=state)
        receipt = dict(vault='simulated-till', treasury='simulated-shop', close='simulated-close')
        self.assertEqual(update(rows, receipt, True), ['address shown'] * len(rows))
        self.cancel(orders, batch)
        decisions = self.measure(lambda: update(rows, receipt, False))
        paid = self.paid(orders)
        self.assertNotIn('confirmed', self.measure(lambda: update(rows, receipt, False)))
        self.assertEqual(self.paid(orders), paid)
        return dict(paid=paid, decisions=decisions)


class ComparisonTest(ImportHarness, TransactionTestCase):
    def test_same_orders_and_payments(self):
        source = json.loads(subprocess.check_output([
            'node', '--import', 'tsx', '--input-type=module', '-e',
            "import {inputs} from './lib/comparison-input.ts'; console.log(JSON.stringify(inputs()))"
        ], cwd=ROOT))
        self.specs = source['orders']
        observations = {}
        with scopes_disabled():
            for batch in source['batches']:
                observations[batch['id']] = dict(bank=self.bank(batch), routed=self.routed(batch))
        result = dict(pretix=__version__, digest=source['digest'], observations=observations)
        path = ROOT / 'proof' / 'comparison-pretix.json'
        if os.environ.get('PIGEONHOLE_CAPTURE') == '1':
            path.write_text(json.dumps(result, indent=2) + '\n')
        else:
            self.assertEqual(result, json.loads(path.read_text()))
