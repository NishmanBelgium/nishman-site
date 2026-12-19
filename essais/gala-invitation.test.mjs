/* Essai des invitations personnelles du gala (Dilhan, 19/12) :
   un lien par invité, place offerte, accompagnant, un seul usage, jauge.
   Lancer : node essais/gala-invitation.test.mjs  (Node 22+, node:sqlite) */
import { DatabaseSync } from "node:sqlite";
const s = new DatabaseSync(":memory:");
s.exec("CREATE TABLE tentatives (email_cle TEXT, quand TEXT)");
s.exec("CREATE TABLE comptes (id INTEGER PRIMARY KEY, email TEXT, salon TEXT, prenom TEXT, nom TEXT, pays TEXT, tva TEXT, siret TEXT, tva_valide INT, tva_verifiee_le TEXT, etat TEXT, tva_statut TEXT, tva_preuve TEXT, tva_nom TEXT, tva_motif TEXT, telephone TEXT, adresse TEXT, code_postal TEXT, ville TEXT, odoo_partner_id INT, cree_le TEXT)");
s.exec("CREATE TABLE sessions (jeton TEXT, compte_id INT, expire_le TEXT)");
s.exec("INSERT INTO comptes (id, email, etat) VALUES (1, 'admin@essai.test', 'actif')");
s.exec("INSERT INTO sessions VALUES ('sess-admin', 1, '2099-01-01T00:00:00Z')");
function stmt(sql){ let p=[]; const o={ bind:(...a)=>{p=a;return o;}, first:async()=>s.prepare(sql).get(...p)||null, all:async()=>({results:s.prepare(sql).all(...p)}), run:async()=>{const r=s.prepare(sql).run(...p); return {meta:{changes:r.changes,last_row_id:r.lastInsertRowid}};} }; return o; }
const DB = { exec: async (q)=>s.exec(q), prepare: stmt, batch: async (a)=>{ const out=[]; for (const x of a) out.push(await x.run()); return out; } };
const mails=[];
globalThis.fetch = async (url, init) => {
  const u=String(url);
  if (u.includes("odoo")) { const b=JSON.parse(init.body); if(b.params.method==="login") return new Response('{"result":7}'); if(b.params.args[4]==="create"){ mails.push(b.params.args[5][0]); return new Response('{"result":99}'); } return new Response('{"result":true}'); }
  return new Response("{}");
};
const env = { DB, ODOO_URL:"https://odoo.test", ODOO_DB:"d", ODOO_USER:"u", ODOO_KEY:"k", EMAIL_ADMIN:"admin@essai.test" };
const api = await import("../functions/api/gala-invitation.js");
const admin = await import("../functions/api/gala-admin.js");
const { creerInvitation } = await import("../functions/_gala_invitations.js");
const { preparerGala, placesPrises } = await import("../functions/_gala.js");
let ip=0; const H=(x={})=>({"content-type":"application/json","cf-connecting-ip":"10.1.0."+(++ip%250),...x});
const post=(b,h)=>new Request("https://nishman.be/api/gala-invitation",{method:"POST",headers:H(h),body:JSON.stringify(b)});
const get=(c)=>new Request("https://nishman.be/api/gala-invitation?i="+encodeURIComponent(c),{headers:H()});
let echecs=0; const ok=(c,l)=>{ console.log((c?"  ok  ":"  ÉCHEC ")+l); if(!c) echecs++; };

await preparerGala(DB);
const c1 = await creerInvitation(DB, { prenom:"Marc", nom:"Dupont", societe:"Barber Dupont", langue:"fr", accompagnant:1 });
const c2 = await creerInvitation(DB, { prenom:"Anna", nom:"Smith", langue:"en", accompagnant:0 });
const c3 = await creerInvitation(DB, { prenom:"Léa", nom:"Non", langue:"fr" });

let r = await api.onRequestGet({ request:get("inventé-mais-assez-long-xx"), env });
ok(r.status===404, "un code inventé est refusé");
r = await api.onRequestGet({ request:get(c1), env }); let j = await r.json();
ok(r.status===200 && j.prenom==="Marc" && j.accompagnant===true && j.statut==="envoyee" && !("email" in j), "l'invitation se lit (nom, accompagnant), sans données privées");
ok(s.prepare("SELECT vue_le FROM gala_invitations WHERE code=?").get(c1).vue_le, "l'ouverture du lien est notée");

r = await api.onRequestPost({ request:post({i:c1,reponse:"oui",prenom:"Marc",nom:"Dupont",email:"pas-un-mail",telephone:"0470123456"}), env });
ok(r.status===400, "e-mail invalide refusé");
r = await api.onRequestPost({ request:post({i:c1,reponse:"oui",prenom:"Marc",nom:"Dupont",email:"marc@essai.test",telephone:"0470123456",plus:{prenom:"",nom:"X"}}), env });
ok(r.status===400 && (await r.json()).code==="plus_nom", "accompagnant sans prénom refusé");
ok(s.prepare("SELECT statut FROM gala_invitations WHERE code=?").get(c1).statut==="envoyee", "un refus ne consomme pas l'invitation");

