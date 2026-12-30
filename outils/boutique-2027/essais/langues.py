"""Toutes les fiches et familles dans les quatre langues : ce qui reste identique au français est listé."""
import re,json,html,sys,collections,urllib.request as u
from concurrent.futures import ThreadPoolExecutor as T
B=sys.argv[1] if len(sys.argv)>1 else 'http://localhost:8799'; P=json.load(open('assets/data/boutique.json'))
F=re.findall(r'^  "([a-z0-9-]+)": \{$',open('functions/boutique/famille/[nom].js').read(),re.M)
def g(x):
    r=u.urlopen(u.Request(B+x,headers={'User-Agent':'x'}),timeout=60); h=r.read().decode(); b=h[h.index('<body'):]
    b=re.sub(r'(?s)<(script|style)\b.*?</\1>|<!--.*?-->','',b); return r.status,[re.sub(r'\s+',' ',html.unescape(x)).strip() for x in re.findall(r'>([^<]+)<',b) if x.strip()],h
U=['/boutique/'+p['slug']+'/' for p in P]+[f'/boutique/famille/{f}/' for f in F]; noms={p[k] for p in P for k in('nom','nom_court','volume') if p.get(k)}
reste=collections.Counter(); ko=0; n=0; prix=0
def un(a):
    x,l=a; s,t,h=g(x); s2,t2,h2=g(x+'?l='+l); return x,l,s2,t,t2,h2
with T(8) as p:
    for x,l,s,t,t2,h in p.map(un,[(x,l) for x in U for l in('en','nl','de','tr')]):
        n+=1
        E=lambda q:[y for y in q if '€' in y and re.fullmatch(r'[\d,. €]+',y)]
        if s!=200 or 'undefined' in ' '.join(t2) or f'lang="{l}"' not in h: ko+=1; print('KO',x,l,s)
        if E(t)!=E(t2): prix+=1; print('PRIX',x,l)
        for y in set(t2)&set(t):
            if y not in noms and re.search('[a-zà-ÿ]{3}',y): reste[(y[:110],l)]+=1
print(n,'pages, KO',ko,', prix différents',prix)
v=collections.defaultdict(dict)
for (y,l),c in reste.items(): v[y][l]=c
for y,d in sorted(v.items(),key=lambda z:-sum(z[1].values()))[:70]: print(d,y)
