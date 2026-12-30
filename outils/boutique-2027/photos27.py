import json,re,os,numpy as np,cv2,sys
from PIL import Image,ImageDraw,ImageFilter
SITE='/home/claude/nishman-boutique/'
I=json.load(open('images.json'));PRO=json.load(open('pro.json'))
PR={p['ean']:p for p in json.load(open(SITE+'assets/data/products.json'))};BO={p['ean']:p for p in json.load(open(SITE+'assets/data/boutique.json'))}
SRC={e:v[0] for e,v in I.items()}
for e in PR:
    if e[-5:] in PRO and e not in SRC:
        h=open(f'html/{PRO[e[-5:]]}.html').read(); r=[n for n in re.findall(r'/img[a-z0-9-]*/([^/"?]+\.(?:webp|png|jpg))',h) if 'logo' not in n and 'specs' not in n and 'texture' not in n and os.path.exists('img/'+n)]
        if r: SRC[e]=r[0]
CREME=np.array([238,235,229],np.float32)
BLANC=np.array([247,247,247],np.float32) # le fond livré (Dilhan, 30/12 : pas de crème)
def fin(im,serre=False):
    im=np.clip(im,0,255).astype(np.float32); l=lab(im); r=lab(CREME.reshape(1,1,3))[0,0]; k=np.clip(l[...,0]/r[0],0,1)
    d=np.hypot(l[...,1]-r[1]*k,l[...,2]-r[2]*k); w=np.clip((9-d)/5,0,1)*np.clip((l[...,0]-35)/20,0,1)
    if serre: w=np.clip((4.5-d)/2.5,0,1)*np.clip((l[...,0]-60)/20,0,1)
    w=cv2.GaussianBlur(w.astype(np.float32),(0,0),1)[...,None]; return np.clip(im*(1+w*(BLANC/CREME-1)),0,255)
def lab(a): return cv2.cvtColor((np.clip(a,0,255)/255).astype(np.float32),cv2.COLOR_RGB2LAB)
def rgb(l): return cv2.cvtColor(l.astype(np.float32),cv2.COLOR_LAB2RGB)*255
def teintes(l,m):
    return teintes_(l,m,14) or teintes_(l,m,7)
def teintes_(l,m,mini):
    """couleurs franches d'une photo : (L,a,b), part"""
    c=np.hypot(l[...,1],l[...,2]); s=m&(c>mini)&(l[...,0]>12)
    if s.sum()<0.03*m.sum(): return []
    h=np.degrees(np.arctan2(l[...,2],l[...,1]))%360; hh=h[s]; H,_=np.histogram(hh,72,(0,360),weights=c[s])
    H=np.convolve(np.r_[H[-2:],H,H[:2]],[1,2,3,2,1],'same')[2:-2]; out=[]; H=H.copy(); tot=H.sum()
    for _ in range(3):
        k=int(H.argmax()); z=(k*5+2.5); d=np.abs((h-z+180)%360-180); q=s&(d<22)
        if H[k]<=0 or q.sum()<0.05*s.sum(): break
        out.append((np.median(l[q],0),q.sum()/s.sum(),z))
        for j in range(72):
            if abs((j*5+2.5-z+180)%360-180)<32: H[j]=0
    return out
def ref_de(e):
    p=PR.get(e) or BO[e]; a=Image.open(SITE+'assets/img/products/'+p['image'].replace('-2027b','').replace('-2027','')).convert('RGBA'); return a
