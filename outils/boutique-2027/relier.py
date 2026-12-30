import json,re
b=json.load(open('/home/claude/nishman-site/assets/data/boutique.json')); O={o['slug']:o for o in json.load(open('marque.json'))}
# correspondance écrite à la main : fin d'EAN -> fiche de la marque
M='''81074 m1-defining-paste
86437 m2-matte-clay-keratin
81050 m3-texturizing-mess-up
82910 c3-dark-black
81081 m4-matte-finish
81098 m5-fibre-paste
81326 m6-pliable-matte
85072 m7-defining-paste
85089 m8-forming-cream
88165 wax-08-matte
85096 m9-fibre-matte
87991 m10-matte-clay
73671 m12-fibre-matte
88455 wax-01-gumgum
88158 wax-02-sport
88462 wax-03-flaming
87984 b4-fresh-look
88479 wax-04-rugby
88486 wax-05-keratin
88493 wax-06-mystic-gummy
88509 wax-07-gold-one
88516 wax-09-cola
72636 aqua-10-black-edition
73336 milky-milk-scented
88547 s1-spider-wax-black-widow
88554 s2-spider-wax
80411 s3-spider-wax-blue-web
83658 s4-spider-wax-argan
83665 s5-spider-wax-keratin
83672 s6-spider-wax-keratin
71011 p1-powder-styling-flaming
71028 p1-powder-styling-fresh-look
70991 p1-powder-styling-gumgum
88851 p1-hair-styling-powder
71004 p1-powder-styling-sport
73572 x5-sea-salt-powder
84518 p5-powder-styling-ultra-hold
72810 hair-texture-powder
73350 p1-powder-styling-milky
88523 styling-cream-5
66826 creme-gel-6
73176 brilliantine
85799 foam-wax-keratin
84815 seasalt-spray-01-texturizing
80183 pro-styling-hair-spray-05
85850 hair-gel-5-gum-effect-argan
81616 hair-gel-5-gum-effect-argan
80978 hair-gel-5-gum-effect-argan
80589 hair-gel-5-dynamic-style
73657 foam-wax-sea-salt
74470 jellyboom-gel
66949 revitalising-hair-tonic
86444 hair-sheen-spray-coconut-olive-oil
88004 after-shave-cologne-northern-lights
88134 after-shave-cologne-antarctica
88141 after-shave-cologne-storm
82736 after-shave-cologne-nesly
82002 after-shave-cologne-lemon
80176 after-shave-cologne-volcano
83696 after-shave-cologne-aqua-d-asil
83702 after-shave-cologne-gold-one
83719 after-shave-cologne-sun-sense
83726 after-shave-cologne-marine
84259 after-shave-cologne-amber
83733 after-shave-cologne-amber
84266 after-shave-cologne-leader
83740 after-shave-cologne-leader
84556 after-shave-cologne-spacex
74883 after-shave-cologne-cedarwood
75019 after-shave-cologne-cedarwood
74890 after-shave-cologne-patchouli
75026 after-shave-cologne-patchouli
74906 after-shave-cologne-blackcurrant
75033 after-shave-cologne-blackcurrant
75040 after-shave-cologne-olympic
74913 after-shave-cologne-olympic
75057 after-shave-cologne-soleil
74920 after-shave-cologne-soleil
74937 after-shave-cologne-vanilla
76047 after-shave-cologne-sea-salt
88691 after-shave-cream-cologne-2in1-city-senior
88707 after-shave-cream-cologne-2in1-arctic-blue
88714 after-shave-cream-cologne-2in1-pyrogenous
88721 after-shave-cream-cologne-2in1-gold-one
66840 after-shave-cream-cologne-2in1-invisible-touch
88905 after-shave-care-lotion-iceberg
75231 beard-mustache-care-oil
74357 beard-mustache-care-oil
89971 leave-in-foam-conditioner-beard-softener-anti-dandruff
70113 beard-pen-brush-4-tip-black
70120 beard-pen-brush-4-tip-brown
80152 beard-mustache-parfum-adonis-genius
80169 beard-mustache-parfum-adonis-genius
83641 barber-shave-talc-powder
80473 2-phase-conditioner-keratin-complex
88233 2-phase-conditioner-argan-complex
88240 2-phase-conditioner-milk-therapy
84143 hair-mask-argan-inca-inchi-shea-butter-vitamin-e
71813 xl-hair-shampoo-anti-dandruff
71820 xl-hair-shampoo-anti-hairloss
71837 xl-hair-shampoo-garlic-nettle-extract
72278 60-second-hair-beard-black-shampoo-2in1
72285 60-second-hair-beard-brown-shampoo-2in1
81739 hair-building-keratin-fiber-locking-mist-kit-black
81760 hair-building-keratin-fiber-locking-mist-kit-dark-brown
81753 hair-building-keratin-fiber-locking-mist-kit-medium-brown
82408 hair-magic-retouch-root-concealer-black
85775 black-gel-white-coverage
88943 face-tonic-deep-clean
84549 peel-off-silver-mask
84525 peel-off-black-mask
73305 curl-cream-defining
86024 face-skin-scrub-apricot
86017 face-skin-scrub-avocado
84532 peel-off-gold-mask
80800 hand-face-care-cream-blackberry
83955 hand-face-care-cream-olive-oil
80794 hand-face-care-cream-pomegranate
89292 hand-face-care-cream-fig-grapefruit
88561 scalp-and-face-clay-mask
75255 disposable-easy-wax
66628 hair-removal-wax-azulen
66635 hair-removal-wax-black
70441 shaver-cleaner-technic-professional
73589 beard-mustache-groomed-gift-set'''
m=dict(l.split() for l in M.split('\n'))
out={}
for p in b:
    s=m.get(p['ean'][-5:])
    if s: assert s in O,s; out[p['ean']]=s
print(len(b),len(out)); 
for p in b:
    s=out.get(p['ean'])
    if not s: print('SANS',p['ean'],p['nom'])
json.dump(out,open('liens.json','w'),indent=1)
# contenances annoncées par la marque contre les nôtres
for p in b:
    s=out.get(p['ean'])
    if s:
        t=re.match(r'.*?'+re.escape(O[s]['nom'])+r'(.{0,70})',O[s]['texte']); 
        print(p['ean'][-5:],p['nom_court'][:34],'|',p['volume'],'|',(t.group(1) if t else O[s]['texte'][30:110]).strip()[:62])
