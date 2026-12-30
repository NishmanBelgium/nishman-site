import json,os,shutil
R='/home/claude/nishman-boutique/'; J=json.load(open('/home/claude/marque/neuf.json')); D=R+'assets/img/products/'; V=R+'assets/img/vues/'; os.makedirs(V,exist_ok=True); n=0
for f in('assets/data/boutique.json','assets/data/products.json'):
    t=open(R+f).read(); d=json.loads(t)
    for p in d:
        if p['ean'] not in J: continue
        b,x=os.path.splitext(p['image']); b=b.replace('-2027b','').replace('-2027',''); neuf=b+'-2027b.webp'
        shutil.copy(f"/home/claude/marque/neuf2/{p['ean']}.webp",D+neuf); 
        t=t.replace('"'+p['image']+'"','"'+neuf+'"'); n+=1
    assert [ {k:v for k,v in p.items() if k!='image'} for p in d]==[{k:v for k,v in p.items() if k!='image'} for p in json.loads(t)]
    open(R+f,'w').write(t)
for e,v in J.items():
    for q in v[1:]: shutil.copy(f'/home/claude/marque/neuf2/{e}-{q}.webp',V+f'{e}-{q}.webp')
print(n,len(os.listdir(V)))
