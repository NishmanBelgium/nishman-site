/* ==========================================================================
   /api/carnet — la seule porte du carnet de terrain.

   GET  ?partie=etat       l'état partagé : membres, visites, ajouts
   GET  ?partie=catalogue  les tournées du secteur demandé
   POST {action: ...}      connexion, visite, ajout, retrait, déconnexion,
                           et le versement du catalogue, réservé à la
                           direction

   Tout exige le cookie de carnet, sauf la connexion elle-même. Une réponse
   sans session ne dit pas « interdit » : elle dit « connectez-vous », parce
   qu'un commercial dont la session a expiré en trois mois doit comprendre
   en une seconde ce qu'il a à faire.
   ========================================================================== */

import { json, erreur, origineSure, freinerIp, compteAdmin } from "../_commun.js";
import {
  tables, ouvrir, fermer, membreConnecte, cookieCarnet, cookieCarnetEfface, texte,
} from "../_carnet.js";
import * as equipe from "../_carnet_equipe.js";
import * as journal from "../_carnet_journal.js";
import * as salons from "../_carnet_salons.js";
import * as planning from "../_carnet_planning.js";
import * as tournees from "../_carnet_tournees.js";
import * as notifs from "../_carnet_notifs.js";
import * as odoo from "../_carnet_odoo.js";
import * as nettoyage from "../_carnet_nettoyage.js";
import * as suivi from "../_carnet_suivi.js";
import * as showroom from "../_carnet_showroom.js";
import { regionsDuMembre } from "../_carnet_regions.js";

/** La table des codes postaux (servie avec le carnet), lue une fois par
 *  processus : elle place sur la carte un salon dont le code postal est
 *  encore inconnu de la base. */
let tableCp = null;
function chargeurCp(request, env) {
  return async () => {
    if (tableCp) return tableCp;
    if (!env.ASSETS) return null;
    const r = await env.ASSETS.fetch(new Request(new URL("/carnet/donnees/cp.json", request.url)));
    if (!r.ok) return null;
    tableCp = await r.json();
    return tableCp;
  };
}

/** La direction : le poste « direction » dans le carnet, ou un compte
 *  d'administration du site (Dilhan connectée à son espace). */
async function estDirection(membre, request, env) {
  if (membre && membre.direction) return true;
  return !!(await compteAdmin(request, env));
}
function interdit() { return json({ ok: false, raison: "direction" }, 403); }
function rendre(r) {
  if (r && r.erreur) return erreur(r.erreur, r.statut || 400, "carnet", r.proprietaire ? { proprietaire: r.proprietaire } : null);
  return json({ ok: true, ...r });
}

const STATUTS = ["", "vu", "cm", "rl", "no", "fe"];

/**
 * La première installation.
 *
 * Verser les tournées et créer les codes demande normalement une session
 * d'administration. Mais le tout premier versement a lieu avant qu'aucun
 * code n'existe : il faut donc une porte pour entrer dans une maison vide.
 *
 * Elle est étroite et se referme d'elle-même : tant que la table des
 * membres est vide, une requête venant du site peut verser les tournées et
 * créer les codes ; dès le premier code créé, plus jamais. Pendant cette
 * fenêtre il n'y a rien à lire — la lecture exige un code, et il n'en
 * existe aucun —, et la toute première installation crée les codes en
 * dernier, ce qui ferme la porte dans la minute.
 */
async function maisonVide(db) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM carnet_membres").first();
  return !r || Number(r.n) === 0;
}

async function peutInstaller(request, env) {
  if (await compteAdmin(request, env)) return true;
  if (!(await maisonVide(env.DB))) return false;
  return !(await freinerIp(env.DB, request, "carnet-install", 30, 10));
}

