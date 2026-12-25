"""One opt-in, synthetic testnet control. No provider or public API exposes this path."""
import json
import subprocess
import sys
from time import perf_counter_ns, time
from bridge import ROOT, checkout, inspect_orders, update
from django_scopes import scopes_disabled


@scopes_disabled()
def run():
    resume = sys.argv[1:] == ['--resume']
    if not resume and sys.argv[1:] != ['--one-public-testnet-checkout']:
        raise ValueError('Explicit testnet opt-in required')
    filename = ROOT/'.local/classic-start.json'
    start = perf_counter_ns()
    if resume:
        rows = json.loads(filename.read_text())
    else:
        with filename.open('x') as f:
            rows = checkout()
            json.dump(rows, f)
    ids = [r['id'] for r in rows]
    before = inspect_orders(ids)
    orders_ms = None if resume else round((perf_counter_ns()-start)/1e6)
    verified = subprocess.check_output(
        ['node', '--import', 'tsx', 'scripts/classic-run.ts', sys.argv[1]],
        cwd=ROOT, input=json.dumps(rows), text=True, timeout=300)
    proof = json.loads(verified)
    assert [(r['id'], r['ref']) for r in rows] == [
        (r['id'], r['ref']) for r in proof['m']['invoices']]
    receipt = dict(vault=proof['m']['escrow'], treasury=proof['m']['treasury'],
                   close=proof['events'][-1]['hash'])
    for row, address in zip(rows, proof['addresses'], strict=True):
        row.update(address=address, state='Matched')
    # Only reuse the order write gate after the complete history was verified.
    import_start = perf_counter_ns()
    assert update(rows, receipt, True) == ['address shown']*2
    sync = update(rows, receipt, False)
    through_ms = round((perf_counter_ns()-start)/1e6)
    if resume:
        # Include the interruption and operator time, measured from the start file.
        through_ms = round((time() - getattr(filename.stat(), 'st_birthtime', filename.stat().st_mtime))*1000)
    import_ms = round((perf_counter_ns()-import_start)/1e6)
    after = inspect_orders(ids)
    repeat = update(rows, receipt, False)
    again = inspect_orders(ids)
    assert sync == ['confirmed']*2 and repeat == ['already confirmed']*2 and after == again
    assert [r['confirmations'] for r in after] == [1, 1]
    proof.update(resumed=resume, before=before, after=after, again=again, sync=sync, repeat=repeat,
                 ordersMs=orders_ms, importMs=import_ms, throughImportMs=through_ms)
    with (ROOT/'proof/classic-checkout.json').open('x') as f:
        f.write(json.dumps(proof, indent=2)+'\n')
    print('Verified two classic payments, joint payout and two imports.', proof['timing'])


if __name__ == '__main__':
    run()
