import json, urllib.request, urllib.parse, sys, math, time, re
T=open('/workspace/projeta-dengue-secrets/cesium-ion-token.txt').read().strip()
HDR={'Referer':'https://projeta-dengue.fly.dev/','Origin':'https://projeta-dengue.fly.dev'}
def get(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url,headers=HDR),timeout=60))
ep=get(f'https://api.cesium.com/v1/assets/2275207/endpoint?access_token={T}')
ROOT=ep['options']['url']
cache={}
def fetch(u):
    if u not in cache: cache[u]=get(u)
    return cache[u]
def sess(u):
    return urllib.parse.parse_qs(urllib.parse.urlparse(u).query)
def ecef(lon,lat,h):
    a=6378137.0; f=1/298.257223563; e2=f*(2-f)
    lo=math.radians(lon); la=math.radians(lat)
    N=a/math.sqrt(1-e2*math.sin(la)**2)
    return ((N+h)*math.cos(la)*math.cos(lo),(N+h)*math.cos(la)*math.sin(lo),(N*(1-e2)+h)*math.sin(la))
def inbox(tile,p):
    bv=tile.get('boundingVolume',{}).get('box')
    if not bv: return True
    c=bv[:3]; d=[p[i]-c[i] for i in range(3)]
    for k in range(3):
        ax=bv[3+3*k:6+3*k]; n2=sum(x*x for x in ax)
        if n2==0: continue
        if abs(sum(d[i]*ax[i] for i in range(3)))/n2>1.0: return False
    return True
def fix(u,base):
    u=urllib.parse.urljoin(base,u)
    pq=urllib.parse.parse_qs(urllib.parse.urlparse(base).query)
    have=urllib.parse.parse_qs(urllib.parse.urlparse(u).query)
    add={k:v[0] for k,v in pq.items() if k not in have}
    if add: u+=('&' if '?' in u else '?')+urllib.parse.urlencode(add)
    return u
def fetchj(u):
    if u in cache: return cache[u]
    try:
        r=urllib.request.urlopen(urllib.request.Request(u,headers=HDR),timeout=60).read()
        d=json.loads(r.decode('utf-8')) if r[:1]==b'{' else None
    except Exception:
        d=None
    cache[u]=d
    return d
def walk(node,url,p,depth=0):
    best=node.get('geometricError',1e99)
    if depth>60: return best
    for c in node.get('children',[]):
        if inbox(c,p): best=min(best,walk(c,url,p,depth+1))
    uri=(node.get('content') or {}).get('uri','')
    if uri and not node.get('children'):
        u=fix(uri,url)
        sub=fetchj(u)
        if sub: best=min(best,walk(sub['root'],u,p,depth+1))
    return best
def probe(lon,lat,hs=(150,300,450,600,750,900,1050,1200,1400,1700)):
    root=fetchj(ROOT)['root']
    return min(walk(root,ROOT,ecef(lon,lat,h)) for h in hs)
if __name__=='__main__':
    pts=json.loads(sys.argv[1]) if len(sys.argv)>1 else {}
    for name,(lon,lat) in pts.items():
        print(name, probe(lon,lat), flush=True)
