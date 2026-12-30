"""Fabrique assets/data/traductions.json : le français sert de clé, quatre langues derrière (en, nl, de, tr).
Sources : langues/*.txt et le dictionnaire de assets/js/boutique-langues.js. À relancer si un texte français change :
un texte sans traduction s'affiche en français, jamais en blanc."""
import json,os,re,subprocess
ICI=os.path.dirname(os.path.abspath(__file__)); R=os.path.join(ICI,'..','..'); L=os.path.join(ICI,'langues'); D=os.path.join(R,'assets','data')
def lit(n,sep): return [[c.strip() for c in l.split(sep)] for l in open(os.path.join(L,n),encoding='utf-8').read().strip().split('\n')]
O={}
js=open(os.path.join(R,'assets/js/boutique-langues.js'),encoding='utf-8').read(); O.update(json.loads(js[js.index('var T = ')+8:js.index('};',js.index('var T = '))+1]))
C=[f[k] for f in json.load(open(D+'/conseils.json'))['fiches'].values() for k in('accroche','emploi','titre','texte','choisir')]
F=json.load(open(D+'/fiches-usine.json'))['fiches']; m={};p={};n={}
for e in [x['ean'] for x in json.load(open(D+'/boutique.json'))]:
    f=F.get(e,{}); 
    if f.get('mode_emploi'): m[f['mode_emploi']]=1
    if f.get('precautions'): p[f['precautions']]=1
    for b in (f.get('notes') or {}).values():
        for x in b: n[x]=1
V=os.path.join(L,'ordre.json') # l'ordre des clés françaises figé à la rédaction : le fichier texte ne dépend plus du tri du catalogue
if not os.path.exists(V): json.dump({'conseils':C,'emplois':list(m),'precautions':list(p),'notes':list(n)},open(V,'w'),ensure_ascii=False,indent=1)
K=json.load(open(V))
for nom,s in(('conseils',' ¦ '),('emplois',' ¦ '),('precautions',' ¦ '),('notes','¦')):
    t=lit(nom+'.txt',s); assert len(t)==len(K[nom]),(nom,len(t),len(K[nom]))
    for k,v in zip(K[nom],t): assert len(v)==4,v; O[k]=v
for v in lit('textes.txt','¦'): assert len(v)==5,v; O[v[0]]=v[1:]
for k,v in O.items():
    a=sorted(re.findall(r'\{\w\}',k))
    for x in v: assert sorted(re.findall(r'\{\w\}',x))==a or '{n}' in k,(k,x)
    c=sorted(re.findall(r'\d+',k.replace('{x}','')))
    for x in v:
        if sorted(re.findall(r'\d+',x))!=c: print('CHIFFRES',k[:70],'|',x[:80])
manque=[x for x in C+list(m)+list(p)+list(n) if x not in O]; print(len(O),'textes ; sans traduction :',manque)
json.dump(O,open(D+'/traductions.json','w'),ensure_ascii=False,separators=(',',':'))
