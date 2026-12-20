"""Compare the complete batch statistics of the locked team set."""
from pathlib import Path
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import argparse,csv,hashlib,json,math,subprocess,tempfile
ap=argparse.ArgumentParser()
ap.add_argument('bin',nargs='+',type=lambda p:Path(p).resolve())
ap.add_argument('--workers',type=int,default=2)
ap.add_argument('--dir',type=Path,default=Path(__file__).resolve().parent)
args=ap.parse_args()
assert len(args.bin)>=2
with (args.dir/'results.tsv').open() as f: rows=list(csv.DictReader(f,delimiter='\t'))
def compare(a,b,deltas,path=''):
    if type(a) in (int,float) and type(b) in (int,float):
        if a==b:return
        if not math.isclose(a,b,rel_tol=1e-10,abs_tol=1e-8):
            raise ValueError((path,a,b))
        deltas['float']+=1
        deltas['max_abs']=max(deltas['max_abs'],abs(a-b))
        return
    if isinstance(a,dict):
        if a.keys()!=b.keys():raise ValueError((path,a.keys()^b.keys()))
        for k in a:compare(a[k],b[k],deltas,path+'.'+k)
    elif isinstance(a,list):
        if len(a)!=len(b):raise ValueError((path,len(a),len(b)))
        for k in range(len(a)):compare(a[k],b[k],deltas,path+'['+str(k)+']')
    elif a!=b: raise ValueError((path,a,b))

def run(row):
    team=row['编号']
    src=(args.dir/'inputs'/(team+'.txt')).read_bytes()
    assert hashlib.sha256(src).hexdigest()==row['输入SHA256']
    deltas=[]
    with tempfile.TemporaryDirectory() as cwd:
        (Path(cwd)/'team.txt').write_bytes(src)
        for i,binpath in enumerate(args.bin):
            subprocess.run([binpath,'batch','1'],cwd=cwd,check=True,timeout=120)
            s=json.loads((Path(cwd)/'out.json').read_text())['statistics']
            assert s['iterations']==160 and s['duration']['mean']==60
            dbg=s.pop('dev_debug')['seeded_dps']
            dbg={e['seed']:e['dps'] for e in dbg}
            if not i:
                ref=s
                refdbg=dbg
                continue
            delta=Counter()
            common=dbg.keys() & refdbg.keys()
            for seed in common: assert dbg[seed]==refdbg[seed], (team,seed,binpath)
            try:compare(ref,s,delta)
            except Exception as ex:raise ValueError((team,binpath,ex)) from ex
            deltas.extend([delta['float'],delta['max_abs'],len(common)])
    return [team, *deltas]
with ThreadPoolExecutor(args.workers) as pool:
    print('team',*(col+'_'+b.name for b in args.bin[1:] for col in ('rounding','maxAbs','commonDebugSeeds')),sep='\t',flush=True)
    for row in pool.map(run,rows):print(*row,sep='\t',flush=True)
