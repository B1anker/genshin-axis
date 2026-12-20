"""离线比对两个目录下的 run 和 observe。Python 3.9+，不依赖旧 TypeScript 解析器。"""
from pathlib import Path
import csv, hashlib, json, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from math import isclose

def digest(x):
    return hashlib.sha256(json.dumps(x,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()

def simulate(root, src):
    with tempfile.TemporaryDirectory() as work:
        wd = Path(work)
        (wd/'team.txt').write_bytes(src.read_bytes())
        for cmd, args in [('run',['batch','1']),('observe',['1'])]:
            subprocess.run([str(root/cmd), *args], cwd=wd, check=True, timeout=120, stdout=subprocess.DEVNULL)
        stats = json.loads((wd/'out.json').read_text())['statistics']
        trace = json.loads((wd/'trace.json').read_text())
        if stats['iterations'] != 160 or stats['duration']['mean'] != 60:
            raise ValueError('模拟配置不符合 160 场、60 秒约定')
        keys = 'source_frame src_frame target abil ele attack-tag damage crit reacted triggers amp cata aura_before aura_apply_before aura_after attempted_dur applied_dur'.split()
        hits, actions, energy, terms = [], [], [], []
        for e in trace['logs']:
            info = e.get('logs') or {}
            who = [e.get('frame'), e.get('char_index')]
            if e['event']=='damage' and info.get('target',0)>0 and 'damage' in info and 'damage_pre_shield' not in info:
                hits.append(who + [info.get(k) for k in keys])
            if e['event']=='calc' and info.get('target',0)>0 and 'damage' in info:
                terms.append(who+[info.get(k) for k in 'abil damage cr cd pre_crit_dmg react_bonus reaction_mods em total_scaling flat_dmg'.split()])
            if e['event']=='action' and 'action' in info:
                actions.append(who+[info['action'],e.get('msg')])
            if e['event']=='energy':
                energy.append(who+[e['msg'], info])
        if not hits or not actions or not terms or not trace.get('decisions'):
            raise ValueError('缺少逐帧数据 '+str(src))
        return (stats['dps']['mean'],stats['dps']['sd'],len(hits),
                [digest(s) for s in [hits,terms,actions,energy,trace['decisions'],trace['bursts']]])

def check(src):
    a,b=(simulate(root,src) for root in dirs)
    verdict=[isclose(a[i],b[i],rel_tol=1e-10,abs_tol=1e-8) for i in (0,1)] + [x==y for x,y in zip(a[3],b[3])]
    return [src.stem,hashlib.sha256(src.read_bytes()).hexdigest(),a[0],b[0],a[1],b[1],a[2],b[2],*map(int,verdict),*a[3]]

if __name__=='__main__':
    if len(sys.argv)!=3:
        sys.exit('python3 check.py 旧程序目录 新程序目录 > result.tsv')
    dirs=[Path(r).resolve() for r in sys.argv[1:]]
    w=csv.writer(sys.stdout,delimiter='\t',lineterminator='\n')
    metrics=['逐击','计算项','动作','能量事件','爆发决策','爆发资源']
    w.writerow(['编号','输入SHA256','参考均值','候选均值','参考标准差','候选标准差','参考命中','候选命中','均值一致','标准差一致']+[s+'一致' for s in metrics]+[s+'参考摘要' for s in metrics])
    files=sorted((Path(__file__).resolve().parent/'inputs').glob('*.txt'))
    if len(files)!=22:
        sys.exit('需要 22 个输入文件')
    with ThreadPoolExecutor(3) as pool:
        rows=list(pool.map(check,files))
    w.writerows(rows)
    sys.exit(int(any(not all(row[8:16]) for row in rows)))