r = await api.onRequestPost({ request:post({i:c1,reponse:"oui",prenom:"Marc",nom:"Dupont",email:"Marc@Essai.test",telephone:"0470 12 34 56",plus:{prenom:"Julie",nom:"Martin",email:"julie@essai.test"}}), env });
j = await r.json();
ok(r.status===200 && j.statut==="confirmee" && j.billets.length===2, "confirmation avec accompagnant : 2 billets");
const ins = s.prepare("SELECT * FROM gala_inscriptions").all();
ok(ins.length===1 && ins[0].statut==="reserve" && ins[0].montant===0 && ins[0].campagne==="invitation" && ins[0].places===2 && ins[0].formule==="gala" && ins[0].salon==="Barber Dupont", "réservation offerte, formule A, 2 places, campagne « invitation »");
ok((await placesPrises(DB)).soiree.prises===2, "les 2 places comptent dans la jauge des 200");
const bil = s.prepare("SELECT * FROM gala_billets ORDER BY rang").all();
ok(bil[0].type==="moi" && bil[0].email==="marc@essai.test" && bil[1].type==="invite" && bil[1].prenom==="Julie", "billets nominatifs : l'invité et son accompagnante");
ok(mails.some(m=>m.email_to==="julie@essai.test") && mails.some(m=>m.email_to==="marc@essai.test" && /présence est confirmée/.test(m.subject) && !/0,00 €/.test(m.body_html) && /chic tendance/i.test(m.body_html) && !/Dimanche 24/.test(m.body_html)), "mails : billet de l'accompagnante + confirmation (sans prix, sans le dimanche)");

r = await api.onRequestPost({ request:post({i:c1,reponse:"oui",prenom:"Autre",nom:"Personne",email:"autre@essai.test",telephone:"0470123456"}), env });
ok(r.status===409 && s.prepare("SELECT COUNT(*) n FROM gala_inscriptions").get().n===1, "un lien déjà utilisé ne sert pas une 2e fois");
r = await api.onRequestPost({ request:post({i:c1,reponse:"non"}), env });
ok(r.status===409 && s.prepare("SELECT statut FROM gala_invitations WHERE code=?").get(c1).statut==="confirmee", "une confirmation ne se transforme pas en refus par le lien");
r = await api.onRequestGet({ request:get(c1), env }); j = await r.json();
ok(j.statut==="confirmee" && j.billets.length===2, "le lien, rouvert, montre les billets");

r = await api.onRequestPost({ request:post({i:c2,reponse:"oui",prenom:"Anna",nom:"Smith",email:"anna@essai.test",telephone:"+44 7700 900123",plus:{prenom:"Bob",nom:"B"}}), env });
j = await r.json();
ok(r.status===200 && j.billets.length===1, "accompagnant non permis : une seule place, même si demandé");
ok(mails.some(m=>m.email_to==="anna@essai.test" && /attendance is confirmed/.test(m.subject)), "mail en anglais");

r = await api.onRequestPost({ request:post({i:c3,reponse:"non"}), env });
ok((await r.json()).statut==="declinee", "décliner");
s.exec("UPDATE gala_inscriptions SET places=places"); // rien
s.exec("INSERT INTO gala_inscriptions (jeton, cree_le, prenom, nom, email, telephone, formule, langue, statut, places) VALUES ('plein','x','P','P','p@x.be','0','gala','fr','reserve',196)");
r = await api.onRequestPost({ request:post({i:c3,reponse:"oui",prenom:"Léa",nom:"Non",email:"lea@essai.test",telephone:"0470123456",plus:{prenom:"A",nom:"B"}}), env });
ok(r.status===409 && (await r.json()).code==="complet" && s.prepare("SELECT statut FROM gala_invitations WHERE code=?").get(c3).statut==="declinee", "jauge pleine : refus clair, rien de consommé");
r = await api.onRequestPost({ request:post({i:c3,reponse:"oui",prenom:"Léa",nom:"Non",email:"lea@essai.test",telephone:"0470123456"}), env });
ok(r.status===200, "après un refus, on peut encore confirmer (la dernière place)");

// Côté NBD
const adm={cookie:"nishman_session=sess-admin","sec-fetch-site":"same-origin"};
r = await admin.onRequestGet({ request:new Request("https://nishman.be/api/gala-admin",{headers:H(adm)}), env }); j = await r.json();
ok(j.invitations && j.invitations.length===3 && j.invitations.filter(x=>x.statut==="confirmee").length===3, "NBD voit les invitations et leurs réponses");
r = await admin.onRequestGet({ request:new Request("https://nishman.be/api/gala-admin?export=csv",{headers:H(adm)}), env });
ok(/Invité \(offert\)/.test(await r.text()), "export Excel : « Invité (offert) »");
const idMarc = s.prepare("SELECT id FROM gala_inscriptions WHERE email='marc@essai.test'").get().id;
const avant = mails.length;
r = await admin.onRequestPost({ request:new Request("https://nishman.be/api/gala-admin",{method:"POST",headers:H(adm),body:JSON.stringify({id:idMarc,geste:"mail"})}), env });
ok((await r.json()).ok && /présence est confirmée/.test(mails[avant].subject), "renvoyer le mail d'un invité renvoie sa confirmation, pas un reçu à 0 €");
r = await admin.onRequestPost({ request:new Request("https://nishman.be/api/gala-admin",{method:"POST",headers:H(adm),body:JSON.stringify({id:idMarc,geste:"annule"})}), env });
r = await api.onRequestGet({ request:get(c1), env }); j = await r.json();
ok(j.statut==="annulee_nbd" && !j.billets.length, "une réservation annulée par NBD : le lien ne montre plus de billet");

console.log(echecs ? "\n" + echecs + " échec(s)" : "\nTout est vert.");
process.exit(echecs ? 1 : 0);
