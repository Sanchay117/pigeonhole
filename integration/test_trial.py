"""Paired checkout trial using real local pretix orders and importers."""
import json
import os
import subprocess

from django.test import TransactionTestCase
from django_scopes import scopes_disabled
from pretix import __version__

from integration.bridge import ROOT
from integration.test_comparison import ImportHarness


class CheckoutTrial(ImportHarness, TransactionTestCase):
    def test_cart_trial(self):
        source = json.loads(subprocess.check_output([
            'node', '--import', 'tsx', '--input-type=module', '-e',
            "import {trialInputs,checkTrialDrafts} from './lib/trial-input.ts'; "
            "await checkTrialDrafts();console.log(JSON.stringify(trialInputs()))"
        ], cwd=ROOT))
        self.specs = source['orders']
        capture = os.environ.get('PIGEONHOLE_TRIAL_CAPTURE') == '1'
        observations = {}
        timing = {}
        batches = source['batches']
        with scopes_disabled():
            for run in range(3 if capture else 1):
                # Rotate which arm goes first in each set of three.
                for i in range(0, len(batches), 3):
                    group = batches[i:i+3]
                    for batch in group[run:] + group[:run]:
                        key = batch['id']
                        self.samples = []
                        result = self.routed(batch) if batch['arm'] == 'routed' else self.bank(batch)
                        self.assertEqual(len(self.samples), 2)
                        self.assertEqual(observations.setdefault(key, result), result)
                        timing.setdefault(key, []).append(self.samples)
        record = dict(pretix=__version__, digest=source['digest'], observations=observations)
        path = ROOT / 'proof' / 'checkout-trial.json'
        if capture:
            path.write_text(json.dumps(dict(**record, importMs=timing), indent=2) + '\n')
        else:
            saved = json.loads(path.read_text())
            saved.pop('importMs')
            self.assertEqual(record, saved)
