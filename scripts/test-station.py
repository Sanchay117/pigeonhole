"""Offline, disposable reviewer restart test for macOS and Linux."""
import json
import os
import pty
import secrets
import select
import signal
import socket
import subprocess
import time
from pathlib import Path


def until(fd, token):
    deadline = time.monotonic() + 15
    output = b''
    while token not in output:
        if time.monotonic() >= deadline:
            raise RuntimeError('Timed out waiting for the test reviewer')
        if select.select([fd], [], [], 0.25)[0]:
            chunk = os.read(fd, 4096)
            if not chunk:
                raise RuntimeError('Reviewer exited early')
            output += chunk
    return output


def launch(name, password, create):
    master, slave = pty.openpty()
    process = subprocess.Popen(['node', 'scripts/station.ts', '--profile=' + name],
                               stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
    os.close(slave)
    try:
        banner = until(master, b'at least 16 characters)' if create else b'Unlock testnet reviewer')
        assert b'Direct database access and child processes denied.' in banner
        os.write(master, password + b'\n')
        if create:
            until(master, b'Repeat passphrase')
            os.write(master, password + b'\n')
        output = until(master, b'desk.sock')
        path = output.split(b'--desk=', 1)[1].splitlines()[0].decode()
        with socket.socket(socket.AF_UNIX) as client:
            client.settimeout(5)
            client.connect(path)
            stream = client.makefile('rb')

            def request(action):
                client.sendall(json.dumps({'action': action}).encode() + b'\n')
                return json.loads(stream.readline())

            identity = request('identify')
            assert identity['strict'] and set(identity) == {'reviewer', 'strict'}
            # A new process must never inherit an earlier process's approval.
            refused = request('close')
            assert 'enrolled checkout' in refused['error'] and 'signed' not in refused
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=5)
            assert stream.readline() == b''
            stream.close()
            return identity['reviewer']
    finally:
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=5)
        os.close(master)


if __name__ == '__main__':
    name = 'drill-' + secrets.token_hex(10)
    file = Path('.local/reviewers') / (name + '.pem')
    if file.exists():
        raise FileExistsError('Expected a fresh temporary profile')
    password = secrets.token_hex(24).encode()
    try:
        first = launch(name, password, True)
        second = launch(name, password, False)
        assert first == second
        print('Verified signer isolation, disconnect, same identity after restart and refusal without enrollment.')
    finally:
        file.unlink(missing_ok=True)
