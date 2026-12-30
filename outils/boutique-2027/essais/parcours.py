import asyncio,json
from playwright.async_api import async_playwright
from PIL import Image
B="http://localhost:8799"; P=json.load(open('/home/claude/nishman-boutique/assets/data/products.json'))
PR=json.dumps({"ok":True,"connecte":True,"societe":"Salon Essai","pays":"BE","prices":{p['ean']:5 for p in P},"limits":{p['ean']:{"u":500,"b":10} for p in P}})
CSS='.bf-pop,[class^=cons],.bf-pro-pop,#access-overlay{display:none!important}'
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')
    async def page(w,h,pro=False,cook=False):
      c=await b.new_context(viewport=dict(width=w,height=h),device_scale_factor=1)
      if cook: await c.set_extra_http_headers({'cookie':'nishman_session=jetonessai'})
      g=await c.new_page(); g.er=[]
      g.on('pageerror',lambda e:g.er.append(str(e)[:200])); g.on('response',lambda r: r.status>=400 and 'localhost' in r.url and '/api/' not in r.url and g.er.append(f'{r.status} {r.url}'))
      if pro: await g.route('**/api/prix*',lambda r:r.fulfill(body=PR,content_type='application/json'))
      return g
    async def ouvrir(g,u):
      await g.goto(B+u,wait_until='load'); await g.add_style_tag(content=CSS); await g.wait_for_timeout(900)
    # B2C accueil
    for w,h,n in((390,844,'m'),(1280,900,'d')):
      g=await page(w,h); await ouvrir(g,'/boutique/')
      for s in('.hero','.rayons','.josh'):
        await g.locator(s).first.scroll_into_view_if_needed(); await g.wait_for_timeout(500)
      await g.evaluate('scrollTo(0,0)'); await g.wait_for_timeout(300)
      H=await g.evaluate('document.querySelector("#toute-la-gamme").offsetTop+500'); await g.screenshot(path=f'/tmp/a_{n}.png',full_page=True,clip=dict(x=0,y=0,width=w,height=H))
      print('accueil',n,await g.evaluate('[document.documentElement.scrollWidth,innerWidth]'),g.er)
      await g.locator('.rayon[data-rayon=barbe]').click(); await g.wait_for_timeout(900)
      print(' barbe',await g.inner_text('#bq-compte'),await g.locator('.carte').count(), await g.evaluate('Math.round(document.querySelector("#toute-la-gamme").getBoundingClientRect().top)'))
    # langue + panier
    await g.select_option('#lang-choix','NL'); await g.wait_for_timeout(1500); await g.add_style_tag(content=CSS)
    print('NL',g.url,await g.inner_text('#rayons-titre'),'|',await g.inner_text('.chip >> nth=4'),'|',await g.get_attribute('.carte-lien >> nth=0','href'))
    await g.locator('.carte-add >> nth=0').click(); await g.wait_for_timeout(700); print(' panier',(await g.inner_text('#panier-pied')).replace('\n',' / ')[:160]); await g.screenshot(path='/tmp/panier_nl.png')
    await g.locator('#payer').click(); await g.wait_for_timeout(1500); print(' tunnel',g.url,g.er)
    # grilles
    g=await page(1280,900); await ouvrir(g,'/boutique/?famille=x'); await g.locator('.carte').nth(0).scroll_into_view_if_needed(); await g.wait_for_timeout(1200); await g.screenshot(path='/tmp/g_b.png')
    for u,n in(('/boutique/famille/mat-wax/','fam'),('/boutique/famille/colognes-100-ml/','fam1'),('/','acc')):
      await ouvrir(g,u); await g.wait_for_timeout(500)
      if n=='acc': await g.locator('.phare').first.scroll_into_view_if_needed(); await g.wait_for_timeout(900)
      await g.screenshot(path=f'/tmp/g_{n}.png'); print(u,g.er)
    # fiche + barre collante
    g=await page(390,844); await ouvrir(g,'/boutique/fibre-hair-sculpting-matte-look-wax-m5-8682035081098/')
    print('ordre',await g.locator('.ech li b').all_inner_texts(),'voisins',await g.locator('.fiche-gamme .voisin').count())
    await g.locator('.ech').scroll_into_view_if_needed(); await g.wait_for_timeout(700); print(' colle visible',await g.locator('#achat-colle').is_visible()); await g.screenshot(path='/tmp/f_m.png')
    await g.locator('#ajouter-colle').click(); print(' ',await g.evaluate('sessionStorage.getItem("nishman-panier")')); 
    await g.locator('.pill-gold[href*=panier]').click(); await g.wait_for_timeout(1500); print(' panier ouvert',await g.evaluate('document.querySelector("#panier").classList.contains("on")'),await g.locator('#panier .ligne').count(),g.er)
    # B2B
    for w,h,n in((390,844,'m'),(1280,900,'d')):
      g=await page(w,h,True,True); await ouvrir(g,'/produits/'); await g.wait_for_timeout(800)
      await g.screenshot(path=f'/tmp/p_{n}.png'); await g.locator('.product-card').nth(6).scroll_into_view_if_needed(); await g.wait_for_timeout(900); await g.screenshot(path=f'/tmp/pg_{n}.png'); print('pro',n,await g.evaluate('[document.documentElement.scrollWidth,innerWidth]'),await g.locator('.product-card').count(),g.er)
      await g.locator('.gala-carte').scroll_into_view_if_needed(); await g.wait_for_timeout(500); await g.screenshot(path=f'/tmp/pc_{n}.png')
      await g.locator('[data-open="8682035086437"]').click(); await g.wait_for_timeout(1200); await g.locator('#product-sheet [data-vue="2"]').click(); await g.wait_for_timeout(800); await g.screenshot(path=f'/tmp/ps_{n}.png')
      print(' gamme',await g.locator('.pro-gamme button').all_inner_texts())
      await g.locator('#product-sheet [data-kind=u] [data-action=inc]').click(); await g.locator('#sheet-confirm').click(); await g.wait_for_timeout(400)
      print(' selection',await g.evaluate('localStorage.getItem("nishman_selection_v1")||sessionStorage.getItem("nishman_selection_v1")'),await g.locator('#sheet-overlay').is_hidden())
      await g.locator('[data-open="8682035081098"]').click(); await g.wait_for_timeout(600); await g.locator('.pro-gamme button',has_text='M7').click(); await g.wait_for_timeout(700); print(' ->',await g.inner_text('.sheet-name')); await g.keyboard.press('Escape')
      await g.locator('.bandeau-bouton').click(); await g.wait_for_timeout(600); await g.locator('#product-sheet [data-g="1"]').click(); await g.screenshot(path=f'/tmp/pj_{n}.png')
      await g.locator('#gala-ok').click(); await g.wait_for_timeout(2500); print(' résa',g.url[:90],await g.inner_text('#total'),g.er); await g.screenshot(path=f'/tmp/pr_{n}.png')
    g=await page(1280,900); await ouvrir(g,'/produits/'); await g.locator('.gala-carte').click(); await g.locator('#gala-ok').click(); await g.wait_for_timeout(1500); print('sans compte ->',g.url)
asyncio.run(main())
