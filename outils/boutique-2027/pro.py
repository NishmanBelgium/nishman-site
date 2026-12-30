import json,re,os
from PIL import Image,ImageDraw
M=dict(l.split() for l in '''70960 m11-matte-clay
75064 after-shave-cologne-vanilla
82361 mustache-beard-styling-balm-vitamin-e
74029 shaving-foam-sensitive-3x-pro-defence
74012 shaving-foam-soothing-3x-pro-defence-menthol
74036 shaving-gel-smooth-3x-pro-defence-menthol
73664 shaving-gel-red-edge
81722 shaving-gel-gold-one
88899 shaving-gel
88875 shaving-gel-active
73473 shaving-gel-energizing
89254 shaving-gel-0-for-hair-easy-tattoo
88912 hair-shampoo-salt-free
83504 hair-shampoo-sulfate-free
80688 pro-hair-conditioner-keratin-complex
80701 pro-hair-conditioner-salon-size
80084 pro-hair-shampoo-salon-size
82385 hair-magic-retouch-root-concealer-medium-brown
73329 thick-trick-white-hair-concealer
72841 enhance-hairline-powder-black
89964 hair-gel-5-gum-effect-sea-salt
89100 blade-oil-for-shaving-machines
83054 disposable-alum-stick
86314 barber-neck-strip'''.split('\n'))
P={p['ean'][-5:]:p for p in json.load(open('/home/claude/nishman-boutique/assets/data/products.json'))}
o=Image.new('RGB',(6*330,4*345),'white');d=ImageDraw.Draw(o)
for j,(k,s) in enumerate(M.items()):
    h=open(f'html/{s}.html').read(); r=[]
    for i in re.findall(r'<img[^>]+src="(/img[a-z0-9-]*/[^"?]+)',h):
        n=i.split('/')[-1]
        if 'logo' not in n and n not in r and os.path.exists('img/'+n): r.append(n)
    x=j%6*330;y=j//6*345; p=P[k]
    a=Image.open('/home/claude/nishman-boutique/assets/img/products/'+p['image']).convert('RGBA');a.thumbnail((110,150));o.paste(a,(x,y+14),a)
    if r: t=Image.open('img/'+r[0]).convert('RGBA');t.thumbnail((110,150));o.paste(t,(x+112,y+14),t)
    sp=[n for n in r if 'specs' in n]
    if sp: t=Image.open('img/'+sp[0]).convert('RGB').crop((0,240,1200,1150)).resize((240,182));o.paste(t,(x,y+160))
    d.text((x,y),k+' '+p['name'][:44],fill='black')
o.save('pro.png'); json.dump(M,open('pro.json','w'))
