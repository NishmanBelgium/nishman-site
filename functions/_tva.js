/* ==========================================================================
   TVA — appliquer une vérification VIES à un compte.

   Un seul endroit décide quand on vérifie, ce qu'on enregistre et ce qui
   ouvre droit à l'autoliquidation. L'inscription, le bouton « vérifier » et
   la commande passent tous par ici : sans cela, trois règles légèrement
   différentes finiraient par cohabiter.
   ========================================================================== */

import { verifier, aRevalider } from "./_vies.js";
import { chercherEntreprise, consigne } from "./_registre_fr.js";

/**
 * Notre propre numéro, envoyé à VIES comme requérant pour obtenir le numéro
 * de consultation qui fait preuve. Il n'a rien de secret — il figure sur
 * chaque facture — mais il reste réglable par variable au cas où.
 */
function notreNumero(env) {
  return (env && env.TVA_NBD) || "BE0817750283";
}

/**
 * Un numéro belge ne donne jamais lieu à autoliquidation : la vente est
 * intérieure, la TVA belge s'applique. On vérifie quand même — savoir qu'un
 * numéro client est radié est une information utile — mais le résultat ne
 * change pas le régime.
 */
const STATUTS_EXONERANTS = [
  "valide",          // le registre européen a confirmé, preuve à l'appui
  "valide_ancien",   // confirmé récemment, registre momentanément muet
  "valide_manuel",   // vérifié autrement par NBD, numéro de consultation saisi

  /* Confirmé par la seconde porte du registre, celle qui ne délivre pas
   * de numéro de consultation (voir _vies.js). Il exonère : c'est bien le
   * registre officiel qui a confirmé la conformité du numéro, et la porte
   * qui donne la preuve est refusée à nos serveurs — ce n'est pas la
   * France, c'est le registre qui éconduit les centres de données :
   * mesuré le 18 novembre, voir le cadre de correction dans _vies.js.
   * Il reste
   * distinct pour que NBD puisse compléter la preuve à loisir, et le
   * tableau de bord les liste. */
  "valide_sans_preuve",
];

export function ouvreDroitAExoneration(pays, statut) {
  return (pays === "FR" || pays === "LU")
      && STATUTS_EXONERANTS.indexOf(String(statut || "")) !== -1;
}

export { STATUTS_EXONERANTS };

/**
 * Vérifie et enregistre. Ne lève jamais : une panne de VIES ne doit bloquer
 * ni une inscription ni une commande.
 *
 * @returns {statut, valide, verifie_le, preuve, nom, motif}
 */
