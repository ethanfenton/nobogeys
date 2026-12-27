"""Copy app files to proto/ and apply patches.py. Fails loudly if an old string is missing or not unique."""
import os, shutil, sys
sys.path.insert(0, os.path.dirname(__file__))
from patches import P
ROOT='/home/claude/nobogeys'; PD=os.path.join(os.path.dirname(os.path.abspath(__file__)),'proto')
only=set(sys.argv[1:])
for rel in ('index.html','css/app.css','js/app.js'):
    os.makedirs(os.path.dirname(os.path.join(PD,rel)) or PD, exist_ok=True); shutil.copy(os.path.join(ROOT,rel), os.path.join(PD,rel))
txt={rel:open(os.path.join(PD,rel)).read() for rel in ('index.html','css/app.css','js/app.js')}
for id,f,old,new in P:
    if only and id not in only: continue
    n=txt[f].count(old)
    if n!=1: print(f'FAIL {id} {f}: old found {n}x:\n{old[:120]}'); sys.exit(1)
    txt[f]=txt[f].replace(old,new)
for rel,t in txt.items(): open(os.path.join(PD,rel),'w').write(t)
print('applied',len(P) if not only else sum(1 for p in P if p[0] in only),'patches')
