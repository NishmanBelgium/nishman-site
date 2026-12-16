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
  if (u.includes("mollie")) { if((init&&init.method)==="POST") return new Response(JSON.stringify({id:"tr_abc",_links:{checkout:{href:"https://pay/x"}}})); const meta=globalThis.__meta; return new Response(JSON.stringify({id:"tr_abc",status:mollieStatus,amount:{value:"400.00"},metadata:meta})); }
  return new Response("{}");
};
const env = { DB, ODOO_URL:"https://odoo.test", ODOO_DB:"d", ODOO_USER:"u", ODOO_KEY:"k", MOLLIE_KEY:"test_x" };
const g = await import("../functions/api/gala.js");
const n = await import("../functions/api/gala-notification.js");
const req = (body)=>new Request("https://nishman.be/api/gala",{method:"POST",headers:{"content-type":"application/json","cf-connecting-ip":"1.2.3.4"},body:JSON.stringify(body)});
let r = await g.onRequestPost({request:req({prenom:"Jean",nom:"Test",email:"j@t.be",telephone:"0470 12 34 56",formule:"gala",langue:"nl",action:"interet"}),env});
console.log("interet", r.status, await r.json(), "mails", mails.length, mails[0] && mails[0].subject);
r = await g.onRequestPost({request:req({prenom:"Ann",nom:"Pack",email:"a@t.be",telephone:"0470123457",formule:"pack",langue:"fr",action:"reserver"}),env});
const jr = await r.json(); console.log("reserver", r.status, jr);
globalThis.__meta = {gala: jr.jeton}; mollieStatus="paid";
const nr = await n.onRequestPost({request:new Request("https://nishman.be/api/gala-notification",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:"id=tr_abc"}),env});
console.log("notif", nr.status, s.prepare("SELECT prenom, formule, statut, montant FROM gala_inscriptions").all(), "mails", mails.map(m=>m.subject));
r = await g.onRequestGet({request:new Request("https://nishman.be/api/gala"),env}); console.log("places", JSON.stringify((await r.json()).places));