export async function controlerEtEnregistrer(db, compte, env, options) {
  /* UN SIRET NE PART JAMAIS AU REGISTRE EUROPÉEN (1er décembre 2026).
   *
   * Un compte français sans numéro de TVA lu — franchise en base, ou
   * registre français muet le jour de l'inscription — partait ici au VIES
   * avec son SIRET. Le VIES répond « inconnu » en 40 ms, et le compte
   * passait « invalide » : 33 salons affichaient « Numéro inconnu du
   * registre européen » alors que la France les connaît. 27 sont en
   * franchise (aucun numéro, c'est normal), 6 ont un vrai numéro que le
   * site n'avait pas su lire. C'est la France qu'il faut interroger
   * d'abord ; le VIES ne voit que le numéro qu'elle déclare. */
  let dejaVerifie = null;
  const tvaSaisie = String(compte.tva || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (String(compte.pays || "").toUpperCase() === "FR"
      && (!tvaSaisie || /^[0-9]{9}([0-9]{5})?$/.test(tvaSaisie))) {
    const siret = String(compte.siret || "").replace(/[^0-9]/g, "") || tvaSaisie;
    if (!siret) return { statut: "jamais", valide: false, motif: "aucun_numero" };
    const registre = await chercherEntreprise(siret);
    const k = consigne(registre);
    const muet = !registre || registre.etat === "indisponible";
    const avant = String(compte.tva_statut || "");

    /* Un registre muet n'efface pas une réponse déjà donnée (Tiger barber,
     * 1/12 : « sans_numero » le matin, « indisponible » au premier clic). */
    if (muet && ["sans_numero", "a_corriger"].includes(avant)) {
      return { statut: avant, valide: false, verifie_le: compte.tva_verifiee_le || "",
               preuve: "", nom: compte.tva_nom || "", motif: compte.tva_motif || "",
               chemin: "registre français" };
    }

    /* LE REGISTRE FRANÇAIS EN 429, ET LE NUMÉRO CANDIDAT.
     *
     * Il répond 429 à Cloudflare par moments (adresses partagées). Le
     * numéro intracommunautaire se CALCULE depuis le SIREN — la formule
     * retirée le 18 novembre — mais un calcul n'est pas une preuve : il
     * invente un numéro à qui n'en a pas, et rate les clés alphabétiques.
     * La réponse est de ne jamais l'écrire sur sa seule foi : on le
     * présente au registre européen, par le relais, et on ne l'enregistre
     * que s'il le CONFIRME. Un salon en franchise n'est pas inscrit au
     * VIES : son candidat est refusé et rien ne change. Une clé
     * alphabétique est refusée aussi, et attend le registre français. */
    if (muet && options && options.relais && siret.length >= 9) {
      const siren = siret.slice(0, 9);
      const cleTva = String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, "0");
      const candidat = "FR" + cleTva + siren;
      const rc = await verifier(candidat, compte.pays, notreNumero(env), options);
      if (rc.statut === "valide" || rc.statut === "valide_sans_preuve") {
        try {
          await db.prepare("UPDATE comptes SET tva = ?, siret = COALESCE(siret, ?) WHERE id = ?")
            .bind(candidat, siret.length === 14 ? siret : null, compte.id).run();
        } catch (e) { /* la validation s'écrit quand même ci-dessous */ }
        compte = { ...compte, tva: candidat };
        dejaVerifie = rc;
      }
    }

    if (dejaVerifie) {
      /* confirmé par le registre européen : on enregistre ci-dessous */
    } else if (k.suite === "a_verifier" && k.tva) {
      try {
        await db.prepare("UPDATE comptes SET tva = ?, siret = COALESCE(siret, ?) WHERE id = ?")
          .bind(k.tva, siret.length === 14 ? siret : null, compte.id).run();
      } catch (e) { /* le contrôle continue avec le numéro trouvé */ }
      compte = { ...compte, tva: k.tva };
    } else {
      const statut = muet ? "indisponible" : k.suite;
      const motif = muet ? "registre français muet (" + ((registre && registre.motif) || "?") + ")"
                         : String(k.message || "").slice(0, 400);
      const maintenant = new Date().toISOString();
      try {
        await db.prepare(
          "UPDATE comptes SET tva_valide = 0, tva_statut = ?, tva_verifiee_le = ?, " +
          "tva_preuve = NULL, tva_nom = COALESCE(?, tva_nom), tva_motif = ? WHERE id = ?"
        ).bind(statut, maintenant, k.nom || null, motif, compte.id).run();
      } catch (e) { /* rendu quand même, réécrit au prochain tour */ }
      return { statut, valide: false, verifie_le: maintenant, preuve: "", nom: k.nom || "",
               motif, chemin: "registre français" };
    }
  }

  const numero = compte.tva || compte.siret || "";
  if (!numero) {
    return { statut: "jamais", valide: false, motif: "aucun_numero" };
  }

  const r = dejaVerifie || await verifier(numero, compte.pays, notreNumero(env), options);
  const etaitManuel = String(compte.tva_statut || "") === "valide_manuel";

  // Une validation posée à la main par NBD n'est pas une donnée que le
  // contrôle automatique peut effacer à la légère :
  //   - le registre confirme     → on adopte sa preuve, qui vaut mieux ;
  //   - le registre ne répond pas → on garde la validation manuelle ;
  //   - le registre DÉMENT       → il gagne. La saisie manuelle palliait un
  //     silence, pas un démenti ; continuer à facturer hors taxe un numéro
  //     radié ferait porter le redressement à NBD.
  if (etaitManuel && r.statut === "indisponible") {
    return {
      statut: "valide_manuel", valide: true,
      verifie_le: compte.tva_verifiee_le || "",
      preuve: compte.tva_preuve || "", nom: compte.tva_nom || "",
      motif: "registre muet, validation manuelle conservée",
    };
  }

  /* « valide_sans_preuve » vaut exonération, donc tva_valide à 1 : sans
   * cela le compte serait exonéré par ouvreDroitAExoneration mais marqué
   * non valide, et les deux lectures se contrediraient. */
  const valide = (r.statut === "valide" || r.statut === "valide_sans_preuve") ? 1 : 0;
  const motif = (etaitManuel && r.statut === "invalide")
    ? "le registre a démenti une validation manuelle"
    : (r.motif || null);

  try {
    await db.prepare(`
      UPDATE comptes
         SET tva_valide = ?, tva_statut = ?, tva_verifiee_le = ?,
             tva_preuve = ?, tva_nom = ?, tva_motif = ?
       WHERE id = ?
    `).bind(
      valide, r.statut, r.verifie_le || new Date().toISOString(),
      r.preuve || null, r.nom || null, motif,
      compte.id,
    ).run();
  } catch (e) {
    // L'écriture a échoué : on rend quand même le résultat, le calcul en
    // cours doit pouvoir s'appuyer dessus. Il sera réécrit au prochain tour.
  }

  return {
    statut: r.statut,
    valide: !!valide,
    verifie_le: r.verifie_le,
    preuve: r.preuve || "",
    nom: r.nom || "",
    motif: motif || "",
    /* Par quelle porte du registre la réponse est arrivée. Sans cette
     * ligne, un diagnostic revient à deviner : les deux portes rendent
     * des motifs qui se ressemblent, et l'on cherche longtemps. */
    chemin: r.chemin || "porte principale",
  };
}

