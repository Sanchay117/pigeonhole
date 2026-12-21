"""Check the saved spreadsheet workflow against the CLI, without modifying the workbook."""
import csv
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
BOOK = ROOT / 'public' / 'comparison.xlsx'


def check(actual, expected, where):
    if actual != expected:
        raise ValueError(f'{where}: got {actual!r}, expected {expected!r}')


def main():
    engine = shutil.which('soffice') or shutil.which('libreoffice')
    if not engine:
        raise SystemExit('Install LibreOffice and put soffice on PATH for the workbook check.')
    result = json.loads(subprocess.check_output(
        ['node', '--import', 'tsx', 'scripts/compare.ts', '--json'], cwd=ROOT))
    orders = json.loads((ROOT / 'examples/comparison.json').read_text())['orders']
    cases = result['rows']
    with ZipFile(BOOK) as archive:
        for index, columns, start, count in [(1, 'CDEFGHIJ', 8, len(cases)),
                                             (2, 'GHJKL', 6, len(cases) * len(orders)),
                                             (3, 'F', 6, sum(len(b['payments']) for b in cases))]:
            sheet = ET.fromstring(archive.read(f'xl/worksheets/sheet{index}.xml'))
            formulas = {c.attrib['r'] for c in sheet.findall('.//{*}c') if c.find('{*}f') is not None}
            for column in columns:
                for row in range(start, start + count):
                    if f'{column}{row}' not in formulas:
                        raise ValueError(f'Missing formula on sheet {index} at {column}{row}')
    with tempfile.TemporaryDirectory() as folder:
        base = Path(folder).resolve()
        subprocess.run([engine, '-env:UserInstallation=' + (base / 'profile').as_uri(), '--headless',
                        '--convert-to', 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,false,false,false,false,-1',
                        '--outdir', str(base), str(BOOK)], check=True, timeout=90,
                       env={**os.environ, 'XDG_CACHE_HOME': str(base / 'cache')})

        def read(name):
            with (base / f'comparison-{name}.csv').open(encoding='utf-8-sig', newline='') as f:
                return list(csv.reader(f))

        summary, tickets, transfers = map(read, ['Summary', 'Tickets', 'Transfers'])
    t = p = 5
    for n, b in enumerate(cases, 7):
        r = b['results']['sheet']
        for transfer in b['payments']:
            row = transfers[p]
            check(row[1:5] + [row[6]], [b['name'], transfer['sender'], str(transfer['amount']),
                                       transfer['reference'], transfer['route'] or ''], f'Transfers row {p + 1}')
            p += 1
        for o in orders:
            key = o['key']
            row = tickets[t]
            check(row[1:6], [b['name'], key, 'INK' + o['code'], str(o['due']),
                             str(int(key in b['canceled']))], f'Tickets row {t + 1}')
            check(int(row[7]), int(key in r['paid']), f'Tickets H{t + 1}')
            check(int(row[8]), int(key in b['expected']), f'Tickets I{t + 1}')
            t += 1
        check(summary[n][1], b['name'], f'Summary B{n + 1}')
        check(list(map(int, summary[n][2:10])), [len(b['expected']), len(r['paid']), r['correct'],
              r['wrong'], r['missed'], r['gross'], r['pending'], r['followUp']], f'Summary row {n + 1}')
    check(list(map(int, summary[5][2:10])),
          [sum(int(r[c]) for r in summary[7:7 + len(cases)]) for c in range(2, 10)], 'Summary totals')
    print(f'LibreOffice agreed on {t - 5} tickets, {p - 5} transfers and {len(cases)} batch totals.')


if __name__ == '__main__':
    main()