def scene(e,fichier=None):
    a=np.asarray(Image.open('img/'+(fichier or SRC[e])).convert('RGB')).astype(np.float32); H,W=a.shape[:2]
    bord=np.r_[a[:12].reshape(-1,3),a[:,:12].reshape(-1,3)]; 
    if bord.std(0).max()>6 or bord.mean()<215 or bord.mean()>251: return None
    # fond estimé par un plan (léger dégradé), puis ramené au blanc
    yy,xx=np.mgrid[0:H,0:W]; 
    d=np.abs(a-np.median(bord,0)).max(2); f=d<9; A=np.c_[xx[f],yy[f],np.ones(f.sum())][::37]; pl=np.stack([np.linalg.lstsq(A,a[...,i][f][::37],rcond=None)[0] for i in range(3)])
    bg=np.stack([p[0]*xx+p[1]*yy+p[2] for p in pl],2); n=np.clip(a/bg*CREME,0,255)
    l=lab(n); c=np.hypot(l[...,1],l[...,2]); 
    lb=lab(CREME.reshape(1,1,3))[0,0]; dc=np.hypot(l[...,1]-lb[1],l[...,2]-lb[2]); prod=((dc>8)|(l[...,0]<55)|(l[...,0]>lb[0]+2.2)).astype(np.uint8); prod=cv2.morphologyEx(prod,cv2.MORPH_OPEN,np.ones((5,5)));
    nb,la,st,_=cv2.connectedComponentsWithStats(cv2.dilate(prod,np.ones((9,9)))); k=[i for i in range(1,nb) if st[i][4]>1500]
    x0=min(st[i][0] for i in k);y0=min(st[i][1] for i in k);x1=max(st[i][0]+st[i][2] for i in k);y1=max(st[i][1]+st[i][3] for i in k)
    m=prod>0
    r=np.asarray(ref_de(e)).astype(np.float32); rl=lab(r[...,:3]); T0,T1=(teintes_(l,m,7),teintes_(rl,r[...,3]>250,7)) if e[-5:] in('87991','88165') else (teintes(l,m),teintes(rl,r[...,3]>250)); note=[]
    L2=l.copy(); 
    if T0 and T1:
        pris=set();h=np.degrees(np.arctan2(l[...,2],l[...,1]))%360
        for t,part,z in T0:
            best=sorted([(abs((z-z1+180)%360-180)+40*abs(part-p1),j) for j,(t1,p1,z1) in enumerate(T1) if j not in pris and abs((z-z1+180)%360-180)<75])
            if not best: note.append(f'{int(z)}:?'); continue
            j=best[0][1];pris.add(j);t1,_,z1=T1[j]; dz=(z1-z+180)%360-180; ch0,ch1=np.hypot(*t[1:]),np.hypot(*t1[1:])
            if abs(t1[0]-t[0])>38 or abs(dz)>(66 if e[-5:]=='87991' else 58): continue
            if abs(dz)<6 and abs(ch1/ch0-1)<.12 and abs(t1[0]-t[0])<7: continue
            note.append(f'{int(z)}>{int(z1)} L{int(t[0])}>{int(t1[0])} c{int(ch0)}>{int(ch1)}')
            dd=np.abs((h-z+180)%360-180); w=np.clip((38-dd)/14,0,1)*np.clip((c-6)/8,0,1); w=cv2.GaussianBlur(w.astype(np.float32),(0,0),.8)
            hh=np.radians(h+dz); cc=c*np.clip(ch1/ch0,.6,1.5); dl=(t1[0]-t[0])*.8*np.clip(l[...,0]/max(t[0],1),0,1)
            N=np.stack([np.clip(l[...,0]+dl,0,100),cc*np.cos(hh),cc*np.sin(hh)],2); L2=L2*(1-w[...,None])+N*w[...,None]
    if e[-5:]=='88455' and fichier: # couvercle 01 : canard sur la photo de la marque, bleu en vrai
        h=np.degrees(np.arctan2(l[...,2],l[...,1]))%360; w=(np.clip((c-5)/6,0,1)*np.clip((250-h)/12,0,1)*np.clip((h-165)/12,0,1)).astype(np.float32); w=cv2.GaussianBlur(w,(0,0),.8)[...,None]
        a_=np.radians(268); L2=l*(1-w)+np.stack([l[...,0]*.95,c*1.9*np.cos(a_),c*1.9*np.sin(a_)],2)*w
    o=np.clip(rgb(L2),0,255)
    return o,(x0,y0,x1,y1),note
C=800
def poser(img,box,ombre=False):
    x0,y0,x1,y1=box; w,h=x1-x0,y1-y0; s=min(C*.80/w,C*.80/h); 
    M=np.array([[s,0,C/2-s*(x0+x1)/2],[0,s,C/2-s*(y0+y1)/2]]); return cv2.warpAffine(img.astype(np.float32),M,(C,C),flags=cv2.INTER_CUBIC if s>1 else cv2.INTER_AREA,borderValue=tuple(float(x) for x in CREME)),s
def petit(e):
    p=PR.get(e) or BO[e]; return 'COLOGNE' in (p.get('name') or p.get('nom')) and p.get('volume')=='100 ML'
