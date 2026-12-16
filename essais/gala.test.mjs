/* Essai du gala : inscription, réservation de plusieurs places nominatives
   (pour soi, invité, place offerte), paiement vérifié, billets, cadeaux
   programmés, gestion par l'acheteur, accueil à la porte.
   Lancer : node essais/gala.test.mjs  (Node 22+, node:sqlite) */
import { DatabaseSync } from "node:sqlite";
const s = new DatabaseSync(":memory:");
s.exec("CREATE TABLE tentatives (email_cle TEXT, quand TEXT)");
s.exec("CREATE TABLE comptes (id INTEGER PRIMARY KEY, email TEXT, salon TEXT, prenom TEXT, nom TEXT, pays TEXT, tva TEXT, siret TEXT, tva_valide INT, tva_verifiee_le TEXT, etat TEXT, tva_statut TEXT, tva_preuve TEXT, tva_nom TEXT, tva_motif TEXT, telephone TEXT, adresse TEXT, code_postal TEXT, ville TEXT, odoo_partner_id INT, cree_le TEXT)");
s.exec("CREATE TABLE sessions (jeton TEXT, compte_id INT, expire_le TEXT)");
s.exec("INSERT INTO comptes (id, email, etat) VALUES (1, 'admin@essai.test', 'actif')");
s.exec("INSERT INTO sessions VALUES ('sess-admin', 1, '2099-01-01T00:00:00Z')");
function stmt(sql){ let p=[]; const o={ bind:(...a)=>{p=a;return o;}, first:async()=>s.prepare(sql).get(...p)||null, all:async()=>({results:s.prepare(sql).all(...p)}), run:async()=>{const r=s.prepare(sql).run(...p); return {meta:{changes:r.changes,last_row_id:r.lastInsertRowid}};} }; return o; }
const DB = { exec: async (q)=>s.exec(q), prepare: stmt, batch: async (a)=>{ const out=[]; for (const x of a) out.push(await x.run()); return out; } };

const mails=[]; let mollieStatus="open";
globalThis.fetch = async (url, init) => {
  const u=String(url);
  if (u.includes("odoo")) { const b=JSON.parse(init.body); if(b.params.method==="login") return new Response('{"result":7}'); if(b.params.args[4]==="create"){ mails.push(b.params.args[5][0]); return new Response('{"result":99}'); } return new Response('{"result":true}'); }
  if (u.includes("mollie")) { if((init&&init.method)==="POST") return new Response(JSON.stringify({id:"tr_abc",_links:{checkout:{href:"https://pay/x"}}})); return new Response(JSON.stringify({id:"tr_abc",status:mollieStatus,amount:{value:globalThis.__montant},metadata:globalThis.__meta})); }
  return new Response("{}");
};
const env = { DB, ODOO_URL:"https://odoo.test", ODOO_DB:"d", ODOO_USER:"u", ODOO_KEY:"k", MOLLIE_KEY:"test_x", EMAIL_ADMIN:"admin@essai.test" };
const g = await import("../functions/api/gala.js");
const pay = await import("../functions/api/gala-payer.js");
const notif = await import("../functions/api/gala-notification.js");
const billet = await import("../functions/api/gala-billet.js");
const gestion = await import("../functions/api/gala-billets.js");
const entree = await import("../functions/api/gala-entree.js");
const admin = await import("../functions/api/gala-admin.js");
const { envoyerCadeauxDus } = await import("../functions/_gala_billets.js");

let ip = 0; // une adresse par appel : le frein n'est pas ce qu'on essaie ici
const H = (x={}) => ({ "content-type":"application/json", "cf-connecting-ip":"10.0.0."+(++ip%250), ...x });
const post = (path, body, h) => new Request("https://nishman.be"+path, { method:"POST", headers:H(h), body:JSON.stringify(body) });
const get = (path, h) => new Request("https://nishman.be"+path, { headers:H(h) });
const adm = { cookie:"nishman_session=sess-admin", "sec-fetch-site":"same-origin" };
let echecs = 0;
const ok = (cond, lib) => { console.log((cond ? "  ok  " : "  ÉCHEC ") + lib); if (!cond) echecs++; };
const notifier = () => notif.onRequestPost({ request:new Request("https://nishman.be/api/gala-notification",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:"id=tr_abc"}), env });

// 1. Demande d'informations
let r = await g.onRequestPost({ request:post("/api/gala",{prenom:"Ann",nom:"Achat",email:"ann@essai.test",telephone:"0470 12 34 56",langue:"fr"}), env });
ok((await r.json()).ok && /gala\/reserver\/\?r=.+&f=pack/.test(mails[0].body_html), "mail d'infos avec les liens de réservation");
const jeton = s.prepare("SELECT jeton FROM gala_inscriptions").get().jeton;

