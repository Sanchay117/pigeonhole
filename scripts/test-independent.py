"""Exercise a separately supplied order socket with two concurrent shop clients.

Only enrollments, using recorded synthetic public identifiers. No signing,
database writes, wallet interaction or public network.
"""
from contextlib import ExitStack
from pathlib import Path
import json
import os
import pty
import signal
import socket
import subprocess
import tempfile
from threading import Thread

from importlib.util import module_from_spec, spec_from_file_location

spec = spec_from_file_location('station', Path(__file__).with_name('test-station.py'))
station = module_from_spec(spec)
spec.loader.exec_module(station)

samples = [json.loads(Path('proof/run-' + h + '.json').read_text())
           for h in ['eef09258', '4dfb3bc4']]
policies = [dict(treasury=r['journal']['treasury'], asset=r['journal']['asset'],
                 buyers=[r['payer']], invoices=r['journal']['invoices']) for r in samples]
orders = {tuple(x['id'] for x in p['invoices']): p['invoices'] for p in policies}


def handle(feed):
    for _ in range(2):
        conn, _ = feed.accept()
        with conn, conn.makefile('rb') as stream:
            query = json.loads(stream.readline())
            assert set(query) == {'ids'}
            rows = [dict(ref=x['ref'], amount=x['due'], address='') for x in orders[tuple(query['ids'])]]
            conn.sendall(json.dumps(dict(rows=rows)).encode() + b'\n')


def send(client, policy):
    client.sendall(json.dumps(dict(action='enroll', policy=policy)).encode()+b'\n')


with ExitStack() as stack:
    root = stack.enter_context(tempfile.TemporaryDirectory(prefix='ord-'))
    name = str(Path(root) / 'orders.sock')
    feed = stack.enter_context(socket.socket(socket.AF_UNIX))
    feed.bind(name)
    feed.listen()
    thread = Thread(target=handle, args=(feed,), daemon=True)
    thread.start()
    master, slave = pty.openpty()
    stack.callback(os.close, master)
    process = subprocess.Popen(['node', 'scripts/station.ts', '--buyers=2', '--feed=' + name],
                               stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
    os.close(slave)
    try:
        banner = station.until(master, b'desk.sock')
        assert b'Direct database access and child processes denied.' in banner
        path = banner.split(b'--desk=', 1)[1].splitlines()[0].decode()
        clients, streams = [], []
        for _ in range(2):
            client = stack.enter_context(socket.socket(socket.AF_UNIX))
            client.settimeout(10)
            client.connect(path)
            clients.append(client)
            streams.append(stack.enter_context(client.makefile('rb')))
        send(clients[0], policies[0])
        first = station.until(master, b'Type yes to approve')
        assert policies[0]['buyers'][0].encode() in first
        send(clients[1], policies[0])
        assert 'already enrolled' in json.loads(streams[1].readline())['error']
        send(clients[1], policies[1])
        os.write(master, b'yes\n')
        second = station.until(master, b'Type yes to approve')
        assert policies[1]['buyers'][0].encode() in second
        os.write(master, b'yes\n')
        keys = [json.loads(stream.readline())['reviewer'] for stream in streams]
        assert keys[0] == keys[1] and keys[0].startswith('G')
        thread.join(timeout=5)
        assert not thread.is_alive()
        print('Two distinct enrollments approved on one restricted station. Crossed order refused.')
    finally:
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=5)
