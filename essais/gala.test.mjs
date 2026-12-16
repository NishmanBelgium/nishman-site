import { DatabaseSync } from "node:sqlite";
const s = new DatabaseSync(":memory:");
s.exec("CREATE TABLE tentatives (cle TEXT, le TEXT)");
function stmt(sql){ let p=[]; const o={ bind:(...a)=>{p=a;return o;}, first:async()=>s.prepare(sql).get(...p)||null, all:async()=>({results:s.prepare(sql).all(...p)}), run:async()=>{const r=s.prepare(sql).run(...p); return {meta:{changes:r.changes,last_row_id:r.lastInsertRowid}};} }; return o; }
const DB = { exec: async (q)=>s.exec(q), prepare: stmt, batch: async (a)=>Promise.all(a.map(x=>x.run())) };
// mocks
const mails=[]; let mollieStatus="open";
globalThis.fetch = async (url, init) => {
  const u=String(url);
  if (u.includes("odoo")) { const b=JSON.parse(init.body); const m=b.params.args[4]; if(b.params.method==="login") return new Response('{"result":7}'); if(b.params.args[4]==="create"){ mails.push(b.params.args[5][0]); return new Response('{"result":99}'); } return new Response('{"result":true}'); }
  if (u.includes("mollie")) { if((init&&init.method)==="POST") return new Response(JSON.stringify({id:"tr_abc",_links:{checkout:{href:"https://pay/x"}}})); const meta=globalThis.__meta; return new Response(JSON.stringify({id:"tr_abc",status:mollieStatus,amount:{value:globalThis.__montant||"400.00"},metadata:meta})); }
  return new Response("{}");
};
const env = { DB, ODOO_URL:"https://odoo.test", ODOO_DB:"d", ODOO_USER:"u", ODOO_KEY:"k", MOLLIE_KEY:"test_x" };
const g = await import("../functions/api/gala.js");
const pay = await import("../functions/api/gala-payer.js");
const n = await import("../functions/api/gala-notification.js");
const req = (body)=>new Request("https://nishman.be/api/gala",{method:"POST",headers:{"content-type":"application/json","cf-connecting-ip":"1.2.3.4"},body:JSON.stringify(body)});
let r = await g.onRequestPost({request:req({prenom:"Ann",nom:"Test",email:"a@t.be",telephone:"0470 12 34 56",langue:"fr"}),env});
const j = await r.json(); console.log("interet", r.status, j.ok, j.mail, mails[0].subject);
if (!/gala\/reserver\/\?r=.+&f=pack/.test(mails[0].body_html) || !/400/.test(mails[0].body_html)) throw new Error("le mail n'a pas le lien de paiement du pack");
const jeton = s.prepare("SELECT jeton FROM gala_inscriptions").get().jeton;
r = await pay.onRequestGet({request:new Request("https://nishman.be/api/gala-payer?r="+jeton+"&f=pack&n=3"),env});
console.log("payer", r.status, r.headers.get("location"));
globalThis.__meta = {gala: jeton}; mollieStatus="paid"; globalThis.__montant="1200.00";
await n.onRequestPost({request:new Request("https://nishman.be/api/gala-notification",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:"id=tr_abc"}),env});
const ligne = s.prepare("SELECT formule, statut, montant, places FROM gala_inscriptions").get();
console.log("apres paiement", ligne.formule, ligne.places, ligne.statut, ligne.montant, mails.map(m=>m.subject));
if (ligne.statut !== "reserve" || ligne.formule !== "pack" || ligne.places !== 3) throw new Error("pas réservé");
const pl = await (await g.onRequestGet({request:new Request("https://nishman.be/api/gala"),env})).json(); console.log("places prises", JSON.stringify(pl.places)); if (pl.places.pack.prises !== 3) throw new Error("jauge");
r = await g.onRequestPost({request:req({prenom:"Ann",nom:"Test",email:"a@t.be",telephone:"0470123456",langue:"fr"}),env});
console.log("reinscription", (await r.json()).deja, "lignes", s.prepare("SELECT COUNT(*) n FROM gala_inscriptions").get().n);
