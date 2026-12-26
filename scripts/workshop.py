"""Local two-process checkout drill. Only the explicit testnet option publishes payments."""
import argparse
import json
from getpass import getpass
import os
import pty
import re
import secrets
import select
import signal
import subprocess
import time
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--one-public-testnet-checkout', action='store_true')
parser.add_argument('--keep-profiles', action='store_true',
                    help='Choose passphrases interactively to retain access to the encrypted disposable keys.')
args = parser.parse_args()
live = args.one_public_testnet_checkout
name = 'cart-' + secrets.token_hex(8)
shop_pass, desk_pass = secrets.token_hex(24), secrets.token_hex(24)
if args.keep_profiles:
    shop_pass = getpass('Shop test profile passphrase: ')
    desk_pass = getpass('Reviewer test profile passphrase: ')
    if min(len(shop_pass), len(desk_pass)) < 16 or shop_pass == desk_pass:
        raise ValueError('Choose separate passphrases of 16 or more characters.')
children = []


class Terminal:
    def __init__(self, *cmd):
        self.fd, slave = pty.openpty()
        self.proc = subprocess.Popen(cmd, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
        os.close(slave)
        self.buf = ''
        children.append(self)

    def expect(self, pattern, seconds=90):
        until = time.monotonic() + seconds
        while True:
            m = re.search(pattern, self.buf)
            if m:
                self.buf = self.buf[m.end():]
                return m
            if time.monotonic() > until:
                raise TimeoutError('Waiting for ' + pattern + ' ' + self.buf[-460:])
            if not select.select([self.fd], [], [], 0.5)[0]:
                continue
            try:
                data = os.read(self.fd, 8192).decode(errors='replace')
            except OSError:
                data = ''
            if not data:
                raise RuntimeError('Child stopped before ' + pattern + ' ' + self.buf[-660:])
            self.buf += data
            if 'Checkout paused' in self.buf or 'UnhandledPromiseRejection' in self.buf:
                raise RuntimeError(self.buf[-1250:])

    def answer(self, s):
        os.write(self.fd, (s + '\n').encode())

    def unlock(self, key, resume):
        self.expect('Unlock testnet reviewer' if resume else 'at least 16 characters')
        self.answer(key)
        if not resume:
            self.expect('Repeat passphrase')
            self.answer(key)

    def stop(self, sig=signal.SIGTERM):
        if self.proc.poll() is None:
            os.killpg(self.proc.pid, sig)
            self.proc.wait(timeout=12)
        if self.fd >= 0:
            os.close(self.fd)
            self.fd = -1


def start(resume):
    option = ['--resume'] if resume else []
    reviewer = Terminal('node', 'scripts/station.ts', '--profile=' + name, *option)
    reviewer.unlock(desk_pass, resume)
    socket = reviewer.expect(r'--desk=([^\r\n]+/desk.sock)').group(1)
    public = reviewer.expect(r'Testnet reviewer (G[A-Z2-7]{55})').group(1)
    shop = Terminal('node', '--import', 'tsx', 'scripts/storefront.ts', '--desk=' + socket,
                    '--session=' + name, '--cancel-b' if live else '--offline', *option)
    if live:
        shop.unlock(shop_pass, resume)
    url = shop.expect(r'http://127\.0\.0\.1:\d+/[a-f0-9-]{36}/').group()
    return reviewer, shop, public, url


def enroll(reviewer):
    invitation = reviewer.expect(r'(?s)Enroll test USDC shop and payers\?\s*(\{.*?\})\s*Type yes to approve', 80)
    policy = json.loads(invitation.group(1))
    if (policy['asset'] != 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
            or len(policy['buyers']) != 1 or [row['due'] for row in policy['invoices']] != ['12', '12']):
        raise ValueError('Unexpected synthetic order')
    return policy


def run():
    print('Public testnet, disposable accounts, scripted approvals.' if live else
          'Offline wallet rehearsal. No chain writes, orders or real funds.')
    print('Drill', name)
    reviewer, shop, key, url = start(False)
    browser = Terminal('node', '--import', 'tsx', 'scripts/check-storefront.ts', url,
                       '--restart', *(['--live'] if live else []))
    if live:
        original = enroll(reviewer)
        reviewer.answer('yes')
        print('Two synthetic seats enrolled. Waiting for A.')
    shop.expect(r'Seat A confirmed\. Continue\?', 240 if live else 40)
    browser.expect('CHECKPOINT_A')
    print('A confirmed. Stopping both process groups.')
    shop.stop(signal.SIGKILL)
    reviewer.stop(signal.SIGKILL)
    state = Path('.local/shops') / name / 'state.json'
    saved = json.loads(state.read_text())
    a = saved['checkpoint']['confirmed']
    if len(a) != 1 or saved['checkpoint'].get('pending'):
        raise RuntimeError('Uncertain payment. Inspect before continuing.')
    desk, resumed, identity, original_url = start(True)
    if key != identity or original_url != url or shop.proc.pid == resumed.proc.pid or desk.proc.pid == reviewer.proc.pid:
        raise RuntimeError('Restart identity changed or original process still running')
    if live:
        if enroll(desk) != original:
            raise RuntimeError('Order or buyer changed during restart')
        desk.answer('yes')
        resumed.expect('Restored 1 payments from the original till')
    resumed.expect(r'Seat A confirmed\. Continue\?', 70)
    print('Original reviewer and till restored. Buyer can sign only B.')
    browser.answer('resume')
    if live:
        desk.expect('disagree with independent discovery', 120)
        saved = json.loads(state.read_text())
        info = saved['open']
        desk.expect(r'Close ' + info['vault'] + r'\?\s*Pay 24 USDC to ' + original['treasury'] +
                    r'\s*Return 0 USDC to original payers\.\s*Book [a-f0-9]{64}\s*Isolate 0 USDC\s*Type yes to approve', 60)
        desk.answer('yes')
        print('Refused swapped receipts. Approved original 24 USDC payout.')
        ident = resumed.expect(r'Evidence ([0-9a-f]{8})', 140).group(1)
        proof = json.loads(Path('proof/run-' + ident + '.json').read_text())
        if proof['journal']['receipts'][0]['tx'] != a[0] or proof['reviewer'] != key:
            raise RuntimeError('Original receipt or reviewer changed')
        print('Both orders confirmed. Testing cancellation after payout.')
        route = original['invoices'][1]['id']
        desk.expect(r'Refund canceled route #' + route + ' from ' + original['treasury'] +
                    r'\?\s*Return 12 test USDC to ' + original['buyers'][0] + r'\s*Close ' + proof['close'] +
                    r'\s*Type yes to approve', 180)
        desk.answer('yes')
        refund = resumed.expect(r'Merchant refund confirmed ([0-9a-f]{64})', 80).group(1)
        print('Verified destination in refund proposal. Return', refund)
        resumed.expect('Seat A kept. Seat B refunded.', 120)
        print('Saved evidence', ident)
    browser.expect('CHECKOUT_OK', 70)
    final = json.loads(state.read_text())['checkpoint']
    if final.get('pending') or len(set(final['confirmed'])) != 2 or final['confirmed'][:1] != a:
        raise RuntimeError('Unexpected checkout history')
    print('PASS. Two unique buyer payments. Neither A nor its signature was requested again.')


try:
    run()
except Exception as exc:
    for child in children:
        if child.fd >= 0:
            print(child.buf[-300:].replace(shop_pass, '[private]').replace(desk_pass, '[private]'))
    raise RuntimeError(str(exc).replace(shop_pass, '[private]').replace(desk_pass, '[private]')) from None
finally:
    for child in reversed(children):
        child.stop()
