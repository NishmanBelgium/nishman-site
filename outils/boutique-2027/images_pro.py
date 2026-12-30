import json,numpy as np,cv2
from PIL import Image
I=json.load(open('images.json'));L=json.load(open('liens.json'));B={p['ean']:p for p in json.load(open('/home/claude/nishman-site/assets/data/boutique.json'))}
D='/home/claude/nishman-boutique/assets/img/matiere/'
import os;os.makedirs(D,exist_ok=True)
import glob,re
PRO=json.load(open('pro.json'))
S={}
for k,sl in PRO.items():
    if k in('88875','89254'): continue
    h=open(f'html/{sl}.html').read(); S[sl]=[n for n in re.findall(r'/([^/"?]+-specs\.webp)',h)][0]
S.pop('after-shave-cologne-vanilla',None)
BG=np.array([238,235,229])
for k,n in S.items():
    a=np.asarray(Image.open('img/'+n).convert('RGB').resize((1200,1200))).copy()
    m=np.zeros((1200,1200),np.uint8)
    m[495:510,120:440]=0
    d=np.abs(a.astype(int)-BG).max(2)
    # filets : ligne sombre et fine
    row=[y for y in range(485,520) if d[y,150:330].mean()>60]
    for y in row:
        for x in range(120,470):
            if d[y,x]>10 and abs(int(a[y-5,x].mean())-int(a[y+5,x].mean()))<25 and a[y,x].mean()<a[y-5,x].mean()-6: m[y-2:y+3,x-1:x+2]=1
    col=[x for x in range(725,775) if d[330:380,x].mean()>60]
    for x in col:
        for y in range(300,430):
            if a[y,x].mean()<a[y,x-5].mean()-6: m[y-1:y+2,x-2:x+3]=1
    # contenance : petites lettres noires, y 618-662
    z=(a[616:700,540:670].max(2)<110).astype(np.uint8)
    nb,lab,st,_=cv2.connectedComponentsWithStats(z,connectivity=8)
    for i in range(1,nb):
        x,y,w,h,s=st[i]
        if h<=30 and w<=45: m[616:700,540:670][lab==i]=1
    x0=m[616:660,540:670]; ys,xs=np.nonzero(x0)
    if len(xs): 
        q=m[616:700,540:670]; q[max(0,ys.min()-1):ys.max()+3,max(0,xs.min()-2):xs.max()+4]=np.maximum(q[max(0,ys.min()-1):ys.max()+3,max(0,xs.min()-2):xs.max()+4],0)
    m[652:700,594:608]=1
    m=cv2.dilate(m,np.ones((7,7),np.uint8))
    c=cv2.inpaint(a[:,:,::-1].copy(),m,5,cv2.INPAINT_TELEA)[:,:,::-1]
    o=Image.fromarray(c[385:685,330:910]) # 580x300
    q=np.asarray(o).astype(float).copy(); h,w=q.shape[:2]
    # bords fondus dans le beige
    f=np.minimum.reduce([np.minimum(np.arange(w),np.arange(w)[::-1])[None,:].repeat(h,0),np.minimum(np.arange(h),np.arange(h)[::-1])[:,None].repeat(w,1)])/14.
    f=np.clip(f,0,1)[...,None]; q=q*f+BG*(1-f)
    Image.fromarray(q.astype('uint8')).save(f'sw/{k}.png')
    Image.fromarray(q.astype('uint8')).save(D+k+'.webp',quality=88)
K=list(S);W=6
o=Image.new('RGB',(W*334,((len(K)+W-1)//W)*175),'white')
for j,k in enumerate(K): o.paste(Image.open(f'sw/{k}.png').resize((330,171)),(j%W*334,j//W*175))
o.save('swp.png')
