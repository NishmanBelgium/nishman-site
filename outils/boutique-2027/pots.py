import json,numpy as np,cv2,os
from PIL import Image
I=json.load(open('images.json'));P='/home/claude/nishman-site/assets/img/products/';B={p['ean'][-5:]:p for p in json.load(open('/home/claude/nishman-site/assets/data/boutique.json'))}
D='/home/claude/nishman-boutique/assets/img/pots-ouverts/';os.makedirs(D,exist_ok=True)
OK='81074 86437 82910 81081 81098 81326 85072 85089 88165 85096 87991 88158 88462 88493 88509 88516 72636 88523 66826 73176'.split()
FIX='86437 81098 85072 85089 85096 87991'.split()
def lab(a): return cv2.cvtColor((a/255).astype(np.float32),cv2.COLOR_RGB2LAB)
tiles=[]
for k in OK:
    e=[x for x in I if x.endswith(k)][0]; n=[x for x in I[e] if x.endswith('-texture.webp')][0]
    a=np.asarray(Image.open('img/'+n).convert('RGB')).astype(np.float32); H,W=a.shape[:2]
    if k in FIX:
        r=Image.open(P+B[k]['image']).convert('RGBA').resize((900,900)); ra=np.asarray(r).astype(np.float32)
        q=ra[260:600,70:400]; ql=lab(q[...,:3]); ch=np.hypot(ql[...,1],ql[...,2]); sel=(q[...,3]>250)&(ql[...,0]>25)&(ql[...,0]<92)&(ch>4)
        ref=np.median(ql[sel],0)
        l=lab(a); poly=np.zeros((H,W),np.uint8)
        # couvercle : tout ce qui est en haut à gauche, hors du pot
        pts=np.array([[.22,.68],[.24,.45],[.40,.45],[.56,.52],[.55,.565],[.46,.555],[.385,.585],[.365,.61],[.365,.66],[.30,.72]])*[W,H]
        cv2.fillPoly(poly,[pts.astype(int)],1)
        bg=np.median(l[:200,:200].reshape(-1,3),0)
        c=np.hypot(l[...,1]-bg[1],l[...,2]-bg[2]); s0=(poly>0)&((c>7)|(l[...,0]<bg[0]-18))
        cur=np.median(l[s0&(l[...,0]>25)],0); 
        w=cv2.GaussianBlur(s0.astype(np.float32),(0,0),1.2)[...,None]
        d=ref-cur; print(k,cur.round(),ref.round())
        L2=l.copy(); g=np.clip(l[...,0]/max(cur[0],1),0,1.15)
        L2[...,0]=l[...,0]+d[0]*np.clip(g,0,1); 
        cc=np.hypot(cur[1],cur[2]); f=np.clip(np.hypot(l[...,1],l[...,2])/max(cc,1),0,1.2) if cc>12 else np.clip(g,0,1)
        L2[...,1]=ref[1]*f;L2[...,2]=ref[2]*f
        o=cv2.cvtColor(L2.astype(np.float32),cv2.COLOR_LAB2RGB)*255
        a=a*(1-w)+np.clip(o,0,255)*w
    im=Image.fromarray(np.clip(a,0,255).astype('uint8'))
    S=int(W*.66); x=int(W*.17); y=int(H*.31); im=im.crop((x,y,x+S,y+S)); im.save(D+e+'.webp',quality=90)
    r=Image.open(P+B[k]['image']).convert('RGBA').resize((250,250)); t=Image.new('RGB',(500,250),'white'); t.paste(r,(0,0),r); t.paste(im.resize((250,250)),(250,0)); tiles.append(t)
# M12 : vraie photo détourée
e=[x for x in I if x.endswith('73671')][0]; m=Image.open('img/'+I[e][1]).convert('RGBA'); print(m.size,m.getbbox())
m=m.crop(m.getchannel('A').point(lambda v:255*(v>20)).getbbox()); s=726; bgc=Image.new('RGB',(s,s),(238,235,229)); r=min(s*.82/m.width,s*.7/m.height); print('échelle',r); m=m.resize((int(m.width*r),int(m.height*r)),Image.LANCZOS); bgc.paste(m,((s-m.width)//2,(s-m.height)//2),m); bgc.save(D+e+'.webp',quality=90)
t=Image.new('RGB',(500,250),'white'); t.paste(bgc.resize((250,250)),(250,0)); tiles.append(t)
o=Image.new('RGB',(2000,250*((len(tiles)+3)//4)))
for j,t in enumerate(tiles): o.paste(t,(j%4*500,j//4*250))
o.save('pots.png')