// 2. Plan refusé : cadeau sans e-mail ni remise en main propre
r = await pay.onRequestPost({ request:post("/api/gala-payer",{r:jeton,f:"pack",n:2,plan:[{type:"moi"},{type:"cadeau",prenom:"Zoé",nom:"Cadeau",envoi:"paiement"}]}), env });
let j = await r.json();
ok(r.status===400 && j.erreur==="email_cadeau" && j.rang===2, "un cadeau sans e-mail est refusé (place 2)");
r = await pay.onRequestPost({ request:post("/api/gala-payer",{r:jeton,f:"pack",n:2,plan:[{type:"moi"},{type:"moi"}]}), env });
ok((await r.json()).erreur==="moi_deux_fois", "deux places « pour moi » refusées");

// 3. Réservation de 4 places : moi, cadeau au 24/12, invité avec e-mail, cadeau remis en main propre
const plan = [
  {type:"moi"},
  {type:"cadeau",prenom:"Zoé",nom:"Cadeau",email:"zoe@essai.test",message:"Joyeux Noël !",envoi:"date",envoi_le:"2026-12-24"},
  {type:"invite",prenom:"Ivan",nom:"Invité",email:"ivan@essai.test"},
  {type:"cadeau",prenom:"Max",nom:"Main",envoi:"main"},
];
r = await pay.onRequestPost({ request:post("/api/gala-payer",{r:jeton,f:"pack",n:4,plan}), env });
j = await r.json();
ok(j.url==="https://pay/x", "le paiement Mollie démarre");
ok(s.prepare("SELECT statut, montant, places FROM gala_inscriptions").get().montant===1600, "montant 4 × 400 €");

// 4. Paiement vérifié → billets
globalThis.__meta={gala:jeton}; mollieStatus="paid"; globalThis.__montant="1600.00";
const avant = mails.length;
await notifier();
const B = () => s.prepare("SELECT * FROM gala_billets ORDER BY rang").all();
let bs = B();
ok(s.prepare("SELECT statut FROM gala_inscriptions").get().statut==="reserve", "réservé après vérification Mollie");
ok(bs.length===4 && bs.map(b=>b.type).join()==="moi,cadeau,invite,cadeau", "4 billets nominatifs créés");
ok(new Set(bs.map(b=>b.code)).size===4 && bs.every(b=>b.code.length>=20), "4 codes distincts et longs");
const partis = mails.slice(avant).map(m=>m.email_to+" | "+m.subject);
ok(partis.some(x=>x.startsWith("ivan@essai.test")), "l'invité reçoit son billet tout de suite");
ok(!partis.some(x=>x.startsWith("zoe@essai.test")), "le cadeau du 24/12 n'est PAS parti");
const resa = mails.slice(avant).find(m=>m.email_to==="ann@essai.test");
ok(resa && /Vos billets/.test(resa.body_html) && /gala\/places\/\?r=/.test(resa.body_html) && (resa.body_html.match(/gala\/billet\/\?c=/g)||[]).length===4, "confirmation à l'acheteur avec ses 4 billets et le lien de gestion");

// 5. Une seconde notification ne refait rien
const n1 = mails.length; await notifier();
ok(B().length===4 && mails.length===n1, "notification répétée : ni billets ni mails en double");

// 6. Le passage régulier : rien avant la date, le cadeau part quand elle arrive
await envoyerCadeauxDus(env);
ok(!mails.slice(n1).some(m=>m.email_to==="zoe@essai.test"), "passage avant le 24/12 : rien ne part");
s.prepare("UPDATE gala_billets SET envoi_le='2020-01-01T07:00:00.000Z' WHERE rang=2").run();
await envoyerCadeauxDus(env);
const cadeau = mails.slice(n1).find(m=>m.email_to==="zoe@essai.test");
ok(cadeau && /Ann Achat vous offre/.test(cadeau.subject) && /Joyeux Noël/.test(cadeau.body_html), "le cadeau part à sa date, avec le message");
ok(mails.slice(n1).some(m=>m.email_to==="ann@essai.test" && /cadeau/i.test(m.subject)), "l'acheteur est prévenu que le cadeau est parti");
const n2 = mails.length; await envoyerCadeauxDus(env);
ok(mails.length===n2, "le cadeau ne part qu'une fois");

// 7. La page du billet ne montre ni e-mail ni téléphone
bs = B();
r = await billet.onRequestGet({ request:get("/api/gala-billet?c="+bs[1].code), env });
j = await r.json();
ok(j.statut==="valide" && j.prenom==="Zoé" && j.de_la_part==="Ann Achat" && !JSON.stringify(j).includes("@"), "billet offert : nom, message, de la part de — aucune adresse");
r = await billet.onRequestGet({ request:get("/api/gala-billet?c=ZZZZZZZZZZZZZZZZZZZZZZ"), env });
ok(r.status===404, "un code inventé ne donne rien");