/* --- lecture ------------------------------------------------------------ */

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return erreur("Base indisponible.", 503, "base");
  await tables(env.DB);

  const membre = await membreConnecte(request, env.DB);
  if (!membre) return json({ ok: false, raison: "session" }, 401);

  const url = new URL(request.url);
  const partie = url.searchParams.get("partie") || "etat";

  if (partie === "equipe") {
    if (!(await estDirection(membre, request, env))) return interdit();
    return json({ ok: true, equipe: await equipe.liste(env.DB) });
  }

  if (partie === "journal") {
    const lignes = await journal.lire(env.DB, {
      depuis: url.searchParams.get("depuis"),
      membre: url.searchParams.get("membre"),
      objet: url.searchParams.get("objet"),
      objetId: url.searchParams.get("objet_id"),
      limite: url.searchParams.get("limite"),
      voirAcces: await estDirection(membre, request, env),
    });
    return json({ ok: true, journal: lignes });
  }

  if (partie === "planning") {
    const r = await planning.lire(env.DB, url.searchParams.get("du"), url.searchParams.get("au"));
    return rendre(r);
  }

  if (partie === "carte") {
    /* Depuis le 4/12/2026, tout le monde prospecte partout : la région n'est
     * plus qu'un filtre, choisi par chacun sur la carte. */
    const regions = regionsDuMembre(texte(url.searchParams.get("region"), 60));
    return json({ ok: true, region: regions.join(" | ") || null,
                  salons: await tournees.carte(env.DB, regions.length ? { regions, membre: membre.id } : {}),
                  heure: new Date().toISOString() });
  }

  if (partie === "notifs") return json({ ok: true, notifs: await notifs.lire(env.DB, membre.id) });

  /* Le showroom : toute l'équipe le voit (4/12/2026). */
  if (partie === "showroom") return rendre(await showroom.lire(env.DB, url.searchParams.get("du"), url.searchParams.get("au")));

  /* Les doublons probables : la direction tranche, rien n'est fusionné seul. */
  if (partie === "doublons") {
    if (!(await estDirection(membre, request, env))) return interdit();
    return json({ ok: true, doublons: await nettoyage.doublons(env.DB, Number(url.searchParams.get("limite")) || 200) });
  }

  if (partie === "salon-odoo") {
    const s = await env.DB.prepare("SELECT id, odoo_id FROM carnet_salons WHERE id = ?1")
      .bind(texte(url.searchParams.get("id"), 80)).first();
    if (!s) return json({ ok: false, raison: "inconnu" }, 404);
    try { return json({ ok: true, odoo: await odoo.ressources(env, env.DB, s) }); }
    catch (e) { return json({ ok: true, odoo: null, raison: "odoo" }); }
  }

  if (partie === "tournees") {
    return rendre(await tournees.lire(env.DB, url.searchParams.get("du"), url.searchParams.get("au")));
  }

  if (partie === "salons") {
    const vueS = url.searchParams.get("vue");
    if ((vueS === "retires" || vueS === "aattribuer") && !(await estDirection(membre, request, env))) {
      return json({ ok: false, raison: "direction" }, 403);
    }
    return json({ ok: true, salons: await salons.chercher(env.DB, {
      q: url.searchParams.get("q"), statut: url.searchParams.get("statut"),
      secteur: url.searchParams.get("secteur"), limite: url.searchParams.get("limite"),
      vue: url.searchParams.get("vue"), membre: membre.id,
      /* À trier : un commercial trie les salons libres et les siens ; la direction tout. */
      libresOuMiens: url.searchParams.get("vue") === "atrier" && !(await estDirection(membre, request, env)),
      region: url.searchParams.get("region") || undefined,
      manque: url.searchParams.get("manque") || undefined,
      situation: url.searchParams.get("situation") || undefined,
      avancement: url.searchParams.get("avancement") || undefined,
    }) });
  }

  if (partie === "salon") {
    const f = await salons.fiche(env.DB, url.searchParams.get("id"));
    if (!f) return json({ ok: false, raison: "inconnu" }, 404);
    return json({ ok: true, ...f });
  }

  if (partie === "catalogue") {
    const secteur = texte(url.searchParams.get("secteur"), 60);
    if (secteur) {
      const l = await env.DB.prepare(
        "SELECT secteur, titre, commercial, donnees, maj FROM carnet_catalogue WHERE secteur = ?1"
      ).bind(secteur).first();
      if (!l) return json({ ok: true, secteur: null });
      return json({
        ok: true,
        secteur: { id: l.secteur, titre: l.titre, commercial: l.commercial,
                   jours: JSON.parse(l.donnees), maj: l.maj },
      });
    }
    /* Sans secteur précis : la liste des secteurs et leur date, pour que la
     * page sache lesquels recharger sans rapatrier tout le catalogue. */
    const r = await env.DB.prepare(
      "SELECT secteur, titre, commercial, maj FROM carnet_catalogue ORDER BY secteur"
    ).all();
    return json({ ok: true, secteurs: (r && r.results) || [] });
  }

  /* Les relances dues (aujourd'hui ou en retard), avec le nom du salon :
   * l'écran « Aujourd'hui » les montre même hors du secteur chargé. */
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const [visites, ajouts, membres, relances, proprio] = await Promise.all([
    env.DB.prepare(
      "SELECT salon, statut, note, relance, par, le FROM carnet_visites"
    ).all(),
    salons.ajoutsTerrain(env.DB),
    env.DB.prepare(
      "SELECT id, nom, poste, secteur, couleur, actif FROM carnet_membres ORDER BY nom"
    ).all(),
    env.DB.prepare(
      "SELECT v.salon, v.relance, v.par, v.note, s.nom, s.adresse, s.cp, s.ville, s.tel " +
      "FROM carnet_visites v JOIN carnet_salons s ON s.id = v.salon " +
      "WHERE v.relance <> '' AND v.relance IS NOT NULL AND v.relance <= ?1 AND s.archive_le IS NULL " +
      "ORDER BY v.relance LIMIT 200"
    ).bind(aujourdhui).all(),
    env.DB.prepare("SELECT id, suivi_par FROM carnet_salons WHERE suivi_par IS NOT NULL AND archive_le IS NULL").all(),
  ]);

  /* Indexés par identifiant, jamais par code : le code ouvre la porte et
   * ne quitte pas le serveur. Les membres coupés restent dans la liste pour
   * que leurs anciennes notes gardent un nom. */
  /* Le rapprochement avec Odoo se refait tout seul, au plus deux fois par
   * jour, en arrière-plan de la première ouverture qui le trouve dû. */
  if (waitUntil && (await odoo.aRelier(env.DB))) {
    waitUntil(odoo.relier(env, env.DB, { chargerTable: chargeurCp(request, env) }).catch(() => {}));
  }

  const parId = {};
  for (const m of (membres && membres.results) || []) {
    parId[m.id] = { nom: m.nom, poste: m.poste || "commercial", secteur: m.secteur || "",
                    couleur: m.couleur || "", actif: Number(m.actif) === 1 };
  }

  /* Un client sans commande va chez son propriétaire ; sans propriétaire,
   * il attend dans « À attribuer » chez la direction (plus de régions). */
  const chargeDe = (d) => d.suivi_par || null;
  const proprietaires = {};
  for (const p of (proprio && proprio.results) || []) proprietaires[p.id] = p.suivi_par;

  return json({
    ok: true,
    moi: { id: membre.id, nom: membre.nom, secteur: membre.secteur, poste: membre.poste,
           direction: await estDirection(membre, request, env) },
    membres: parId,
    proprietaires,
    visites: (visites && visites.results) || [],
    ajouts,
    relances: ((relances && relances.results) || []).concat(
      /* Les clients sans commande depuis longtemps : chez celui qui les suit. */
      (await salons.dormants(env.DB, 150)).filter((d) => !(relances.results || []).some((r) => r.salon === d.id))
        .map((d) => ({ salon: d.id, relance: new Date().toISOString().slice(0, 10), par: chargeDe(d),
                       note: "Pas de commande depuis " + d.jours + " jours", nom: d.nom, adresse: d.adresse,
                       cp: d.cp, ville: d.ville, tel: d.tel, motif: "dormant" }))),
    avis: await notifs.nonLus(env.DB, membre.id),
    heure: new Date().toISOString(),
  });
}

