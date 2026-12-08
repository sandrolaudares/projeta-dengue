import json, sys
import g3d_cov as g
from concurrent.futures import ThreadPoolExecutor
muns=json.load(open('/workspace/projeta-dengue/public/data/municipios.json'))
st=json.load(open('/workspace/projeta-dengue/public/data/3d/stats.json'))
out={}
def one(m):
    c=str(m['codigo'])[:6]
    pts=[(m['lon'],m['lat'])]
    if c in st: pts.append(tuple(st[c]['hs']))
    best=min(g.probe(lo,la) for lo,la in pts)
    return c,best
with ThreadPoolExecutor(6) as ex:
    for i,(c,b) in enumerate(ex.map(one,muns)):
        out[c]=b
        if i%50==0: print(i,len(g.cache),flush=True)
json.dump(out,open('g3d_cov.json','w'))
print('DONE',sum(1 for v in out.values() if v<=64),len(out))