// 8. L'acheteur réattribue la place de l'invité déjà envoyée → nouveau code
const ancien = bs[2].code;
r = await gestion.onRequestPost({ request:post("/api/gala-billets",{r:jeton,id:bs[2].id,prenom:"Inès",nom:"Autre",email:"ines@essai.test"}), env });
j = await r.json();
ok(j.ok && j.nouveauCode && j.mail===true, "invité remplacé : nouveau code, billet envoyé à la nouvelle personne");
r = await billet.onRequestGet({ request:get("/api/gala-billet?c="+ancien), env });
ok(r.status===404, "l'ancien lien de l'invité ne vaut plus rien");
r = await gestion.onRequestPost({ request:post("/api/gala-billets",{r:jeton,id:bs[0].id,prenom:"X",nom:"Y"}), env });
ok(r.status===400, "la place de l'acheteur ne se cède pas");
r = await gestion.onRequestPost({ request:post("/api/gala-billets",{r:"mauvaisjetonmauvaisjeton",id:bs[2].id,prenom:"X",nom:"Y"}), env });
ok(r.status===404, "sans le bon jeton, aucune modification");

// 9. L'accueil à la porte
bs = B();
r = await entree.onRequestPost({ request:post("/api/gala-entree",{c:bs[1].code,jour:"23"}), env });
ok(r.status===403, "l'accueil est fermé sans le compte NBD");
r = await entree.onRequestPost({ request:post("/api/gala-entree",{c:bs[1].code,jour:"23"},adm), env });
j = await r.json(); ok(j.ok && j.billet.nom==="Zoé Cadeau", "entrée de Zoé le 23");
r = await entree.onRequestPost({ request:post("/api/gala-entree",{c:bs[1].code,jour:"23"},adm), env });
j = await r.json(); ok(!j.ok && j.raison==="deja" && j.le, "second passage : « déjà entré », avec l'heure");
r = await entree.onRequestPost({ request:post("/api/gala-entree",{c:bs[1].code,jour:"24"},adm), env });
j = await r.json(); ok(j.ok, "le pack fait aussi entrer le dimanche 24");
r = await gestion.onRequestPost({ request:post("/api/gala-billets",{r:jeton,id:bs[1].id,prenom:"Autre",nom:"Nom",email:"autre@essai.test"}), env });
ok(r.status===409, "un billet déjà passé à la porte ne change plus de nom");

// 10. Annulation par NBD : plus aucun billet ne fait entrer
const insc = s.prepare("SELECT id FROM gala_inscriptions").get().id;
await admin.onRequestPost({ request:post("/api/gala-admin",{id:insc,geste:"annule"},adm), env });
r = await entree.onRequestPost({ request:post("/api/gala-entree",{c:bs[3].code,jour:"23"},adm), env });
j = await r.json(); ok(!j.ok && j.raison==="invalide", "réservation annulée : billet refusé à la porte");
r = await billet.onRequestGet({ request:get("/api/gala-billet?c="+bs[3].code), env });
ok((await r.json()).statut==="invalide", "la page du billet annulé le dit");

// 11. Jauge et réinscription
s.prepare("UPDATE gala_inscriptions SET statut='reserve'").run();
const pl = await (await g.onRequestGet({ request:get("/api/gala"), env })).json();
ok(pl.places.pack.prises===4, "la jauge compte 4 places de pack");
r = await g.onRequestPost({ request:post("/api/gala",{prenom:"Ann",nom:"Achat",email:"ann@essai.test",telephone:"0470123456",langue:"fr"}), env });
ok((await r.json()).deja && s.prepare("SELECT COUNT(*) n FROM gala_inscriptions").get().n===1, "réinscription : pas de doublon");

// 12. L'ancien lien direct (GET) fonctionne encore, places à nommer plus tard
r = await g.onRequestPost({ request:post("/api/gala",{prenom:"Bob",nom:"Direct",email:"bob@essai.test",telephone:"0470000000",langue:"en"}), env });
const jb = s.prepare("SELECT jeton FROM gala_inscriptions WHERE email='bob@essai.test'").get().jeton;
r = await pay.onRequestGet({ request:new Request("https://nishman.be/api/gala-payer?r="+jb+"&f=gala&n=2"), env });
ok(r.status===302, "ancien lien GET : redirection vers le paiement");
globalThis.__meta={gala:jb}; globalThis.__montant="160.00"; await notifier();
const bb = s.prepare("SELECT b.type, b.prenom FROM gala_billets b JOIN gala_inscriptions i ON i.id=b.inscription_id WHERE i.email='bob@essai.test' ORDER BY rang").all();
ok(bb.length===2 && bb[0].type==="moi" && bb[0].prenom==="Bob" && bb[1].type==="invite" && !bb[1].prenom, "sans plan : la place de l'acheteur + un invité à nommer");

console.log(echecs ? "\n" + echecs + " ÉCHEC(S)" : "\nTout passe.");
process.exit(echecs ? 1 : 0);
