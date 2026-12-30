import json
V='''strong|tenue forte|strong hold|sterke hold|starker Halt|güçlü tutuş
superhigh|tenue maximale|super high hold|maximale hold|maximaler Halt|çok güçlü tutuş
high|tenue élevée|high hold|hoge hold|hoher Halt|yüksek tutuş
medium|tenue moyenne|medium hold|medium hold|mittlerer Halt|orta tutuş
flex|tenue souple|flexible hold|flexibele hold|flexibler Halt|esnek tutuş
flexctl|contrôle souple|flexible control|flexibele controle|flexible Kontrolle|esnek kontrol
ultra|tenue ultra-forte|ultra hold|ultrasterke hold|ultrastarker Halt|ultra güçlü tutuş
maxctl|contrôle maximal|maximum control|maximale controle|maximale Kontrolle|maksimum kontrol
easyhold|tenue légère|easy hold|lichte hold|leichter Halt|hafif tutuş
firm|tenue ferme|firm hold|stevige hold|fester Halt|sağlam tutuş
argan|à l'huile d'argan|with argan|met argan|mit Argan|arganlı
inca|à l'inca inchi|with inca inchi|met inca inchi|mit Inca Inchi|inca inchi özlü
keratin|à la kératine|with keratin|met keratine|mit Keratin|keratinli
pastet|texture pâte|paste texture|pasta-textuur|Pasten-Textur|pasta doku
clayt|texture argile|clay texture|klei-textuur|Ton-Textur|kil doku
fibret|texture fibreuse|fibrous texture|vezelige textuur|faserige Textur|lifli doku
creamt|texture crème|cream texture|crème-textuur|Creme-Textur|krem doku
creamy|texture crémeuse|creamy texture|romige textuur|cremige Textur|kremsi doku
pliablet|texture souple|pliable texture|soepele textuur|geschmeidige Textur|esnek doku
mattet|texture mate|matte texture|matte textuur|matte Textur|mat doku
clay|argile mate|matte clay|matte klei|matter Ton|mat kil
paste|pâte mate|matte paste|matte pasta|matte Paste|mat pasta
fibrepaste|pâte fibreuse|fibre paste|vezelpasta|Faserpaste|lifli pasta
fibrewax|cire fibreuse|fibre wax|vezelwax|Faserwachs|lifli wax
mattewax|cire mate|matte wax|matte wax|mattes Wachs|mat wax
colorwax|cire colorante|colouring wax|kleurwax|Farbwachs|renklendirici wax
cream|crème coiffante|styling cream|stylingcrème|Stylingcreme|şekillendirici krem
wax|cire coiffante|styling wax|stylingwax|Stylingwachs|şekillendirici wax
gelwax|cire-gel|gel wax|gelwax|Gel-Wachs|jel wax
milkwax|cire au parfum lait|milk-scented wax|wax met melkgeur|Wachs mit Milchduft|süt kokulu wax
spider|cire araignée|spider wax|spider wax|Spider-Wachs|örümcek wax
mattefin|fini mat|matte finish|matte finish|mattes Finish|mat bitiş
mattenat|fini mat naturel|natural matte finish|natuurlijk matte finish|natürlich mattes Finish|doğal mat bitiş
drymatte|fini mat et sec|dry, matte finish|droge, matte finish|trockenes, mattes Finish|kuru, mat bitiş
allday|tient toute la journée|all-day hold|de hele dag hold|Halt den ganzen Tag|gün boyu tutuş
2in1|coiffe et colore|styles and colours|stylet en kleurt|stylt und färbt|şekillendirir ve renklendirir
nextwash|part au shampoing|washes out|wast uit|auswaschbar|şampuanla çıkar
natshine|brillance naturelle|natural shine|natuurlijke glans|natürlicher Glanz|doğal parlaklık
natmove|mouvement naturel|natural movement|natuurlijke beweging|natürliche Bewegung|doğal hareket
volume|donne du volume|adds volume|geeft volume|gibt Volumen|hacim verir
highshine|brillance élevée|high shine|hoge glans|hoher Glanz|yüksek parlaklık
lightshine|légère brillance|light shine|lichte glans|leichter Glanz|hafif parlaklık
medshine|brillance moyenne|medium shine|medium glans|mittlerer Glanz|orta parlaklık
shinyfin|fini brillant|shiny finish|glanzende finish|glänzendes Finish|parlak bitiş
shine|brillance|shine|glans|Glanz|parlaklık
veryshine|très haute brillance|very high shine|zeer hoge glans|sehr hoher Glanz|çok yüksek parlaklık
addtex|donne de la texture|adds texture|geeft textuur|gibt Textur|doku verir
water|base aqueuse|water-based|op waterbasis|auf Wasserbasis|su bazlı
everyday|net, pour tous les jours|clean, everyday look|verzorgd, voor elke dag|gepflegt, für jeden Tag|temiz, günlük görünüm
fresh|parfum frais|fresh scent|frisse geur|frischer Duft|ferah koku
fruity|parfum fruité|fruity scent|fruitige geur|fruchtiger Duft|meyveli koku
colas|parfum cola|cola scent|colageur|Cola-Duft|kola kokusu
gums|parfum chewing-gum|sweet gum scent|zoete kauwgomgeur|süßer Kaugummi-Duft|tatlı sakız kokusu
sports|parfum sport|sporty scent|sportieve geur|sportlicher Duft|sportif koku
milks|parfum lait|milk scented|melkgeur|Milchduft|süt kokulu
scents|collection parfumée|scented collection|geparfumeerde collectie|Duftkollektion|kokulu seri
holdshine|tenue et brillance|hold and shine|hold en glans|Halt und Glanz|tutuş ve parlaklık
everystyle|coiffures du quotidien|everyday styles|dagelijkse kapsels|Alltagsfrisuren|günlük saç modelleri
web|fils façon toile|web-like strands|webachtige draden|netzartige Strähnen|ağ gibi teller
texshow|une texture qui se voit|texture that shows|textuur die je ziet|sichtbare Textur|belirgin doku
stretchy|texture élastique|stretchy texture|rekbare textuur|dehnbare Textur|esneyen doku
powder|poudre coiffante|styling powder|stylingpoeder|Stylingpuder|şekillendirici pudra
lift|décolle les racines|root lift|tilt de wortels op|hebt den Ansatz|kökleri kaldırır
instlift|volume immédiat|instant lift|direct volume|sofort Volumen|anında hacim
invis|légère et invisible|light and invisible|licht en onzichtbaar|leicht und unsichtbar|hafif ve görünmez
beachy|effet plage|beachy texture|strandlook|Beach-Look|plaj etkisi
matting|poudre matifiante|mattifying powder|matterende poeder|mattierendes Puder|matlaştırıcı pudra
roottex|texture à la racine|root texture|textuur aan de wortel|Textur am Ansatz|köklerde doku
natlook|rendu naturel|natural look|natuurlijke look|natürlicher Look|doğal görünüm
restyle|se recoiffe|restylable|herstylebaar|neu formbar|yeniden şekillenir
cremegel|crème et gel|cream and gel|crème en gel|Creme und Gel|krem ve jel
provit|provitamine B5|provitamin B5|provitamine B5|Provitamin B5|provitamin B5
foamwax|mousse coiffante|foam wax|foam wax|Schaumwachs|köpük wax
curls|dessine les boucles|defines curls|definieert krullen|definiert Locken|bukleleri belirginleştirir
lightfoam|mousse légère|light foam texture|lichte schuimtextuur|leichte Schaumtextur|hafif köpük doku
spray|spray texturisant|texturising spray|texturizing spray|Textur-Spray|doku spreyi
voltex|volume et texture|volume and texture|volume en textuur|Volumen und Textur|hacim ve doku
fineflat|cheveux fins et plats|fine, flat hair|fijn, plat haar|feines, plattes Haar|ince, düz saç
aloe|à l'aloe vera|with aloe vera|met aloë vera|mit Aloe vera|aloe veralı
hairspray|laque professionnelle|pro hairspray|professionele haarlak|Profi-Haarspray|profesyonel saç spreyi
finished|pour finir la coiffure|for finished styles|voor de afwerking|für das Finish|bitmiş saç için
gel|gel coiffant|styling gel|stylinggel|Stylinggel|şekillendirici jel
gum|effet gum|gum effect|gum-effect|Gum-Effekt|sakız etkisi
gumt|texture élastique|gum texture|rekbare gumtextuur|elastische Textur|sakız doku
dynamic|style dynamique|dynamic style|dynamische stijl|dynamischer Style|dinamik stil
natvol|volume naturel|natural volume|natuurlijk volume|natürliches Volumen|doğal hacim
biotin|biotine et caféine|biotin & caffeine|biotine & cafeïne|Biotin & Koffein|biotin ve kafein
nosticky|ne colle pas|no sticky feel|plakt niet|klebt nicht|yapışmaz
tonic|tonique capillaire|hair tonic|haartonic|Haartonic|saç toniği
refscalp|rafraîchit le cuir chevelu|refreshes the scalp|verfrist de hoofdhuid|erfrischt die Kopfhaut|saç derisini ferahlatır
healthy|cheveux d'aspect sain|healthy-looking hair|gezond ogend haar|gesund aussehendes Haar|sağlıklı görünen saç
daily|geste quotidien|daily care|dagelijkse verzorging|tägliche Pflege|günlük bakım
sheen|spray brillance|sheen spray|glansspray|Glanzspray|parlaklık spreyi
healthyshine|brillance d'aspect sain|healthy shine|gezonde glans|gesunder Glanz|sağlıklı parlaklık
nourish|nourrit|nourishing|voedend|pflegend|besleyici
olive|à l'huile d'olive|with olive oil|met olijfolie|mit Olivenöl|zeytinyağlı
aftershave|après le rasage|after shaving|na het scheren|nach der Rasur|tıraş sonrası
relax|détend et rafraîchit|relaxing & refreshing|ontspant en verfrist|entspannt und erfrischt|rahatlatır ve ferahlatır
cools|frais sur la peau|cools the skin|koelt de huid|kühlt die Haut|cildi serinletir
colo|eau de Cologne|cologne|eau de cologne|Eau de Cologne|kolonya
soothes|apaise et rafraîchit|soothes & refreshes|kalmeert en verfrist|beruhigt und erfrischt|yatıştırır ve ferahlatır
creamco|crème + Cologne|cream + cologne|crème + cologne|Creme + Cologne|krem + kolonya
2en1|2 en 1|2 in 1|2-in-1|2 in 1|2'si 1 arada
lotion|lotion sans alcool|alcohol-free lotion|lotion zonder alcohol|Lotion ohne Alkohol|alkolsüz losyon
coolfeel|sensation fraîche|cool, fresh feel|fris, koel gevoel|kühles, frisches Gefühl|serin, ferah his
soothskin|apaise la peau|soothes the skin|kalmeert de huid|beruhigt die Haut|cildi yatıştırır
beardoil|huile à barbe|beard oil|baardolie|Bartöl|sakal yağı
softbeard|assouplit la barbe|softens the beard|verzacht de baard|macht den Bart weich|sakalı yumuşatır
nourishes|nourrit le poil|nourishes the beard|voedt de baard|pflegt den Bart|sakalı besler
leavein|sans rinçage|leave-in|zonder uitspoelen|ohne Ausspülen|durulanmaz
antidand|antipelliculaire|anti-dandruff|anti-roos|gegen Schuppen|kepek karşıtı
foam|mousse|foam|schuim|Schaum|köpük
black|noir|black|zwart|schwarz|siyah
brown|brun|brown|bruin|braun|kahverengi
patchy|comble les trous|fills patchy areas|vult kale plekken op|füllt lichte Stellen|boşlukları doldurur
penbrush|crayon et brosse|pen and brush|pen en borstel|Stift und Bürste|kalem ve fırça
beardparf|parfum de barbe|beard fragrance|baardparfum|Bartparfum|sakal parfümü
noalc|sans alcool|alcohol-free|zonder alcohol|ohne Alkohol|alkolsüz
longlast|frais, longue durée|fresh, long-lasting|fris, langdurig|frisch, langanhaltend|ferah, kalıcı
talc|talc ultra-fin|ultra-fine talc|ultrafijne talk|ultrafeiner Talk|ultra ince talk
absorbs|absorbe l'humidité|absorbs moisture|absorbeert vocht|nimmt Feuchtigkeit auf|nemi emer
dryskin|peau fraîche et sèche|fresh, dry skin|frisse, droge huid|frische, trockene Haut|ferah, kuru cilt
aftercut|après la coupe|after the cut|na het knippen|nach dem Schnitt|kesim sonrası
2phase|soin 2 phases|2-phase conditioner|2-fasen conditioner|2-Phasen-Conditioner|2 fazlı bakım
detangle|démêle|detangles hair|ontwart het haar|entwirrt das Haar|saçı açar
combs|facile à peigner|easy to comb|makkelijk te kammen|leicht kämmbar|kolay taranır
smooth|cheveux lisses|smooth hair|glad haar|glattes Haar|pürüzsüz saç
softshiny|doux et brillant|soft and shiny|zacht en glanzend|weich und glänzend|yumuşak ve parlak
softens|adoucit|softens|verzacht|macht weich|yumuşatır
milky|formule lactée|milky formula|melkachtige formule|milchige Formel|sütlü formül
mask|masque capillaire|hair mask|haarmasker|Haarmaske|saç maskesi
dryhair|cheveux secs et abîmés|dry, damaged hair|droog, beschadigd haar|trockenes, strapaziertes Haar|kuru, yıpranmış saç
shea|beurre de karité|shea butter|sheaboter|Sheabutter|shea yağı
shampoo|shampoing|shampoo|shampoo|Shampoo|şampuan
cleanscalp|nettoie le cuir chevelu|cleanses the scalp|reinigt de hoofdhuid|reinigt die Kopfhaut|saç derisini temizler
freshhair|cheveux frais et nets|fresh, clean hair|fris, schoon haar|frisches, sauberes Haar|ferah, temiz saç
weakhair|cheveux fragiles|for weak hair|voor zwak haar|für schwaches Haar|zayıf saçlar için
fuller|aspect plus dense|fuller look|voller ogend haar|volleres Aussehen|daha dolgun görünüm
washing|agit au lavage|cleansing care|verzorgt bij het wassen|Pflege beim Waschen|yıkarken bakım
hairscalp|cheveux et cuir chevelu|hair and scalp care|haar en hoofdhuid|Haar und Kopfhaut|saç ve saç derisi
plants|extraits de plantes|plant extracts|plantenextracten|Pflanzenextrakte|bitki özleri
garlic|ail et ortie|garlic & nettle|look & brandnetel|Knoblauch & Brennnessel|sarımsak ve ısırgan
colshamp|shampoing colorant|colour shampoo|kleurshampoo|Farbshampoo|renklendirici şampuan
hairbeard|cheveux et barbe|hair & beard|haar & baard|Haar & Bart|saç ve sakal
whilewash|colore au lavage|while washing|tijdens het wassen|beim Waschen|yıkarken
quick|geste rapide|quick to use|snel in gebruik|schnell angewendet|hızlı kullanım
fibers|fibres de kératine|keratin fibres|keratinevezels|Keratinfasern|keratin lifleri
thinning|zones clairsemées|for thinning areas|voor dunner haar|für lichte Stellen|seyrek bölgeler için
darkbrown|brun foncé|dark brown|donkerbruin|dunkelbraun|koyu kahve
medbrown|brun moyen|medium brown|middenbruin|mittelbraun|orta kahve
concealer|retouche racines|root concealer|uitgroeispray|Ansatzspray|kök kapatıcı
greyroots|couvre les racines blanches|covers grey roots|dekt grijze uitgroei|deckt grauen Ansatz|beyaz kökleri kapatır
temporary|temporaire|temporary|tijdelijk|temporär|geçici
blackgel|gel noir|black gel|zwarte gel|schwarzes Gel|siyah jel
whitehair|couvre les cheveux blancs|covers white hair|dekt wit haar|deckt weißes Haar|beyaz saçı kapatır
styles|coiffe en même temps|styles as it covers|stylet tegelijk|stylt zugleich|aynı anda şekillendirir
facetonic|tonique visage|face tonic|gezichtstonic|Gesichtstonic|yüz toniği
impur|enlève les impuretés|removes impurities|verwijdert onzuiverheden|entfernt Unreinheiten|kiri temizler
refskin|rafraîchit la peau|refreshes the skin|verfrist de huid|erfrischt die Haut|cildi ferahlatır
aftercl|après le nettoyage|after cleansing|na de reiniging|nach der Reinigung|temizlik sonrası
peel|masque peel-off|peel-off mask|peel-off masker|Peel-off-Maske|soyulan maske
blackheads|contre les points noirs|for blackheads|tegen mee-eters|gegen Mitesser|siyah noktalar için
cleanskin|peau nette et lisse|clean, smooth skin|zuivere, gladde huid|reine, glatte Haut|temiz, pürüzsüz cilt
curlcream|crème boucles|curl cream|krullencrème|Lockencreme|bukle kremi
frizz|réduit les frisottis|reduces frizz|vermindert pluis|reduziert Frizz|kabarmayı azaltır
bouncy|boucles souples|bouncy curls|veerkrachtige krullen|federnde Locken|canlı bukleler
scrub|gommage visage|face scrub|gezichtsscrub|Gesichtspeeling|yüz peelingi
exfol|exfolie|exfoliates|exfolieert|exfoliert|ölü deriyi arındırır
gentle|exfolie en douceur|gentle exfoliation|zachte exfoliatie|sanftes Peeling|nazik peeling
smoothskin|peau lisse et fraîche|smooth, fresh skin|gladde, frisse huid|glatte, frische Haut|pürüzsüz, ferah cilt
apricot|abricot|apricot|abrikoos|Aprikose|kayısı
avocado|avocat|avocado|avocado|Avocado|avokado
handface|crème mains et visage|hand & face cream|hand- en gezichtscrème|Hand- und Gesichtscreme|el ve yüz kremi
moist|hydrate|moisturises|hydrateert|spendet Feuchtigkeit|nemlendirir
nongreasy|ne laisse pas de gras|non-greasy feel|voelt niet vet|fettet nicht|yağlı his bırakmaz
blackberry|mûre|blackberry|braam|Brombeere|böğürtlen
oliveoil|huile d'olive|olive oil|olijfolie|Olivenöl|zeytinyağı
pome|grenade|pomegranate|granaatappel|Granatapfel|nar
fig|figue et pamplemousse|fig & grapefruit|vijg & grapefruit|Feige & Grapefruit|incir ve greyfurt
claymask|masque à l'argile|clay mask|kleimasker|Tonmaske|kil maskesi
deepclean|nettoie en profondeur|deep cleansing|reinigt diep|reinigt tief|derinlemesine temizler
excess|absorbe l'excès de sébum|absorbs excess oil|absorbeert overtollig talg|nimmt überschüssigen Talg auf|fazla yağı emer
scalpface|cuir chevelu et visage|scalp & face|hoofdhuid en gezicht|Kopfhaut & Gesicht|saç derisi ve yüz
easywax|cire jetable|disposable wax|wegwerpwax|Einweg-Wachs|tek kullanımlık ağda
noseear|nez et oreilles|nose & ear|neus en oren|Nase & Ohren|burun ve kulak
hyg|rapide et hygiénique|quick and hygienic|snel en hygiënisch|schnell und hygienisch|hızlı ve hijyenik
epil|épilation|hair removal|ontharing|Haarentfernung|ağda
hardwax|cire dure|hard wax|harde wax|Hartwachs|sert ağda
smoothrem|épilation nette|smooth removal|gladde ontharing|glatte Haarentfernung|pürüzsüz ağda
easyuse|simple à utiliser|easy to use|makkelijk te gebruiken|einfach anzuwenden|kullanımı kolay
azul|à l'azulène|with azulene|met azuleen|mit Azulen|azulenli
cleaner|soin des tondeuses|clipper care|tondeuse-onderhoud|Pflege für Haarschneider|makine bakımı
cleancool|nettoie et refroidit|cleans and cools|reinigt en koelt|reinigt und kühlt|temizler ve soğutur
blades|protège les lames|protects blades|beschermt de messen|schützt die Klingen|bıçakları korur
5in1|5 en 1|5 in 1|5-in-1|5 in 1|5'i 1 arada
set|coffret barbe|beard set|baardset|Bartset|sakal seti
onebox|tout en une boîte|in one gift box|alles in één box|alles in einer Box|tek kutuda
essential|l'essentiel du soin|essential care|essentiële verzorging|die wichtigste Pflege|temel bakım
shapes|discipline et met en forme|shapes and tames|vormt en temt|formt und bändigt|şekil verir
balm|baume à barbe|beard balm|baardbalsem|Bartbalsam|sakal balsamı
vite|à la vitamine E|with vitamin E|met vitamine E|mit Vitamin E|E vitaminli
shavefoam|mousse à raser|shaving foam|scheerschuim|Rasierschaum|tıraş köpüğü
shavegel|gel de rasage|shaving gel|scheergel|Rasiergel|tıraş jeli
smoothshave|rasage confortable|smooth shave|comfortabel scheren|sanfte Rasur|rahat tıraş
sensitive|peaux sensibles|sensitive skin|gevoelige huid|empfindliche Haut|hassas cilt
menthol|au menthol|with menthol|met menthol|mit Menthol|mentollü
precise|précis|precise|nauwkeurig|präzise|hassas
salonsize|format salon|salon size|salonformaat|Salongröße|salon boyu
signature|parfum Gold One|Gold One scent|Gold One-geur|Gold-One-Duft|Gold One kokusu
clearf|formule transparente|clear formula|transparante formule|transparente Formel|şeffaf formül
lines|contours nets|clean edges|strakke contouren|saubere Konturen|net hatlar
beardlines|traits de barbe|beard lines|baardlijnen|Bartkonturen|sakal çizgileri
energ|frais et tonique|energising, fresh feel|fris en energiek|frisch und belebend|canlandırıcı ferahlık
gentlecl|nettoie en douceur|gentle cleansing|reinigt zacht|sanfte Reinigung|nazik temizlik
soft|garde le cheveu doux|keeps hair soft|houdt het haar zacht|hält das Haar weich|saçı yumuşak tutar
saltfree|sans sel|salt free|zonder zout|ohne Salz|tuzsuz
sulfree|sans sulfates|sulphate free|zonder sulfaten|ohne Sulfate|sülfatsız
conditioner|après-shampoing|conditioner|conditioner|Conditioner|saç kremi
smooths|lisse et assouplit|smooths hair|maakt het haar glad|glättet das Haar|saçı düzleştirir
forsalons|pour les salons|for salons|voor salons|für Salons|salonlar için
scalpconc|correcteur cheveux clairsemés|hair concealer|haarconcealer|Haar-Concealer|saç kapatıcı
even|résultat homogène|more even look|egaler resultaat|gleichmäßiger Look|daha düzgün görünüm
colscalp|teinte le cuir chevelu|colours the scalp|kleurt de hoofdhuid|tönt die Kopfhaut|saç derisini renklendirir
whitefor|pour cheveux blancs|for white hair|voor wit haar|für weißes Haar|beyaz saç için
hairline|poudre contours|hairline powder|haarlijnpoeder|Haarlinien-Puder|saç çizgisi pudrası
sharper|ligne plus nette|sharper hairline|scherpere haarlijn|schärfere Haarlinie|daha net saç çizgisi
seasalt|au sel de mer|with sea salt|met zeezout|mit Meersalz|deniz tuzlu
lubr|lubrifie les lames|lubricates blades|smeert de messen|schmiert die Klingen|bıçakları yağlar
quiet|coupe fluide|smooth, quiet cutting|vlot en stil knippen|leises, glattes Schneiden|akıcı kesim
alum|bâtonnet d'alun|alum stick|aluinstick|Alaunstift|şap çubuğu
cuts|petites coupures|small cuts|kleine sneetjes|kleine Schnitte|küçük kesikler
single|usage unique|single-use|eenmalig gebruik|Einmalgebrauch|tek kullanımlık
strip|bande de cou|neck strip|nekstrook|Halskrause|boyun bandı
protneck|protège le cou|protects the neck|beschermt de nek|schützt den Nacken|boynu korur
hairoff|sans cheveux sur la peau|keeps hair off skin|geen haar op de huid|keine Haare auf der Haut|ciltte saç bırakmaz
beardmous|barbe et moustache|beard & moustache|baard & snor|Bart & Schnurrbart|sakal ve bıyık'''
V={l.split('|')[0]:l.split('|')[1:] for l in V.split('\n')}
assert all(len(v)==5 for v in V.values()),[k for k,v in V.items() if len(v)!=5]
# suffixe EAN : gauche, haut droite, sous-titre, bas  (vérifié sur les étiquettes de la marque)
E='''81074 paste strong argan pastet
86437 clay strong keratin clayt
81050 paste flex mattenat addtex
82910 colorwax 2in1 temporary nextwash
81081 mattewax superhigh allday mattet
81098 fibrepaste strong mattefin fibret
81326 mattewax flex inca pliablet
85072 paste flex natmove pastet
85089 cream medium natshine creamt
88165 mattewax high mattenat water
85096 fibrewax strong mattefin fibret
87991 clay strong mattefin volume
73671 fibrewax strong drymatte fibret
88455 wax high highshine water
88158 wax flex addtex water
88462 wax strong lightshine water
87984 gelwax easyhold everyday fresh
88479 wax flex shine water
88486 wax high medshine keratin
88493 wax high addtex fruity
88509 wax strong shinyfin water
88516 wax everystyle holdshine colas
72636 gelwax maxctl highshine water
73336 milkwax firm shinyfin creamy
88547 spider web texshow stretchy
88554 spider volume shine stretchy
80411 spider web texshow stretchy
83658 spider web texshow argan
83665 spider web texshow keratin
83672 spider web texshow keratin
71011 powder lift mattet scents
71028 powder lift mattet fresh
70991 powder lift mattet gums
88851 powder instlift invis matting
71004 powder lift mattet sports
73572 powder lift beachy matting
72810 powder instlift mattenat roottex
73350 powder lift mattet milks
88523 cream flexctl natlook restyle
66826 cream flexctl natlook cremegel
73176 cream flex shine provit
85799 foamwax strong curls lightfoam
84815 spray voltex fineflat aloe
80183 hairspray ultra allday finished
85850 gel ultra gum argan
80589 gel ultra dynamic gumt
73657 foamwax natvol beachy biotin
74470 gelwax ultra veryshine nosticky
66949 tonic refscalp healthy daily
86444 sheen healthyshine nourish olive
88905 lotion aftershave coolfeel soothskin
75231 beardoil softbeard healthyshine nourishes
74357 beardoil softbeard healthyshine nourishes
89971 leavein softbeard antidand foam
70113 black patchy natlook penbrush
70120 brown patchy natlook penbrush
80152 beardparf longlast noalc beardmous
80169 beardparf longlast noalc beardmous
83641 talc absorbs dryskin aftercut
80473 2phase detangle smooth combs
88233 2phase detangle softshiny nourish
88240 2phase detangle softens milky
84143 mask dryhair softshiny shea
71813 shampoo cleanscalp freshhair antidand
71820 shampoo weakhair fuller washing
71837 shampoo hairscalp plants garlic
72278 colshamp hairbeard quick whilewash
72285 colshamp hairbeard quick whilewash
81739 black fuller thinning fibers
81760 darkbrown fuller thinning fibers
81753 medbrown fuller thinning fibers
82408 concealer greyroots temporary nextwash
85775 blackgel whitehair ultra styles
88943 facetonic impur refskin aftercl
84549 peel impur blackheads cleanskin
84525 peel impur blackheads cleanskin
84532 peel impur blackheads cleanskin
73305 curlcream curls frizz bouncy
86024 scrub exfol smoothskin apricot
86017 scrub gentle smoothskin avocado
80800 handface moist nongreasy blackberry
83955 handface moist nongreasy oliveoil
80794 handface moist nongreasy pome
89292 handface moist nongreasy fig
88561 claymask deepclean excess scalpface
75255 easywax noseear hyg epil
66628 hardwax smoothrem easyuse azul
66635 hardwax smoothrem easyuse epil
70441 cleaner cleancool blades 5in1
73589 set beardmous onebox essential'''
E+='''
70960 clay flex mattefin clayt
82361 balm shapes beardmous vite
74029 shavefoam smoothshave sensitive foam
74012 shavefoam smoothshave menthol coolfeel
74036 shavegel smoothshave menthol coolfeel
73664 shavegel smoothshave precise salonsize
81722 shavegel smoothshave precise signature
88899 shavegel clearf beardlines lines
73473 shavegel smoothshave energ salonsize
88912 shampoo gentlecl soft saltfree
83504 shampoo gentlecl inca sulfree
80688 conditioner smooths combs keratin
80701 conditioner smooths forsalons salonsize
80084 shampoo cleanscalp forsalons salonsize
82385 concealer greyroots temporary medbrown
73329 scalpconc even colscalp whitefor
72841 hairline fuller sharper black
89964 gel ultra gum seasalt
89100 cleaner lubr quiet blades
83054 alum soothskin cuts single
86314 strip protneck hairoff single'''
M='/home/claude/marque/'; R='/home/claude/nishman-boutique/'
B=json.load(open(R+'assets/data/boutique.json'));L=json.load(open(M+'liens.json'))
PR=json.load(open(R+'assets/data/products.json'));_pro=json.load(open(M+'pro.json'))
for p in PR:
    if p['ean'][-5:] in _pro and p['ean'] not in L: L[p['ean']]=_pro[p['ean'][-5:]]
