/* ==========================================================================
   UNE SEULE ADRESSE

   Le site a vécu quelque temps à deux adresses : nishman.be, qui servait
   l'ancien site, et nouveau.nishman.be, qui servait celui-ci. Depuis la
   bascule, les deux pointent vers le même contenu — et c'est précisément
   ce qu'il ne faut pas laisser durer.

   Deux adresses pour un même site, Google appelle cela du contenu
   dupliqué. Il en choisit une, parfois la mauvaise, répartit la
   réputation entre les deux, et il faut des mois pour défaire ce que
   quelques semaines ont installé. Les balises canoniques désignent déjà
   nishman.be, mais une canonique est un conseil ; une redirection est
   une règle.

   Toute adresse autre que nishman.be renvoie donc ici, définitivement,
   vers nishman.be — en gardant le chemin et les paramètres, pour qu'un
   lien partagé vers une fiche produit tombe sur la bonne fiche et non
   sur l'accueil.

   Les adresses de prévisualisation (*.pages.dev) sont épargnées : elles
   servent à regarder un déploiement avant qu'il ne parte, et les
   rediriger reviendrait à les supprimer.
   ========================================================================== */

import { campagneOuvre } from "./_acces_prix.js";

const CANONIQUE = "nishman.be";

function aLaisser(hote) {
  return hote === CANONIQUE
    || hote.endsWith(".pages.dev")      // prévisualisation d'un déploiement
    || hote === "localhost"
    || hote.startsWith("127.0.0.1");
}

export async function onRequest(contexte) {
  const url = new URL(contexte.request.url);
  const hote = url.hostname.toLowerCase();

  /* L'offre pro de janvier 2027 s'ouvre en avance sur les adresses de
   * prévisualisation, pour qu'on puisse la regarder et la tester avant le
   * 1er janvier (_offre_janvier.js). Jamais sur nishman.be : une
   * prévisualisation et la production ne partagent pas le même isolat. */
  if (hote.endsWith(".nishman-site.pages.dev")) globalThis.__ESSAI_OFFRE_JANVIER__ = true;
  // Même chose pour la commande automatique (_automatiques.js, ouverte()).
  if (hote.endsWith(".nishman-site.pages.dev")) globalThis.__ESSAI_AUTOMATIQUE__ = true;

  if (!aLaisser(hote)) {
    url.hostname = CANONIQUE;
    url.protocol = "https:";
    url.port = "";
    /* 301 et non 302 : on veut que les moteurs transfèrent la
     * réputation de l'ancienne adresse vers la nouvelle, ce qu'une
     * redirection temporaire ne fait pas. */
    return Response.redirect(url.toString(), 301);
  }

  /* Une pub salons ne doit jamais faire atterrir sur la page de connexion (Dilhan, 17/12/2026) : le salon qui
   * tombe sur la pub voit d'abord les prix pro, le compte se crée ensuite depuis le catalogue. Les annonces du
   * 16/12 pointaient vers /pro/connexion/?creer : on les renvoie sur /produits/ avec la même étiquette, qui ouvre
   * les prix. Seules les étiquettes « ads-… » qui ouvrent les prix sont concernées ; la connexion normale ne
   * bouge pas. */
  const chemin = url.pathname.replace(/\/+$/, "") + "/";
  const c = url.searchParams.get("c") || "";
  if (chemin === "/pro/connexion/" && c.toLowerCase().startsWith("ads-") && campagneOuvre(c)) {
    const cible = new URL("/produits/", url);
    cible.searchParams.set("c", c);
    const lang = url.searchParams.get("lang");
    if (lang) cible.searchParams.set("lang", lang);
    return Response.redirect(cible.toString(), 302);
  }

  const reponse = await contexte.next();

  /* Bandeau Trustpilot en bas des pages publiques (NBD, 19/12/2026) : un seul script, ajouté ici plutôt que
   * dans chaque page, pour que les pages générées (fiches boutique) l'aient aussi. Le script ne fait rien
   * sur une page sans pied de page. Outils internes exclus. */
  const type = reponse.headers.get("content-type") || "";
  if (type.includes("text/html") && !/^\/(carnet|impression|outils|pro\/espace|essais)\//.test(chemin)) {
    try {
      return new HTMLRewriter().on("body", {
        element(e) { e.append('<script src="/assets/js/trustpilot-bandeau.js?v=1" defer></script>', { html: true }); },
      }).transform(reponse);
    } catch (e) { return reponse; }
  }
  return reponse;
}
