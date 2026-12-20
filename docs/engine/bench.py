"""python3 docs/engine/bench.py M5 M6a [M6b] > bench.tsv"""
import csv
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from statistics import median
from time import perf_counter_ns

home = Path(__file__).resolve().parent
if len(sys.argv) not in (3, 4):
    sys.exit(__doc__)
bins = [Path(arg).resolve() for arg in sys.argv[1:]]
names = ['M5', 'M6a', 'M6b'][:len(bins)]
out = csv.writer(sys.stdout, delimiter='\t', lineterminator='\n')
out.writerow(['id'] + names + [n+'-runs-ms' for n in names])
with tempfile.TemporaryDirectory() as work:
    wd = Path(work)
    def run(exe):
        start = perf_counter_ns()
        subprocess.run([exe, 'batch', '1'], cwd=wd, check=True, timeout=90)
        elapsed = (perf_counter_ns() - start) / 1e6
        stats = json.loads((wd/'out.json').read_bytes())['statistics']
        assert stats['iterations'] == 160 and stats['duration']['mean'] == 60
        return (stats['dps']['mean'], stats['dps']['sd']), round(elapsed, 3)

    with (home/'results.tsv').open() as src:
        for row in csv.DictReader(src, delimiter='\t'):
            key = row['编号']
            data = (home/'inputs'/(key+'.txt')).read_bytes()
            assert hashlib.sha256(data).hexdigest() == row['输入SHA256']
            (wd/'team.txt').write_bytes(data)
            if key == '01':
                for exe in bins:
                    run(exe)
            times = [[] for _ in bins]
            expected = None
            for shift in range(len(bins)):
                for index in range(len(bins)):
                    i = (index + shift) % len(bins)
                    actual, ms = run(bins[i])
                    if expected is None:
                        expected = actual
                    assert expected == actual, (key, names[i], expected, actual)
                    times[i].append(ms)
            out.writerow([key, *map(median, times), *times])
            sys.stdout.flush()
