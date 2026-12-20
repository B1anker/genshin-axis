"""Run the locked 22 teams in parallel. Pass --exact for a pure migration."""
import argparse
import csv
import hashlib
import json
import math
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

root = Path(__file__).resolve().parent

def run(row):
    config = (root/'inputs'/(row['编号']+'.txt')).read_bytes()
    assert hashlib.sha256(config).hexdigest() == row['输入SHA256']
    with tempfile.TemporaryDirectory() as cwd:
        (Path(cwd)/'team.txt').write_bytes(config)
        subprocess.run([args.axis, 'batch', '1'], cwd=cwd, check=True, timeout=120)
        result = json.loads((Path(cwd)/'out.json').read_text())
    s = result['statistics']
    assert s['iterations'] == 160 and s['duration']['mean'] == 60
    mean, sd = s['dps']['mean'], s['dps']['sd']
    if args.exact:
        for actual, key in [(mean,'参考均值'),(sd,'参考标准差')]:
            if not math.isclose(actual,float(row[key]),rel_tol=1e-10,abs_tol=1e-8):
                raise ValueError((row['编号'],key,actual,row[key]))
    return [row['编号'],mean,sd,mean-float(row['参考均值']),
            *[json.dumps(s[k],sort_keys=True,separators=(',',':')) for k in
              ('character_dps','character_actions','source_reactions','end_stats')]]

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('axis', type=lambda path: str(Path(path).resolve()))
    parser.add_argument('--exact', action='store_true')
    args = parser.parse_args()
    with (root/'results.tsv').open() as f:
        rows = list(csv.DictReader(f,delimiter='\t'))
    assert len(rows) == 22
    writer = csv.writer(sys.stdout,delimiter='\t',lineterminator='\n')
    writer.writerow('id mean sd delta characters actions reactions resources'.split())
    with ThreadPoolExecutor(3) as pool:
        writer.writerows(pool.map(run,rows))
