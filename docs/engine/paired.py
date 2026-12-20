"""python3 docs/engine/paired.py replay.tsv [--original] > paired.tsv"""
import csv
import gzip
import statistics
import sys
from pathlib import Path

home = Path(__file__).resolve().parent

with (home/'teams.tsv').open(encoding='utf-8-sig') as f:
    teams = list(csv.reader(f, delimiter='\t'))[1:]
standard = {i for i, _, route in teams if route == '标准'}
assert len(teams)==22 and len(standard)==17

def load(f, only=None):
    rows = list(csv.DictReader(f, delimiter='\t'))
    keys = [(f'{n:02d}', str(seed)) for n in range(1,23) if not only or f'{n:02d}' in only for seed in range(1,161)]
    if [(r['team'],r['seed']) for r in rows] != keys:
        raise ValueError('需要各队 160 个种子的完整回放摘要，按队号及种子递增')
    return rows

def mean(rows, key):
    return statistics.fmean(float(row[key]) for row in rows)

with gzip.open(home/'m2-seeds.tsv.gz', 'rt') as f:
    before = load(f)
with open(sys.argv[1]) as f:
    current = load(f)
if current[0].keys() != before[0].keys():
    raise ValueError('缺少 replay 字段')

original = sys.argv[2:] == ['--original']
if original:
    with gzip.open(home/'standard-seeds.tsv.gz','rt') as f:
        before = [r for r in before if r['team'] not in standard] + load(f,standard)

out = csv.writer(sys.stdout, delimiter='\t', lineterminator='\n')
baseline = '原路由' if original else '旧K'
out.writerow('队号 队伍 原路由 旧K均值 Axis均值 配对差均值 差值样本标准差 最小差 最大差 DPS变化场数 旧K平均Q Axis平均Q 旧K命中 Axis命中 各字段不同场数'.replace('旧K',baseline).split())
for key, name, route in sorted(teams,key=lambda t:t[2],reverse=True):
    a,b = [[row for row in group if row['team']==key] for group in (before,current)]
    diff = [float(y['dps'])-float(x['dps']) for x,y in zip(a,b)]
    changes = {k:sum(x[k]!=y[k] for x,y in zip(a,b)) for k in a[0]}
    out.writerow([key, name, route, mean(a,'dps'), mean(b,'dps'), statistics.fmean(diff),
                  statistics.stdev(diff), min(diff), max(diff), changes['dps'], mean(a,'Q'), mean(b,'Q'),
                  sum(int(x['hits']) for x in a), sum(int(y['hits']) for y in b),
                  ' '.join(f'{k}={v}' for k,v in changes.items() if v) or '全部一致'])