/**
 * Le contrôle à faire avant d'engager une commande.
 *
 * L'autoliquidation se justifie au moment de la vente : un numéro radié
 * depuis le dernier contrôle n'ouvre plus aucun droit. On revérifie donc
 * quand le contrôle date, mais on ne refait pas l'appel à chaque page.
 *
 * Et si VIES ne répond pas alors que le compte était validé récemment, on
 * conserve la validation : la preuve de la semaine passée reste opposable,
 * et punir le client d'une panne européenne serait injuste.
 */
export async function controlerSiBesoin(db, compte, env) {
  const etaitValide = !!compte.tva_valide;

  /* Ce que l'on rend quand on renonce à interroger le registre : l'état
   * déjà connu du compte, tel qu'il est enregistré. */
  const connu = () => ({
    valide: etaitValide, statut: compte.tva_statut || "", rafraichi: false,
    preuve: compte.tva_preuve || "",
    /* Le motif voyage avec le statut depuis le 7 novembre 2026. Sans lui,
     * l'appelant savait que le registre n'avait pas tranché mais pas
     * pourquoi — et donc pas s'il valait la peine de redemander. C'est
     * exactement ce qui manquait pour rattraper la commande de Hair
     * bodega, refusée par un MS_MAX_CONCURRENT_REQ. */
    motif: compte.tva_motif || "",
  });

  if (!aRevalider(compte.tva_verifiee_le, compte.tva_statut)) return connu();

  /* LE BUDGET, et pourquoi il prime sur l'exactitude.
   *
   * Les trois appelants de cette fonction — l'affichage du panier, la
   * demande de devis, le paiement — ont tous un client qui attend devant
   * son écran. Aucun ne peut se permettre les vingt-cinq secondes que le
   * registre européen peut prendre quand il est engorgé.
   *
   * On lui accorde donc trois secondes, pas davantage, et on repart avec
   * ce qu'on sait déjà si elles ne suffisent pas. Ce n'est pas un pis-
   * aller : le pire que l'on risque est de facturer la TVA belge à un
   * client qui aurait pu en être exonéré — une facture à corriger, ce
   * qui se fait. L'autre branche de l'alternative était une commande
   * perdue et un client devant un message d'erreur, ce qui ne se corrige
   * pas.
   *
   * La vérification repartira d'elle-même au prochain passage, et le
   * contrôle manuel depuis /pro/tva/ reste entier : il n'a pas de budget,
   * lui, parce que personne n'attend derrière. */
  const BUDGET_MS = 3000;

  const course = Promise.race([
    controlerEtEnregistrer(db, compte, env, { tentatives: 1, delaiMs: 2500 }),
    new Promise((resoudre) => setTimeout(() => resoudre(null), BUDGET_MS)),
  ]);

  const r = await course;
  if (!r) return connu();

  if (r.statut === "indisponible" && etaitValide) {
    return { valide: true, statut: "valide_ancien", rafraichi: false,
             preuve: compte.tva_preuve || "", motif: r.motif || "" };
  }
  return { valide: r.valide, statut: r.statut, rafraichi: true,
           preuve: r.preuve, motif: r.motif || "" };
}
