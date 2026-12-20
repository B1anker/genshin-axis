"""核验提交清单及合并冲突。python3 verify.py <同时含两上游锁定对象的git目录>"""
import csv, subprocess, sys, json, hashlib
from pathlib import Path
from collections import Counter

here=Path(__file__).resolve().parent
g='f562f01bdb2e4caadcf0ce70faf0a0a03aa79a3b'
k='9ce7ab83049dbabffbb456e9a29ada595f8e96c2'
b='00ff2396f2b79cbc05995799c765b06e181e292c'
def git(*args):
    return subprocess.check_output(['git','-C',sys.argv[1],*args]).decode().strip()
def rows(name):
    with (here/name).open(encoding='utf-8-sig') as f:
        return list(csv.DictReader(f,delimiter='\t'))
def check(ok,msg):
    if not ok:raise ValueError(msg)
check(git('merge-base',g,k)==b,'共同祖先不符')
data=rows('commits.tsv')
check(len(data)==294==len({r['编号'] for r in data}), '台账行数或编号异常')
for prefix,tip,other,num in [('G',g,k,120),('K',k,g,174)]:
    actual=git('rev-list',other+'..'+tip).splitlines()
    sel=[r for r in data if r['编号'][0]==prefix]
    check(len(actual)==num==len(sel) and set(actual)=={r['完整提交'] for r in sel},'缺失或重复的提交')
    print(prefix,len(sel),Counter(r['处置'] for r in sel))
    for r in sel:
        h=r['完整提交']
        check(git('show','-s','--format=%P',h)==r['父提交'],r['编号']+' 父提交不一致')
        stat=git('diff','--numstat','--no-renames',r['父提交'].split()[0],h).splitlines()
        check(len(stat)==int(r['文件数']),r['编号']+' 文件数不一致')
p=subprocess.run(['git','-C',sys.argv[1],'merge-tree','--write-tree','--name-only','-z',k,g],stdout=subprocess.PIPE)
check(p.returncode==1,'需要有合并冲突的 Git 复算结果')
paths=set(p.stdout.split(b'\0\0')[0].decode().split('\0')[1:])
check(paths=={r['直接合并冲突路径'] for r in rows('conflicts.tsv')},'合并冲突集合变化，请检查 Git 版本')
check(len(rows('results.tsv'))==22,'缺少基线')
for r in rows('results.tsv'):
    check(hashlib.sha256((here/'inputs'/(r['编号']+'.txt')).read_bytes()).hexdigest()==r['输入SHA256'],'对照输入已变化')
print('通过，已核对 294 个提交、88 条冲突与 22 份输入。')