/* --- écriture ----------------------------------------------------------- */

export async function onRequestPost({ request, env }) {
  if (!env.DB) return erreur("Base indisponible.", 503, "base");
  if (!origineSure(request)) return erreur("Requête refusée.", 403, "origine");
  await tables(env.DB);

  let corps;
  try { corps = await request.json(); }
  catch (e) { return erreur("Requête illisible.", 400, "corps"); }
  const action = String((corps && corps.action) || "");

  /* --- connexion : la seule action ouverte, donc la seule freinée ------- */
  if (action === "connexion") {
    if (await freinerIp(env.DB, request, "carnet", 12, 10)) {
      return erreur("Trop d'essais. Réessayez dans quelques minutes.", 429, "frein");
    }
    const code = texte(corps.code, 20).replace(/\D/g, "");
    if (code.length < 4) return json({ ok: false, raison: "code" }, 401);
    const m = await env.DB.prepare(
      "SELECT code, nom FROM carnet_membres WHERE code = ?1 AND actif = 1"
    ).bind(code).first();
    if (!m) return json({ ok: false, raison: "code" }, 401);
    const jeton = await ouvrir(env.DB, m.code);
    return json({ ok: true, nom: m.nom }, 200, { "set-cookie": cookieCarnet(jeton) });
  }

  if (action === "deconnexion") {
    await fermer(env.DB, request);
    return json({ ok: true }, 200, { "set-cookie": cookieCarnetEfface() });
  }

  /* --- versement du catalogue : direction seulement --------------------- */
  if (action === "catalogue") {
    if (!(await peutInstaller(request, env))) return json({ ok: false, raison: "reserve" }, 404);
    const secteur = texte(corps.secteur, 60);
    if (!secteur) return erreur("Secteur manquant.", 400, "secteur");
    if (!Array.isArray(corps.jours)) return erreur("Journées manquantes.", 400, "jours");
    await env.DB.prepare(
      "INSERT INTO carnet_catalogue (secteur, titre, commercial, donnees, maj) " +
      "VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(secteur) DO UPDATE SET " +
      "titre = excluded.titre, commercial = excluded.commercial, " +
      "donnees = excluded.donnees, maj = excluded.maj"
    ).bind(secteur, texte(corps.titre, 120), texte(corps.commercial, 120),
           JSON.stringify(corps.jours), new Date().toISOString()).run();
    return json({ ok: true, secteur, arrets: corps.jours.reduce(
      (n, j) => n + ((j && j.s && j.s.length) || 0), 0) });
  }

  if (action === "membres") {
    if (!(await peutInstaller(request, env))) return json({ ok: false, raison: "reserve" }, 404);
    if (!Array.isArray(corps.liste)) return erreur("Liste manquante.", 400, "liste");
    const lignes = corps.liste.map((m) => env.DB.prepare(
      "INSERT INTO carnet_membres (code, nom, secteur, actif, cree_le) " +
      "VALUES (?1, ?2, ?3, 1, ?4) ON CONFLICT(code) DO UPDATE SET " +
      "nom = excluded.nom, secteur = excluded.secteur, actif = 1"
    ).bind(texte(m.code, 20).replace(/\D/g, ""), texte(m.nom, 80),
           texte(m.secteur, 60), new Date().toISOString()));
    lignes.push(env.DB.prepare(
      "UPDATE carnet_membres SET id = 'm' || lower(hex(randomblob(6))), " +
      "poste = COALESCE(poste, 'commercial') WHERE id IS NULL"));
    await env.DB.batch(lignes);
    return json({ ok: true, membres: lignes.length - 1 });
  }

  /* --- à partir d'ici, il faut être du carnet --------------------------- */
  const membre = await membreConnecte(request, env.DB);
  if (!membre) return json({ ok: false, raison: "session" }, 401);
  const maintenant = new Date().toISOString();

  /* --- l'équipe : direction seulement ----------------------------------- */
  if (action.startsWith("equipe-")) {
    if (!(await estDirection(membre, request, env))) return interdit();
    if (action === "equipe-ajout") return rendre(await equipe.ajouter(env.DB, corps, membre.id));
    if (action === "equipe-modif") return rendre(await equipe.modifier(env.DB, corps, membre.id));
    if (action === "equipe-couper") return rendre(await equipe.couper(env.DB, corps.id, membre.id));
    if (action === "equipe-reactiver") return rendre(await equipe.reactiver(env.DB, corps.id, membre.id));
    if (action === "equipe-nouveau-code") return rendre(await equipe.nouveauCode(env.DB, corps.id, membre.id));
    return erreur("Action inconnue.", 400, "action");
  }

  /* --- planning et rendez-vous ----------------------------------------- */
  const PLANNING = {
    "planning": planning.poser, "planning-recopier": planning.recopier,
    "rdv-ajout": planning.ajouterRdv, "rdv-modif": planning.modifierRdv,
    "rdv-resultat": planning.resultatRdv, "rdv-archiver": planning.archiverRdv,
    "tournee-enregistrer": tournees.enregistrer, "tournee-archiver": tournees.archiver,
  };
  if (PLANNING[action]) {
    return rendre(await PLANNING[action](env.DB, corps, membre, await estDirection(membre, request, env)));
  }

  if (action === "visite") {
    const salon = texte(corps.salon, 80);
    if (!salon) return erreur("Salon manquant.", 400, "salon");
    /* Le suivi d'un salon appartient à son propriétaire (et à la direction).
     * Un commercial qui note la première visite d'un salon libre le prend. */
    const direction = await estDirection(membre, request, env);
    const fiche = await env.DB.prepare("SELECT id, suivi_par, avancement FROM carnet_salons WHERE id = ?1").bind(salon).first();
    if (fiche && !salons.peutSuivre(fiche, membre.id, direction)) return rendre(await salons.refusProprietaire(env.DB, fiche));
    if (fiche && !fiche.suivi_par && !direction) await salons.prendre(env.DB, salon, membre.id, "première visite");
    const statut = STATUTS.indexOf(String(corps.statut || "")) >= 0 ? String(corps.statut || "") : "";
    const note = texte(corps.note, 2000);
    /* Après une visite sans date choisie : rappel RELANCE_JOURS plus tard. */
    const relance = salons.relanceApresPassage(statut, texte(corps.relance, 10), String(corps.canal || ""));
    /* La fiche terrain (4/12/2026) : échantillons laissés, intérêt, showroom
     * proposé ; la visite fait avancer le salon. */
    const terrain = { echantillon: !!corps.echantillon, interesse: !!corps.interesse, showroom: !!corps.showroom };
    const avance = fiche ? suivi.apresVisite(statut, terrain, relance, fiche.avancement) : {};
    const cles = Object.keys(avance);
    const lot = [
      env.DB.prepare(
        "INSERT INTO carnet_visites (salon, statut, note, relance, par, le) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(salon) DO UPDATE SET " +
        "statut = excluded.statut, note = excluded.note, relance = excluded.relance, " +
        "par = excluded.par, le = excluded.le"
      ).bind(salon, statut, note, relance, membre.id, maintenant),
      /* L'historique garde tout, même quand l'état courant est écrasé. */
      journal.noter(env.DB, membre.id, "salon", salon, "visite", null,
        { statut, note, relance, ...terrain, ...avance }, { statut, note, le: maintenant }),
    ];
    if (cles.length) {
      lot.push(env.DB.prepare("UPDATE carnet_salons SET " + cles.map((k, i) => k + " = ?" + (i + 2)).join(", ") +
        ", maj = ?" + (cles.length + 2) + " WHERE id = ?1").bind(salon, ...cles.map((k) => avance[k]), maintenant));
    }
    await env.DB.batch(lot);
    return json({ ok: true, le: maintenant });
  }

  if (action === "ajout") {
    return rendre(await salons.ajouter(env.DB, corps, membre.id, { chargerTable: chargeurCp(request, env) }));
  }
  if (action === "salon-modif") {
    return rendre(await salons.modifier(env.DB, corps, membre.id, await estDirection(membre, request, env)));
  }
  /* Le propriétaire (4/12/2026) : se prendre un salon libre, le rendre avec
   * un motif ; attribuer ou transférer, c'est la direction. */
  if (action === "salon-prendre") return rendre(await salons.prendre(env.DB, texte(corps.id, 80), membre.id));
  if (action === "salon-rendre") {
    return rendre(await salons.rendreSalon(env.DB, corps, membre.id, await estDirection(membre, request, env)));
  }
  /* Le showroom : toute l'équipe pose, déplace, reçoit (4/12/2026). */
  if (action === "showroom-ajout") return rendre(await showroom.ajouter(env.DB, corps, membre));
  if (action === "showroom-modif") return rendre(await showroom.modifier(env.DB, corps, membre));
  if (action === "showroom-resultat") return rendre(await showroom.resultat(env.DB, corps, membre));
  if (action === "showroom-annuler") return rendre(await showroom.annuler(env.DB, corps, membre));
  /* Le résultat d'une relance : le propriétaire ou la direction. */
  if (action === "relance-resultat") {
    return rendre(await suivi.resultatRelance(env.DB, corps, membre, await estDirection(membre, request, env)));
  }

  /* Le nettoyage (4/12/2026) : direction seulement. */
  if (action === "salon-fusion" || action === "pas-doublon" || action === "salons-lot") {
    if (!(await estDirection(membre, request, env))) return interdit();
    if (action === "salon-fusion") return rendre(await nettoyage.fusionner(env.DB, corps, membre.id));
    if (action === "pas-doublon") return rendre(await nettoyage.pasDoublon(env.DB, corps, membre.id));
    return rendre(await nettoyage.lot(env.DB, corps, membre.id));
  }
  if (action === "salon-suivi") {
    if (!(await estDirection(membre, request, env))) return interdit();
    return rendre(await salons.transferer(env.DB, corps, membre.id));
  }
  if (action === "avis-lus") return rendre(await notifs.marquerLus(env.DB, membre.id, corps.ids));
  if (action === "odoo-relier") {
    if (!(await estDirection(membre, request, env))) return interdit();
    return rendre(await odoo.relier(env, env.DB, { chargerTable: chargeurCp(request, env) }));
  }

  if (action === "retrait") {
    const id = texte(corps.id, 80);
    if (!id) return erreur("Identifiant manquant.", 400, "id");
    return rendre(await salons.archiver(env.DB, id, membre.id, corps.motif, await estDirection(membre, request, env)));
  }
  if (action === "salon-remettre") {
    return rendre(await salons.remettre(env.DB, texte(corps.id, 80), membre.id,
                                        await estDirection(membre, request, env)));
  }
  if (action === "salon-garder") return rendre(await salons.garder(env.DB, texte(corps.id, 80), membre.id));

  return erreur("Action inconnue.", 400, "action");
}

export async function onRequest() {
  return json({ ok: false, raison: "methode" }, 405);
}
