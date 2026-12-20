"""python3 docs/engine/details.py /tmp/axis-details.tsv > /tmp/axis-teams.tsv"""
import csv
import gzip
import json
import math
import statistics
import sys
from collections import Counter
from pathlib import Path

home = Path(__file__).resolve().parent


def read_table(stream):
    return list(csv.DictReader(stream, delimiter='\t', quoting=csv.QUOTE_NONE))


def archive(name):
    with gzip.open(home / (name + '.tsv.gz'), 'rt') as stream:
        return {(r['team'], int(r['seed'])): float(r['dps']) for r in read_table(stream)}


def outliers(values):
    q1, _, q3 = statistics.quantiles(values, method='inclusive')
    margin = 1.5 * (q3 - q1)
    return [i for i, v in enumerate(values, 1) if v < q1 - margin or v > q3 + margin]


def emit(*fields):
    print(*(json.dumps(v, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
            if isinstance(v, (dict, list)) else v for v in fields), sep='\t')


with (home / 'teams.tsv').open(encoding='utf-8-sig') as f:
    teams = list(csv.reader(f, delimiter='\t'))[1:]
with open(sys.argv[1], encoding='utf-8') as f:
    rows = read_table(f)
expected = [(team, str(seed)) for team, _, _ in teams for seed in range(1, 161)]
if len(teams) != 22 or [(r['team'], r['seed']) for r in rows] != expected:
    raise ValueError('需要完整的 22 队 × 160 个种子，按队号及种子递增')

old_k = archive('m2-seeds')
standard = archive('standard-seeds')
fields = 'bursts produced caught receivers reactions shared contributors'.split()
emit('队号', '队伍', '场数', '平均DPS', '最低DPS种子', '最高DPS种子', 'DPS离群种子',
     '相对旧K差值离群种子', '相对原路由差值离群种子', '各角色Q次数', '各来源产球数',
     '各来源接球数', '来源|前台接球者', '触发反应数', '反应|触发者', '共享命中数',
     '技能|触发者|记账者', '技能|贡献者')
for team, name, route in teams:
    group = [r for r in rows if r['team'] == team]
    dps = [float(r['dps']) for r in group]
    if not all(map(math.isfinite, dps)):
        raise ValueError(f'{team} 的 DPS 非有限值')

    def paired_outliers(reference):
        return outliers([v - reference[team, i] for i, v in enumerate(dps, 1)])

    totals = {key: Counter() for key in fields}
    for row in group:
        counts = {key: json.loads(row[key]) for key in fields}
        for key, values in counts.items():
            if not all(math.isfinite(n) and n >= 0 for n in values.values()):
                raise ValueError(f"{team} 种子 {row['seed']} 的 {key} 计数无效")
            totals[key].update(values)
        by_source = Counter()
        for key, count in counts['receivers'].items():
            by_source[key.rsplit('|', 1)[0]] += count
        if by_source != counts['caught']:
            raise ValueError(f"{team} 种子 {row['seed']} 接球来源不一致")

    emit(team, name, len(group), statistics.fmean(dps), dps.index(min(dps)) + 1,
         dps.index(max(dps)) + 1, outliers(dps), paired_outliers(old_k),
         paired_outliers(standard if route == '标准' else old_k),
         totals['bursts'], totals['produced'], totals['caught'], totals['receivers'],
         sum(totals['reactions'].values()), totals['reactions'],
         sum(totals['shared'].values()), totals['shared'], totals['contributors'])