_vus={p['ean'] for p in B}
B=B+[dict(p,nom_court=p['name']) for p in PR if p['ean'] not in _vus]
E={l.split()[0]:l.split()[1:] for l in E.split('\n')}
import os
G='81074:4,0 86437:5,1 81081:5,0 81098:5,0 81326:4,0 85072:3,1 85089:3,4 85096:5,1 87991:5,0'
G={x.split(':')[0]:list(map(int,x.split(':')[1].split(','))) for x in G.split()}
P={};used=set();VU=json.load(open(M+'neuf.json'))
for p in B:
    e=p['ean'];k=e[-5:];s=L.get(e)
    if not s: continue
    q=E.get(k)
    if not q and s.startswith('after-shave-cologne-'): q=['colo','aftershave','relax','cools']
    if not q and '2in1' in s and 'cologne' in s: q=['creamco','aftershave','soothes','2en1']
    f=R+f'assets/img/matiere/{s}.webp'
    if not q or not os.path.exists(f):
        # gels gum effect : pas l'argan sur l'étiquette
        if s=='hair-gel-5-gum-effect-argan': q=['gel','ultra','gum','gumt']; continue
        print('sans planche',k,p['nom_court'],s); continue
    for x in q: assert x in V,(k,x); used.add(x)
    d={'m':s,'t':q}
    if len(VU.get(e,[]))>1: d['v']=VU[e][1:]
    if k in G: d['n']=G[k]
    P[e]=d
for e,v in VU.items():
    if e not in P and len(v)>1: P[e]={'v':v[1:]}
print(len(P),'planches ; inutilisés',set(V)-used)
json.dump({'_note':"Planches texture : textures de l'usine (nishmanglobal.com, relevé du 30/12/2026), légendes réécrites dans nos cinq langues. La contenance vient TOUJOURS de boutique.json, jamais de la marque : leurs planches annoncent parfois un autre format.",'mots':{k:V[k] for k in V if k in used},'produits':P},open(R+'assets/data/planches.json','w'),ensure_ascii=False,separators=(',',':'))