def detoure(e):
    a=ref_de(e); al=a.getchannel('A'); 
    if al.getextrema()[0]>200: return None
    bb=al.point(lambda v:255*(v>40)).getbbox(); a=a.crop(bb); s=min(C*.80/a.width,C*.80/a.height)*(.68 if petit(e) else .84 if e[-5:]=='81050' else 1); a=a.resize((round(a.width*s),round(a.height*s)),Image.LANCZOS)
    o=Image.new('RGB',(C,C),tuple(int(x) for x in CREME)); x=(C-a.width)//2;y=(C-a.height)//2; al=a.getchannel('A')
    # la même ombre que les scènes : au sol, vers la droite, douce
    sh=Image.new('L',(C,C),0); hh=max(10,int(a.width*.10)); q=ImageDraw.Draw(sh); q.ellipse((x+a.width*.10,y+a.height-hh*1.1,x+a.width*1.16,y+a.height+hh*.55),fill=120); sh=sh.filter(ImageFilter.GaussianBlur(hh*.5))
    o.paste(Image.new('RGB',(C,C),(60,56,52)),(0,0),sh.point(lambda v:int(v*.75))); o.paste(a,(x,y),a); return np.asarray(o).astype(np.float32)
EXCLU={'84518','81050','88851','72810'} # emballage différent du nôtre, ou pas de vue fermée
if __name__=='__main__':
    T=[];J={};TX=[]
    for e in dict.fromkeys(list(BO)+list(PR)):
        p=PR.get(e) or BO[e]
        r=scene(e) if e in SRC and e[-5:] not in EXCLU else None
        if r: im,_=poser(r[0],r[1]); J[e]=['scene']; T.append((e,' '.join(r[2])))
        else:
            im=detoure(e)
            if im is None: print('garde',e); continue
            J[e]=['detoure']
        Image.fromarray(fin(im).astype('uint8')).save(f'neuf2/{e}.webp',quality=88)
        for k,n in enumerate([x for x in I.get(e,[])[1:] if 'specs' not in x]):
            try: r=scene(e,n)
            except Exception as x: r=None
            if not r: print('vue non prise',e,n); continue
            im,_=poser(r[0],r[1]); q='boite' if 'box' in n else 'ouvert'
            if (q=='boite' and e[-5:] in('84518','88851')) or q in J[e] or (e[-5:]=='88462' and '150ml' in n) or (e[-5:]=='88851' and 'bottle-box' in n): continue
            J[e].append(q); Image.fromarray(fin(im).astype('uint8')).save(f'neuf2/{e}-{q}.webp',quality=88); TX.append((e,q))
        if e[-5:]=='81050':
            r=scene(e,SRC[e]); im,_=poser(r[0],r[1]); Image.fromarray(fin(im).astype('uint8')).save(f'neuf2/{e}-ouvert.webp',quality=88); J[e].append('ouvert'); TX.append((e,'ouvert'))
        if e[-5:]=='70960':
            r=scene(e,'nishman-m11-matte-clay-hair-wax-texture.webp'); im,_=poser(r[0],r[1]); Image.fromarray(fin(im).astype('uint8')).save(f'neuf2/{e}-ouvert.webp',quality=88); J[e].append('ouvert'); TX.append((e,'ouvert'))
        if e[-5:]=='73671':
            Image.fromarray(fin(np.asarray(Image.open(SITE+f'assets/img/pots-ouverts/{e}.webp').convert('RGB').resize((C,C),Image.LANCZOS))).astype('uint8')).save(f'neuf2/{e}-ouvert.webp',quality=88); J[e].append('ouvert')
    # M11 : son pot ouvert vient de sa page
    json.dump(J,open('neuf.json','w')); print(len(T),len(TX),len(J))
    def planche(L,nom,W=8):
        o=Image.new('RGB',(W*250,((len(L)+W-1)//W)*140),'white');d=ImageDraw.Draw(o)
        for j,(e,n,f) in enumerate(L):
            x=j%W*250;y=j//W*140; a=ref_de(e); a.thumbnail((122,122)); o.paste(a,(x,y+16),a); b=Image.open(f).resize((122,122)); o.paste(b,(x+123,y+16)); d.text((x,y),e[-5:]+' '+n[:36],fill='black')
        o.save(nom)
    planche([(e,n,f'neuf2/{e}.webp') for e,n in T],'neuf.png'); planche([(e,n,f'neuf2/{e}-{n}.webp') for e,n in TX],'neufo.png')
    D=[e for e in J if J[e][0]=='detoure'][::3]; o=Image.new('RGB',(12*166,((len(D)+11)//12)*166))
    for j,e in enumerate(D): o.paste(Image.open(f'neuf2/{e}.webp').resize((164,164)),(j%12*166,j//12*166))
    o.save('neufd.png')
