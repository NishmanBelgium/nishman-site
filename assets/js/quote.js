/* ==========================================================================
   DEMANDE DE DEVIS — page /devis/
   Lit le panier et les coordonnées (localStorage, partagés avec le catalogue),
   compose le document, puis l'envoie à /api/devis, qui le relaie au script
   enregistre la ligne et expédie le devis par e-mail au client + copie NBD.
   ========================================================================== */

(function () {
  "use strict";

  const ASSET_V = "464";

  // Mêmes conditions commerciales que le catalogue.
  //
  // Frais de port en euros HT, par pays de livraison. Au-delà du seuil le
  // transport est offert ; en dessous il est facturé au forfait. Il n'y a
  // plus de minimum de commande : une petite commande est possible, elle
  // paie simplement son transport. Le retrait à Binche ne coûte rien.
  const PORT = {
    BE: { seuil: 300, forfait: 10 },
    FR: { seuil: 500, forfait: 15 },
    LU: { seuil: 500, forfait: 15 },
  };

  // Janvier 2027 : le port offert descend à 300 € HT en France et au Luxembourg, comme côté
  // serveur (functions/_calcul.js). S'éteint seul le 1er février.
  const PORT_JANVIER = (Date.now() >= Date.UTC(2026, 11, 31, 23) && Date.now() < Date.UTC(2027, 0, 31, 23))
    || /\.nishman-site\.pages\.dev$/.test(location.hostname);
  if (PORT_JANVIER) PORT.FR.seuil = PORT.LU.seuil = 300;
  const PAYS_CODE = { Belgique: "BE", France: "FR", Luxembourg: "LU" };

  // Le seuil s'apprécie sur le montant commandé, AVANT remise : le code
  // promo ne fait pas perdre une livraison déjà acquise.
  function fraisDePort(pays, montant, retrait) {
    if (retrait) return 0;
    const regle = PORT[PAYS_CODE[pays]] || PORT.BE;
    return montant >= regle.seuil ? 0 : regle.forfait;
  }

  // ---------- Code promo ----------
  //
  // Les conditions de FIRST10 ne sont PAS décidées ici : elles le sont dans
  // functions/_calcul.js, côté serveur, qui est seul juge au moment de la
  // commande. Ce qui suit n'est qu'un reflet, et il doit rester fidèle :
  // un devis qui annonce une remise que la commande refusera ensuite est
  // pire que pas de remise du tout.
  //
  // Il n'y a qu'une condition, et c'est d'être servi une fois : pas de
  // minimum, dix euros suffisent. Cette page ne peut pas la vérifier — elle
  // est publique, elle ne sait pas qui la consulte — mais elle la dit, dans
  // le message comme sur la ligne du document. Le serveur tranche au moment
  // de la commande.
  //
  // CE QUE « UNE FOIS » VEUT DIRE CHANGE EN DÉCEMBRE 2026. Toute l'année,
  // c'est la première commande du compte. Du 1er au 31 décembre, la remise
  // est ouverte à tous les salons, une fois chacun dans le mois (décision
  // du 27/11/2026). Les deux jeux de phrases ci-dessous disent l'un ou
  // l'autre selon la date, parce qu'un devis qui annonce « votre première
  // commande » à un client fidèle lui dit qu'il n'y a pas droit — alors
  // qu'il y a droit.
  const PROMO_CODE = "FIRST10";

  /* LE TAUX EST DATÉ, ET C'EST UN MIROIR DE functions/_calcul.js.
     Décembre 2026 : −15 % sur la première commande, du 1er au 31. Le reste
     de l'année : −10 %. Le serveur fait foi et renvoie `promo_taux` ; cette
     page doit annoncer le même chiffre, sinon le devis promet une remise
     que la commande corrigera. TOUTE MODIFICATION ICI DOIT Y ÊTRE REPORTÉE.
     Bruxelles est à UTC+1 en décembre : minuit ici, 23 h la veille en UTC. */
  const PROMO_DEBUT = Date.UTC(2026, 10, 30, 23, 0, 0);
  const PROMO_FIN   = Date.UTC(2026, 11, 31, 23, 0, 0);
  function promoTaux(t) {
    t = Number(t || Date.now());
    return (t >= PROMO_DEBUT && t < PROMO_FIN) ? 0.15 : 0.10;
  }
  const PROMO_RATE = promoTaux();
  /* Le pourcentage écrit dans les cinq langues : jamais un « 10 » en dur. */
  const PCT = Math.round(PROMO_RATE * 100);
  /* Vrai pendant l'opération de décembre : miroir de `remisePourTous`. */
  const POUR_TOUS = PROMO_RATE !== 0.10;
  /* EN DÉCEMBRE, AUCUN NOM DE CODE N'EST AFFICHÉ. Deux noms sont acceptés
     (FIRST10 et DECEMBRE15) et le serveur n'en renvoie qu'un : écrire un
     nom ici, c'est prendre le risque qu'il ne soit pas celui que le client
     a tapé ni celui que sa confirmation affichera. La remise se dit très
     bien sans son matricule. */
  const PROMO_T = POUR_TOUS ? {
    fr: { label: "Code promo (facultatif)",
          ok: `Code appliqué : −${PCT} % sur votre commande`,
          bad: "Ce code promo n'est pas reconnu", line: `Remise −${PCT} % (une fois par salon)` },
    en: { label: "Promo code (optional)",
          ok: `Code applied: −${PCT}% on your order`,
          bad: "This promo code is not recognised", line: `−${PCT}% discount (once per salon)` },
    nl: { label: "Kortingscode (optioneel)",
          ok: `Code toegepast: −${PCT}% op uw bestelling`,
          bad: "Deze kortingscode is niet geldig", line: `Korting −${PCT}% (één keer per salon)` },
    de: { label: "Aktionscode (optional)",
          ok: `Code angewendet: −${PCT} % auf Ihre Bestellung`,
          bad: "Dieser Aktionscode ist ungültig", line: `Rabatt −${PCT} % (einmal pro Salon)` },
    tr: { label: "Promosyon kodu (isteğe bağlı)",
          ok: `Kod uygulandı: siparişinizde −%${PCT}`,
          bad: "Bu promosyon kodu geçerli değil", line: `−%${PCT} indirim (salon başına bir kez)` },
  } : {
    fr: { label: "Code promo (facultatif)",
          ok: `Code FIRST10 appliqué : −${PCT} % sur votre première commande`,
          bad: "Ce code promo n'est pas reconnu", line: `Remise FIRST10 (−${PCT} %, 1re commande)` },
    en: { label: "Promo code (optional)",
          ok: `FIRST10 applied: −${PCT}% on your first order`,
          bad: "This promo code is not recognised", line: `FIRST10 discount (−${PCT}%, first order)` },
    nl: { label: "Kortingscode (optioneel)",
          ok: `FIRST10 toegepast: −${PCT}% op uw eerste bestelling`,
          bad: "Deze kortingscode is niet geldig", line: `Korting FIRST10 (−${PCT}%, 1e bestelling)` },
    de: { label: "Aktionscode (optional)",
          ok: `FIRST10 angewendet: −${PCT} % auf Ihre erste Bestellung`,
          bad: "Dieser Aktionscode ist ungültig", line: `Rabatt FIRST10 (−${PCT} %, 1. Bestellung)` },
    tr: { label: "Promosyon kodu (isteğe bağlı)",
          ok: `FIRST10 uygulandı: ilk siparişinizde −%${PCT}`,
          bad: "Bu promosyon kodu geçerli değil", line: `FIRST10 indirimi (−%${PCT}, ilk sipariş)` },
  };
  function promoT() { return PROMO_T[LANG] || PROMO_T.fr; }
  /* Miroir de `codeReconnu` dans functions/_calcul.js. Deux noms donnent la
     même remise : FIRST10, qui ne meurt jamais parce qu'il circule, et
     DECEMBRE15, annoncé dans le mailing de décembre. Les accents, les
     espaces et les tirets tombent avant comparaison — un code refusé pour
     un accent fait écrire au service commercial. SI UN NOM EST AJOUTÉ
     CÔTÉ SERVEUR, IL DOIT L'ÊTRE ICI : sinon cette page annonce « code non
     reconnu » sur un code que la commande acceptera. */
  const PROMO_NOMS = [PROMO_CODE, "DECEMBRE15"];
  function promoValide(v) {
    const n = String(v || "")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .trim().toUpperCase().replace(/[\s-]/g, "");
    return PROMO_NOMS.includes(n);
  }
  /* L'état du code pour ce devis : "ok", "inconnu", ou "" quand aucun code
     n'est saisi. Le serveur reste seul juge — il vérifie en plus que c'est
     bien une première commande, ce que cette page ne peut pas savoir. */
  function promoEtat(code, brut) {
    const saisi = String(code || "").trim();
    if (!saisi) return "";
    if (!promoValide(saisi)) return "inconnu";
    return brut > 0 ? "ok" : "";
  }
  // Doit correspondre EXACTEMENT à STORAGE_KEY de catalog.js
  const SEL_KEY = "nishman_selection_v1";
  const SEL_KEYS_FALLBACK = ["nishman-selection", "nishman_selection"];
  const CLIENT_KEY = "nishman-client";
  const LANG_KEY = "nishman-lang";

  const LANGS = ["fr", "en", "nl", "de", "tr"];
  const LANG = LANGS.includes(localStorage.getItem(LANG_KEY)) ? localStorage.getItem(LANG_KEY) : "fr";

  // ---------- Traductions de la page ----------
  const I18N = {
    fr: {
      back: "Retour au catalogue", step1: "Étape 1 sur 2", step2: "Étape 2 sur 2",
      formtitle: "Vos coordonnées professionnelles",
      formlead: "Nous vendons exclusivement aux professionnels. Ces informations figureront sur votre devis.",
      first: "Prénom", last: "Nom", company: "Nom du salon / société",
      vat: "Numéro d'entreprise / TVA", phone: "Téléphone", email: "E-mail",
      vatLen: (n, r) => `Le numéro de TVA doit comporter ${n} caractères après le préfixe (${r} saisis).`,
      vatSiren: "Il manque les 2 caractères de clé à placer DEVANT votre SIREN. Votre numéro de TVA s'écrit FR + 2 caractères + les 9 chiffres du SIREN.",
      vatHint: (n) => `${n} caractères attendus`,
      street: "Adresse (rue et numéro)", zip: "Code postal", city: "Ville", country: "Pays",
      shipMode: "Mode de réception", shipDelivery: "Livraison", shipPickup: "Retrait à Binche",
      paysBE: "Belgique", paysFR: "France", paysLU: "Luxembourg",
      loginTitle: "Connectez-vous pour envoyer votre demande",
      loginText: "Votre sélection est conservée. Connectez-vous ou créez votre compte professionnel : vous reviendrez ici avec vos coordonnées déjà remplies.",
      loginBtn: "Se connecter", createBtn: "Créer mon compte",
      shipFee: "Frais de livraison", shipFree: "Livraison offerte", subTotal: "Sous-total HT",
      portManque: (m, seuil) => `Ajoutez ${m} pour que la livraison soit offerte (à partir de ${seuil} HT).`,
      cont: "Continuer", saved: "Vos coordonnées sont conservées sur cet appareil pour vos prochaines demandes.",
      doctitle: "DEMANDE DE DEVIS", ref: "Référence", date: "Date", client: "Client",
      thProd: "Produit", thEan: "EAN", thU: "Unités", thB: "Cartons", thTot: "Total pièces",
      thPu: "P.U. HT", thSub: "Sous-total", totalht: "Total HT",
      legal: "Document non contractuel — sous réserve de confirmation, de disponibilité et de validation des conditions par NBD Distribution SRL. Prix hors TVA, hors frais de livraison éventuels. Validité indicative : 30 jours.",
      send: "Envoyer ma demande de devis", sending: "Envoi en cours...",
      print: "Imprimer / PDF", edit: "Modifier mes coordonnées",
      fromAccount: "Ces informations viennent de votre compte professionnel. Vous pouvez les modifier ici pour cette commande seulement.",
      editAccount: "Les changer définitivement",
      required: "Merci de compléter les champs surlignés.",
      bademail: "L'adresse e-mail ne semble pas valide.",
      empty: "Votre panier est vide. Retournez au catalogue pour composer votre demande.",
      sendfail: "L'envoi a échoué. Vérifiez votre connexion et réessayez, ou imprimez le devis et transmettez-le à contact@nishman.be.",
      sendfail_tech: "L'envoi n'a pas abouti pour une raison technique de notre côté — votre connexion n'est pas en cause et réessayer ne changera rien. Imprimez le devis et transmettez-le à contact@nishman.be : nous le traiterons à la main.",
      donetitle: "Demande envoyée",
      donetext: (mail) => "Votre devis a été envoyé à " + mail + ". Notre équipe commerciale revient vers vous rapidement.",
      askPrice: "Sur demande",
      docSent: "Demande envoyée",
    },
    en: {
      back: "Back to catalogue", step1: "Step 1 of 2", step2: "Step 2 of 2",
      formtitle: "Your business details",
      formlead: "We sell to professionals only. These details will appear on your quotation.",
      first: "First name", last: "Last name", company: "Salon / company name",
      vat: "Company / VAT number", phone: "Phone", email: "E-mail",
      vatLen: (n, r) => `The VAT number must contain ${n} characters after the prefix (${r} entered).`,
      vatSiren: "The 2 key characters are missing BEFORE your SIREN. A French VAT number reads FR + 2 characters + the 9 SIREN digits.",
      vatHint: (n) => `${n} characters expected`,
      street: "Address (street and number)", zip: "Postcode", city: "City", country: "Country",
      shipMode: "Delivery method", shipDelivery: "Delivery", shipPickup: "Collection in Binche",
      paysBE: "Belgium", paysFR: "France", paysLU: "Luxembourg",
      loginTitle: "Sign in to send your request",
      loginText: "Your selection is kept. Sign in or create your trade account: you will come back here with your details already filled in.",
      loginBtn: "Sign in", createBtn: "Create my account",
      shipFee: "Delivery charge", shipFree: "Free delivery", subTotal: "Subtotal excl. VAT",
      portManque: (m, seuil) => `Add ${m} more and delivery is free (from ${seuil} excl. VAT).`,
      cont: "Continue", saved: "Your details are kept on this device for your next requests.",
      doctitle: "QUOTATION REQUEST", ref: "Reference", date: "Date", client: "Customer",
      thProd: "Product", thEan: "EAN", thU: "Units", thB: "Boxes", thTot: "Total pcs",
      thPu: "Unit price", thSub: "Subtotal", totalht: "Total excl. VAT",
      legal: "Non-contractual document — subject to confirmation, availability and approval of terms by NBD Distribution SRL. Prices excl. VAT, excl. any delivery costs. Indicative validity: 30 days.",
      send: "Send my quotation request", sending: "Sending...",
      print: "Print / PDF", edit: "Edit my details",
      fromAccount: "These details come from your trade account. You can edit them here for this order only.",
      editAccount: "Change them permanently",
      required: "Please complete the highlighted fields.",
      bademail: "This e-mail address does not look valid.",
      empty: "Your cart is empty. Go back to the catalogue to build your request.",
      sendfail: "Sending failed. Check your connection and try again, or print the quotation and send it to contact@nishman.be.",
      sendfail_tech: "Sending failed for a technical reason on our side — your connection is not at fault and retrying will not help. Please print the quotation and send it to contact@nishman.be: we will process it manually.",
      donetitle: "Request sent",
      donetext: (mail) => "Your quotation has been sent to " + mail + ". Our sales team will get back to you shortly.",
      askPrice: "On request",
      docSent: "Request sent",
    },
    nl: {
      back: "Terug naar catalogus", step1: "Stap 1 van 2", step2: "Stap 2 van 2",
      formtitle: "Uw professionele gegevens",
      formlead: "Wij verkopen uitsluitend aan professionals. Deze gegevens verschijnen op uw offerte.",
      first: "Voornaam", last: "Naam", company: "Naam salon / bedrijf",
      vat: "Ondernemings- / btw-nummer", phone: "Telefoon", email: "E-mail",
      vatLen: (n, r) => `Het btw-nummer moet ${n} tekens bevatten na het voorvoegsel (${r} ingevoerd).`,
      vatSiren: "De 2 sleuteltekens ontbreken VÓÓR uw SIREN. Een Frans btw-nummer is FR + 2 tekens + de 9 cijfers van het SIREN.",
      vatHint: (n) => `${n} tekens verwacht`,
      street: "Adres (straat en nummer)", zip: "Postcode", city: "Stad", country: "Land",
      shipMode: "Wijze van ontvangst", shipDelivery: "Levering", shipPickup: "Afhalen in Binche",
      paysBE: "België", paysFR: "Frankrijk", paysLU: "Luxemburg",
      loginTitle: "Meld u aan om uw aanvraag te versturen",
      loginText: "Uw selectie blijft bewaard. Meld u aan of maak uw zakelijk account aan: u komt hier terug met uw gegevens al ingevuld.",
      loginBtn: "Aanmelden", createBtn: "Mijn account aanmaken",
      shipFee: "Leveringskosten", shipFree: "Gratis levering", subTotal: "Subtotaal excl. btw",
      portManque: (m, seuil) => `Voeg nog ${m} toe en de levering is gratis (vanaf ${seuil} excl. btw).`,
      cont: "Doorgaan", saved: "Uw gegevens worden op dit toestel bewaard voor volgende aanvragen.",
      doctitle: "OFFERTEAANVRAAG", ref: "Referentie", date: "Datum", client: "Klant",
      thProd: "Product", thEan: "EAN", thU: "Stuks", thB: "Dozen", thTot: "Totaal stuks",
      thPu: "Stukprijs", thSub: "Subtotaal", totalht: "Totaal excl. btw",
      legal: "Niet-contractueel document — onder voorbehoud van bevestiging, beschikbaarheid en goedkeuring van de voorwaarden door NBD Distribution SRL. Prijzen excl. btw, excl. eventuele leveringskosten. Indicatieve geldigheid: 30 dagen.",
      send: "Mijn offerteaanvraag versturen", sending: "Bezig met versturen...",
      print: "Afdrukken / PDF", edit: "Mijn gegevens wijzigen",
      fromAccount: "Deze gegevens komen uit uw professionele account. U kunt ze hier aanpassen, enkel voor deze bestelling.",
      editAccount: "Ze definitief wijzigen",
      required: "Gelieve de gemarkeerde velden in te vullen.",
      bademail: "Dit e-mailadres lijkt niet geldig.",
      empty: "Uw winkelmand is leeg. Ga terug naar de catalogus om uw aanvraag samen te stellen.",
      sendfail: "Versturen mislukt. Controleer uw verbinding en probeer opnieuw, of print de offerte en stuur ze naar contact@nishman.be.",
      sendfail_tech: "Versturen mislukt door een technische fout aan onze kant — uw verbinding is niet de oorzaak en opnieuw proberen helpt niet. Print de offerte en stuur ze naar contact@nishman.be: wij behandelen ze manueel.",
      donetitle: "Aanvraag verzonden",
      donetext: (mail) => "Uw offerte is verzonden naar " + mail + ". Ons verkoopteam neemt binnenkort contact met u op.",
      askPrice: "Op aanvraag",
      docSent: "Aanvraag verzonden",
    },
    de: {
      back: "Zurück zum Katalog", step1: "Schritt 1 von 2", step2: "Schritt 2 von 2",
      formtitle: "Ihre Geschäftsdaten",
      formlead: "Wir verkaufen ausschließlich an Fachkunden. Diese Angaben erscheinen auf Ihrem Angebot.",
      first: "Vorname", last: "Nachname", company: "Name des Salons / der Firma",
      vat: "Unternehmens- / USt-Nummer", phone: "Telefon", email: "E-Mail",
      vatLen: (n, r) => `Die USt-Nummer muss ${n} Zeichen nach dem Präfix enthalten (${r} eingegeben).`,
      vatSiren: "Die 2 Prüfzeichen fehlen VOR Ihrer SIREN. Eine französische USt-Nummer lautet FR + 2 Zeichen + die 9 Ziffern der SIREN.",
      vatHint: (n) => `${n} Zeichen erwartet`,
      street: "Adresse (Straße und Nummer)", zip: "PLZ", city: "Stadt", country: "Land",
      shipMode: "Art des Empfangs", shipDelivery: "Lieferung", shipPickup: "Abholung in Binche",
      paysBE: "Belgien", paysFR: "Frankreich", paysLU: "Luxemburg",
      loginTitle: "Melden Sie sich an, um Ihre Anfrage zu senden",
      loginText: "Ihre Auswahl bleibt erhalten. Melden Sie sich an oder erstellen Sie Ihr Händlerkonto: Sie kehren hierher zurück, Ihre Daten bereits ausgefüllt.",
      loginBtn: "Anmelden", createBtn: "Mein Konto erstellen",
      shipFee: "Versandkosten", shipFree: "Kostenlose Lieferung", subTotal: "Zwischensumme netto",
      portManque: (m, seuil) => `Noch ${m} und die Lieferung ist kostenlos (ab ${seuil} netto).`,
      cont: "Weiter", saved: "Ihre Daten werden auf diesem Gerät für künftige Anfragen gespeichert.",
      doctitle: "ANGEBOTSANFRAGE", ref: "Referenz", date: "Datum", client: "Kunde",
      thProd: "Produkt", thEan: "EAN", thU: "Stück", thB: "Kartons", thTot: "Stück gesamt",
      thPu: "Stückpreis", thSub: "Zwischensumme", totalht: "Gesamt zzgl. MwSt.",
      legal: "Unverbindliches Dokument — vorbehaltlich Bestätigung, Verfügbarkeit und Genehmigung der Konditionen durch NBD Distribution SRL. Preise zzgl. MwSt., zzgl. eventueller Lieferkosten. Richtwert der Gültigkeit: 30 Tage.",
      send: "Angebotsanfrage senden", sending: "Wird gesendet...",
      print: "Drucken / PDF", edit: "Meine Daten ändern",
      fromAccount: "Diese Angaben stammen aus Ihrem Händlerkonto. Sie können sie hier nur für diese Bestellung ändern.",
      editAccount: "Dauerhaft ändern",
      required: "Bitte füllen Sie die markierten Felder aus.",
      bademail: "Diese E-Mail-Adresse scheint ungültig zu sein.",
      empty: "Ihr Warenkorb ist leer. Kehren Sie zum Katalog zurück, um Ihre Anfrage zusammenzustellen.",
      sendfail: "Senden fehlgeschlagen. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut, oder drucken Sie das Angebot und senden Sie es an contact@nishman.be.",
      sendfail_tech: "Das Senden ist aus einem technischen Grund auf unserer Seite fehlgeschlagen — Ihre Verbindung ist nicht die Ursache, und ein erneuter Versuch hilft nicht. Drucken Sie das Angebot und senden Sie es an contact@nishman.be: wir bearbeiten es manuell.",
      donetitle: "Anfrage gesendet",
      donetext: (mail) => "Ihr Angebot wurde an " + mail + " gesendet. Unser Vertriebsteam meldet sich in Kürze bei Ihnen.",
      askPrice: "Auf Anfrage",
      docSent: "Anfrage gesendet",
    },
    tr: {
      back: "Katalog'a dön", step1: "Adım 1 / 2", step2: "Adım 2 / 2",
      formtitle: "Kurumsal bilgileriniz",
      formlead: "Yalnızca profesyonellere satış yapıyoruz. Bu bilgiler teklifinizde yer alacaktır.",
      first: "Ad", last: "Soyad", company: "Salon / firma adı",
      vat: "Firma / vergi numarası", phone: "Telefon", email: "E-posta",
      vatLen: (n, r) => `Vergi numarası ön ekten sonra ${n} karakter içermelidir (${r} girildi).`,
      vatSiren: "SIREN numaranızın ÖNÜNDE bulunması gereken 2 anahtar karakter eksik. Fransız vergi numarası FR + 2 karakter + 9 haneli SIREN şeklindedir.",
      vatHint: (n) => `${n} karakter bekleniyor`,
      street: "Adres (cadde ve numara)", zip: "Posta kodu", city: "Şehir", country: "Ülke",
      shipMode: "Teslim şekli", shipDelivery: "Teslimat", shipPickup: "Binche'ten teslim alma",
      paysBE: "Belçika", paysFR: "Fransa", paysLU: "Lüksemburg",
      loginTitle: "Talebinizi göndermek için giriş yapın",
      loginText: "Seçiminiz korunur. Giriş yapın veya profesyonel hesabınızı oluşturun: bilgileriniz önceden doldurulmuş olarak buraya döneceksiniz.",
      loginBtn: "Giriş yap", createBtn: "Hesabımı oluştur",
      shipFee: "Teslimat ücreti", shipFree: "Teslimat ücretsiz", subTotal: "Ara toplam (KDV hariç)",
      portManque: (m, seuil) => `${m} daha ekleyin, teslimat ücretsiz olsun (${seuil} KDV hariç üzeri).`,
      cont: "Devam", saved: "Bilgileriniz sonraki talepleriniz için bu cihazda saklanır.",
      doctitle: "FİYAT TEKLİFİ TALEBİ", ref: "Referans", date: "Tarih", client: "Müşteri",
      thProd: "Ürün", thEan: "EAN", thU: "Adet", thB: "Koli", thTot: "Toplam adet",
      thPu: "Birim fiyat", thSub: "Ara toplam", totalht: "Toplam (KDV hariç)",
      legal: "Bağlayıcı olmayan belge — NBD Distribution SRL tarafından onay, stok durumu ve koşulların kabulüne tabidir. Fiyatlar KDV hariçtir, olası teslimat masrafları dahil değildir. Tahmini geçerlilik: 30 gün.",
      send: "Fiyat teklifi talebimi gönder", sending: "Gönderiliyor...",
      print: "Yazdır / PDF", edit: "Bilgilerimi düzenle",
      fromAccount: "Bu bilgiler profesyonel hesabınızdan gelir. Yalnızca bu sipariş için burada değiştirebilirsiniz.",
      editAccount: "Kalıcı olarak değiştir",
      required: "Lütfen işaretli alanları doldurun.",
      bademail: "Bu e-posta adresi geçerli görünmüyor.",
      empty: "Sepetiniz boş. Talebinizi oluşturmak için kataloğa dönün.",
      sendfail: "Gönderim başarısız. Bağlantınızı kontrol edip tekrar deneyin veya teklifi yazdırıp contact@nishman.be adresine iletin.",
      sendfail_tech: "Gönderim bizim tarafımızdaki teknik bir nedenle başarısız oldu — bağlantınızın sorunu yok ve tekrar denemek işe yaramaz. Teklifi yazdırıp contact@nishman.be adresine iletin: elle işleme alacağız.",
      donetitle: "Talep gönderildi",
      donetext: (mail) => "Teklifiniz " + mail + " adresine gönderildi. Satış ekibimiz kısa süre içinde sizinle iletişime geçecek.",
      askPrice: "Talep üzerine",
      docSent: "Talep gönderildi",
    },
  };

  const T = I18N[LANG] || I18N.fr;

  // ---------- Utilitaires ----------

  function $(id) { return document.getElementById(id); }
  function txt(id, value) { const el = $(id); if (el) el.textContent = value; }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function money(v) { return v.toFixed(2).replace(".", ",") + " €"; }

  let PRODUCTS = [];
  let PRICES = null;
  let selection = {};
  let client = {};
  let docRef = "";

  function unlocked() { return PRICES !== null; }
  function priceOf(p) { return PRICES && PRICES[p.ean] !== undefined ? PRICES[p.ean] : null; }

  // ---------- Chargement des données ----------

  function loadSelection() {
    selection = {};
    const keys = [SEL_KEY].concat(SEL_KEYS_FALLBACK);
    for (const k of keys) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (parsed && Object.keys(parsed).length) {
          selection = parsed;
          break;
        }
      } catch (e) { /* clé suivante */ }
    }
    // Migration : ancien format où la valeur était un simple nombre d'unités
    Object.keys(selection).forEach((k) => {
      if (typeof selection[k] === "number") selection[k] = { u: selection[k], b: 0 };
    });
  }

  function loadClient() {
    try { client = JSON.parse(localStorage.getItem(CLIENT_KEY)) || {}; }
    catch (e) { client = {}; }
  }

  // Le compte professionnel fait foi. Depuis que les prix exigent une
  // session, toute personne qui arrive ici a renseigné ces informations à
  // l'inscription : les lui redemander serait du travail en double, et deux
  // saisies finissent toujours par diverger.
  const PAYS_DU_CODE = { BE: "Belgique", FR: "France", LU: "Luxembourg" };

  async function chargerCompte() {
    try {
      const r = await fetch("/api/moi", {
        headers: { accept: "application/json" },
        credentials: "same-origin",
      });
      const d = await r.json();
      if (!d || !d.connecte) return false;
      const c = d.compte;

      // Le numéro de TVA vient du compte. Pour la France, il a été
      // reconstitué à partir du SIRET au moment de l'inscription : le
      // coiffeur n'a jamais eu à le connaître, et il n'a pas à le chercher
      // maintenant non plus.
      client = {
        first:    c.prenom || client.first || "",
        last:     c.nom || client.last || "",
        company:  c.salon || client.company || "",
        vat:      c.tva || client.vat || "",
        phone:    c.telephone || client.phone || "",
        email:    c.email || client.email || "",
        street:   c.adresse || client.street || "",
        zip:      c.code_postal || client.zip || "",
        city:     c.ville || client.city || "",
        country:  PAYS_DU_CODE[c.pays] || client.country || "",
        // Le mode de réception est un choix de commande, pas une donnée de
        // compte : on garde celui de la dernière fois.
        shipmode: client.shipmode || "",
      };
      return true;
    } catch (e) {
      return false;   // hors ligne : on retombe sur la saisie manuelle
    }
  }

  async function loadProducts() {
    const res = await fetch("/assets/data/products.json?v=" + ASSET_V);
    PRODUCTS = await res.json();   // pas de filtre ici : un devis en cours
                                   // doit rester lisible même si un produit
                                   // vient d'être masqué.
  }

  // Les prix viennent du serveur du site, qui ne répond qu'à une session
  // ouverte. Le devis affiche donc des prix si et seulement si la personne
  // est connectée à son compte professionnel.
  async function loadPrices() {
    try {
      const r = await fetch("/api/prix", {
        headers: { accept: "application/json" },
        credentials: "same-origin",
      });
      const d = await r.json();
      if (d && d.ok && d.prices) PRICES = d.prices;
    } catch (e) { /* devis sans prix : la demande reste envoyable */ }
  }

  // ---------- Lignes du devis ----------

  function buildLines() {
    const out = [];
    Object.keys(selection).forEach((ean) => {
      const p = PRODUCTS.find((x) => x.ean === ean);
      if (!p) return;
      const q = selection[ean];
      const u = q.u || 0;
      const b = q.b || 0;
      if (u + b === 0) return;
      const box = p.box_qty || 0;
      const pieces = u + b * box;
      const unit = unlocked() ? priceOf(p) : null;
      out.push({
        ean: p.ean, name: p.name, units: u, boxes: b, boxQty: box,
        pieces: pieces, unitPrice: unit,
        subtotal: unit !== null ? pieces * unit : null,
      });
    });
    return out;
  }

  function makeRef() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    const rnd = Math.random().toString(36).slice(2, 5).toUpperCase();
    return "DEV-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + rnd;
  }

  // ---------- Rendu du document ----------

  function renderDoc() {
    const lines = buildLines();
    docRef = docRef || makeRef();
    txt("doc-ref", docRef);
    txt("doc-date", new Date().toLocaleDateString(LANG === "fr" ? "fr-BE" : LANG));

    $("doc-client-body").innerHTML =
      "<strong>" + esc(client.company) + "</strong><br />" +
      esc(client.first) + " " + esc(client.last) + "<br />" +
      esc(client.street) + "<br />" +
      esc(client.zip) + " " + esc(client.city) + " — " + esc(client.country) + "<br />" +
      "TVA : " + esc(client.vat) + "<br />" +
      esc(client.phone) + " — " + esc(client.email);

    const showPrices = unlocked();
    document.querySelectorAll(".price-col").forEach((el) => { el.hidden = !showPrices; });

    const brut = lines.reduce((s, l) => s + (l.subtotal || 0), 0);

    // Offre flash : un carton offert par tranche atteinte, ajoute en fin de
    // tableau a 0 EUR. Ne compte pas dans le total.
    let cadeaux = 0;
    if (typeof window.offreCartons === "function") {
      cadeaux = window.offreCartons(lines);
    }
    const toutes = lines.slice();
    if (cadeaux > 0) {
      const c = window.offreCadeau();
      toutes.push({
        name: c.nom, ean: c.ean, units: 0, boxes: cadeaux, boxQty: c.pieces,
        pieces: cadeaux * c.pieces, unitPrice: 0, subtotal: 0, offert: true,
      });
    }

    $("doc-lines").innerHTML = toutes.map((l) => `
      <tr${l.offert ? ' class="ligne-offerte"' : ""}>
        <td class="prod-name">${esc(l.name)}</td>
        <td class="ean">${esc(l.ean)}</td>
        <td class="num">${l.units || "—"}</td>
        <td class="num">${l.boxes ? l.boxes + " × " + l.boxQty : "—"}</td>
        <td class="num"><strong>${l.pieces}</strong></td>
        ${showPrices ? `<td class="num price-col">${l.unitPrice !== null ? money(l.unitPrice) : T.askPrice}</td>` : ""}
        ${showPrices ? `<td class="num price-col"><strong>${l.subtotal !== null ? money(l.subtotal) : "—"}</strong></td>` : ""}
      </tr>`).join("");
    const retrait = (client.shipmode || "livraison") === "retrait";

    // Remise : code reconnu et prix visibles. La condition de première
    // commande appartient au serveur. Voir promoEtat().
    const etatPromo = promoEtat(client.promo, brut);
    const promoOk = showPrices && etatPromo === "ok";
    const remise = promoOk ? Math.round(brut * PROMO_RATE * 100) / 100 : 0;
    const total = Math.round((brut - remise) * 100) / 100;

    const rowPromo = $("doc-promo-row");
    if (rowPromo) {
      rowPromo.hidden = !promoOk;
      if (promoOk) {
        txt("doc-promo-label", promoT().line);
        txt("doc-promo-value", "− " + money(remise));
      }
    }
    const avisPromo = $("promo-msg");
    if (avisPromo) {
      avisPromo.hidden = !etatPromo;
      if (etatPromo === "ok") avisPromo.textContent = promoT().ok;
      else if (etatPromo === "inconnu") avisPromo.textContent = promoT().bad;
      avisPromo.classList.toggle("promo-ko", etatPromo === "inconnu");
    }

    // Frais de port : offerts au-delà du seuil du pays, forfaitaires en
    // dessous, nuls en retrait sur place. Le seuil se juge sur le montant
    // COMMANDÉ (`brut`), avant remise : qui a commandé pour 300 € a gagné
    // sa livraison, et le code promo ne la lui reprend pas.
    const port = (showPrices && brut > 0)
      ? fraisDePort(client.country, brut, retrait) : 0;

    const rowShip = $("doc-ship-row");
    if (rowShip) {
      rowShip.hidden = !(showPrices && total > 0 && !retrait);
      if (!rowShip.hidden) {
        txt("doc-ship-label", T.shipFee);
        txt("doc-ship-value", port > 0 ? money(port) : T.shipFree);
      }
    }

    const aPayer = Math.round((total + port) * 100) / 100;
    if (showPrices && total > 0) {
      $("doc-total-row").hidden = false;
      txt("doc-total", money(aPayer));
    } else {
      $("doc-total-row").hidden = true;
    }

    // Offre flash : compteur de progression vers le carton offert.
    if (typeof window.offreMaj === "function") {
      window.offreMaj(cadeaux);
    }

    // Plus rien ne bloque l'envoi. On se contente de dire ce qu'il
    // manquerait pour que le transport soit offert : c'est une invitation
    // à compléter la commande, pas une barrière.
    const regle = PORT[PAYS_CODE[client.country]] || PORT.BE;
    const manquePort = (!retrait && showPrices && port > 0)
      ? Math.round((regle.seuil - total) * 100) / 100 : 0;

    const btn = $("btn-send"), avert = $("min-warn");
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("cta-bloque");
    }
    if (avert) {
      avert.hidden = manquePort <= 0;
      if (manquePort > 0) {
        avert.textContent = T.portManque(money(manquePort), money(regle.seuil));
      }
    }

    return { lines: toutes, total: aPayer, subTotal: brut, shipping: port,
             goods: total,
             promo: promoOk ? PROMO_CODE : "", discount: remise,
             pickup: retrait, showPrices: showPrices, manque: 0 };
  }

  // ---------- Formulaire ----------

  const FIELDS = ["first", "last", "company", "vat", "phone", "email", "street", "zip", "city", "country", "shipmode"];

  // Le préfixe pays est affiché à gauche du champ et suit la liste déroulante.
  // Le client ne saisit que les chiffres : impossible de l'effacer ou de le
  // remplacer, ce qui garantit un numéro toujours au bon format.
  function brancherPays() {
    const pays = $("f-country"), tva = $("f-vat"), badge = $("vat-prefix");
    if (!pays || !tva) return;
    const aide = $("vat-aide");
    const maj = () => {
      const p = PREFIXE[pays.value] || "BE";
      if (badge) badge.textContent = p;
      tva.value = corpsTva(tva.value, pays.value);
      tva.placeholder = p === "BE" ? "0123456789"
                      : p === "FR" ? "12345678901" : "12345678";
      tva.maxLength = LONGUEUR[p] || 15;
      compter();
    };
    // Compteur visible : le client voit tout de suite qu'il manque des
    // caractères, sans avoir à valider pour s'en rendre compte.
    const compter = () => {
      if (!aide) return;
      const p = PREFIXE[pays.value] || "BE";
      const n = LONGUEUR[p] || 0;
      const r = corpsTva(tva.value, pays.value).length;
      aide.textContent = n ? r + " / " + n + " — " + T.vatHint(n) : "";
      aide.classList.toggle("vat-aide-ok", n > 0 && r === n);
    };
    tva.addEventListener("input", compter);
    pays.addEventListener("change", maj);
    tva.addEventListener("blur", maj);
    // nettoyage à la volée : le préfixe collé disparaît dès la saisie
    tva.addEventListener("input", () => {
      const v = tva.value.toUpperCase();
      if (/^(BE|FR|LU|NL|DE)/.test(v.replace(/[\s.\-]/g, ""))) {
        tva.value = corpsTva(v, pays.value);
      }
    });
    maj();
  }

  function fillForm() {
    FIELDS.forEach((f) => { if (client[f]) $("f-" + f).value = client[f]; });
    // le numéro est stocké avec son préfixe : on ne remet que les chiffres
    if (client.vat) $("f-vat").value = corpsTva(client.vat, client.country);
    // Un pays enregistré autrefois mais retiré de la liste (Pays-Bas,
    // Allemagne) laisserait le sélecteur vide et le devis sans pays.
    const pays = $("f-country");
    if (pays && !pays.value) pays.selectedIndex = 0;
  }

  // Préfixe pays imposé sur le numéro de TVA : le client peut le taper ou
  // non, le devis porte toujours BE, FR ou LU selon le pays sélectionné.
  const PREFIXE = { "Belgique": "BE", "France": "FR", "Luxembourg": "LU" };
  // Longueur du numéro APRÈS le préfixe. En France : 2 caractères de clé
  // suivis des 9 chiffres du SIREN — d'où 11, et non 9.
  const LONGUEUR = { BE: 10, FR: 11, LU: 8 };

  /** Ne garde que la partie numérique du numéro : le préfixe pays est figé
      à côté du champ et n'est plus saisissable. */
  function corpsTva(valeur, pays) {
    let v = (valeur || "").replace(/[\s.\-]/g, "").toUpperCase();
    if (!v) return "";
    // si le client colle un numéro complet, on retire le préfixe collé
    v = v.replace(/^(BE|FR|LU|NL|DE)/, "");
    if (PREFIXE[pays] === "BE" && /^[0-9]{9}$/.test(v)) v = "0" + v;  // zéro de tête
    return v;
  }

  function normaliserTva(valeur, pays) {
    const corps = corpsTva(valeur, pays);
    if (!corps) return "";
    return (PREFIXE[pays] || "") + corps;
  }

  function readForm() {
    const data = {};
    FIELDS.forEach((f) => { data[f] = ($("f-" + f).value || "").trim(); });
    data.vat = normaliserTva(data.vat, data.country);
    const chp = $("f-promo");
    data.promo = chp ? (chp.value || "").trim() : "";
    return data;
  }

  function validateForm() {
    const data = readForm();
    let ok = true;
    FIELDS.forEach((f) => {
      const el = $("f-" + f);
      const bad = !data[f];
      el.classList.toggle("invalid", bad);
      if (bad) ok = false;
    });
    const err = $("form-error");
    if (!ok) { err.textContent = T.required; err.hidden = false; return null; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email)) {
      $("f-email").classList.add("invalid");
      err.textContent = T.bademail; err.hidden = false; return null;
    }

    // Numéro de TVA : la longueur doit correspondre au pays choisi.
    const pfx = PREFIXE[data.country] || "BE";
    const corps = corpsTva($("f-vat").value, data.country);
    const attendu = LONGUEUR[pfx];
    if (attendu && corps.length !== attendu) {
      $("f-vat").classList.add("invalid");
      // Cas le plus fréquent en France : le SIREN seul, sans la clé.
      err.textContent = (pfx === "FR" && /^[0-9]{9}$/.test(corps))
        ? T.vatSiren
        : T.vatLen(attendu, corps.length);
      err.hidden = false;
      return null;
    }
    err.hidden = true;
    return data;
  }

  // Dire d'où viennent les informations, sinon le client se demande qui
  // les a saisies à sa place — et ne pense pas à les corriger si son salon
  // a déménagé.
  function montrerBandeauCompte() {
    const zone = document.getElementById("bandeau-compte");
    if (!zone) return;
    zone.innerHTML = esc(T.fromAccount) +
      ' <a href="/pro/compte/#coordonnees">' + esc(T.editAccount) + "</a>";
    zone.hidden = false;
  }

  // ---------- Envoi ----------

  // La demande passe par notre propre serveur : le code qui authentifie
  // l'appel au script Google ne descend jamais jusqu'au navigateur, et la
  // réponse devient lisible — « envoyé » ne sera plus une supposition.
  function endpoint() { return "/api/devis"; }

  async function sendQuote() {
    const data = renderDoc();
    const btn = $("btn-send");
    const err = $("send-error");
    err.hidden = true;
    btn.disabled = true;
    $("t-send").textContent = T.sending;

    const payload = {
      type: "quote",
      ref: docRef,
      date: new Date().toISOString(),
      lang: LANG,
      client: client,
      total: data.showPrices ? data.total.toFixed(2) : "",
      subTotal: data.showPrices ? data.subTotal.toFixed(2) : "",
      shipping: data.showPrices ? data.shipping.toFixed(2) : "",
      pickup: data.pickup ? "1" : "",
      promo: data.showPrices ? (data.promo || "") : "",
      discountRate: data.promo ? String(Math.round(PROMO_RATE * 100)) : "",
      discount: data.showPrices ? data.discount.toFixed(2) : "",
      currency: "EUR",
      // Black Friday pro : le parfum des 12 poudres P1 offertes, choisi au
      // catalogue. Le serveur décide seul si le carton est dû (seuil,
      // période, parfum) et l'ajoute lui-même au devis, à 0 €.
      cadeau: (function () {
        try { return localStorage.getItem("nishman_cadeau_p1") || ""; } catch (e) { return ""; }
      })(),
      lines: data.lines.map((l) => ({
        ean: l.ean, name: l.name, units: l.units, boxes: l.boxes,
        boxQty: l.boxQty, pieces: l.pieces,
        unitPrice: l.unitPrice !== null ? l.unitPrice.toFixed(2) : "",
        subtotal: l.subtotal !== null ? l.subtotal.toFixed(2) : "",
      })),
    };

    // On distingue deux échecs, parce qu'ils n'appellent pas la même
    // réaction : si le serveur a répondu, réessayer ne sert à rien et la
    // connexion du client n'est pas en cause ; s'il n'a pas répondu du
    // tout, réessayer a du sens.
    let ok = false;
    let technique = false;
    try {
      const r = await fetch(endpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      let d = null;
      try { d = await r.json(); } catch (e) { d = null; }
      ok = !!(d && d.ok);
      // Le serveur a parlé : l'échec vient de chez nous, pas du réseau.
      if (!ok) technique = r.status >= 500 || !!(d && d.motif);
    } catch (e) { ok = false; }

    btn.disabled = false;
    $("t-send").textContent = T.send;

    if (!ok) {
      err.textContent = technique ? T.sendfail_tech : T.sendfail;
      err.hidden = false;
      return;
    }

    // Panier vidé : la demande est partie
    [SEL_KEY].concat(SEL_KEYS_FALLBACK).concat(["nishman_cadeau_p1"]).forEach((k) => localStorage.removeItem(k));

    // La conversion professionnelle, c'est ici — pas l'ajout au panier,
    // pas la visite du catalogue. Une demande de devis partie est le seul
    // signal qui vaut la peine d'être acheté, et c'est sur lui que la
    // campagne doit s'optimiser.
    //
    // L'événement passe par la porte de consentement : si le visiteur a
    // refusé, rien n'est envoyé et la demande part quand même. Le garde
    // en sessionStorage évite qu'un second envoi dans la même session
    // compte deux fois — Meta facturerait une conversion imaginaire.
    /* NOTRE PROPRE COMPTEUR, À CÔTÉ DE CELUI DE META ET PAS À SA PLACE.
       Celui de Meta ci-dessous ne part qu'avec le consentement du
       visiteur ; celui-ci part toujours, parce qu'il ne porte aucun
       identifiant — un nombre par jour, rien d'autre. C'est exactement
       la raison d'être du doublon : si la moitié des visiteurs refuse
       les traceurs, le chiffre de Meta sous-compte de moitié et c'est le
       nôtre qui dit la vérité sur ce que la campagne a produit. */
    try { if (window.nishmanGeste) window.nishmanGeste("pro-devis"); } catch (e) {}

    try {
      var cons = window.nishmanConsentement;
      if (cons && !sessionStorage.getItem("nishman-devis-envoye")) {
        // Le garde ne se pose que si l'événement est réellement parti :
        // un refus de consentement ne doit pas consommer le jeton et
        // empêcher la mesure d'un envoi ultérieur.
        var parti = cons.evenement("Lead", {
          content_name: "Demande de devis professionnel",
          content_category: "B2B",
          num_items: data.lines.length,
        });
        if (parti) sessionStorage.setItem("nishman-devis-envoye", "1");
      }
    } catch (e) { /* la mesure ne doit jamais empêcher l'envoi */ }

    // Le document reste visible sous la confirmation : le client garde une
    // trace de sa demande et peut encore l'imprimer.
    $("step-done").hidden = false;
    $("doc-done-text").textContent = T.donetext(client.email);
    document.querySelector("#step-recap .quote-actions").hidden = true;
    const eyebrow = document.querySelector("#step-recap .quote-eyebrow");
    if (eyebrow) eyebrow.textContent = T.docSent;
    // On replace la confirmation AVANT le document
    const main = document.querySelector(".quote-main");
    main.insertBefore($("step-done"), $("step-recap"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- Textes statiques ----------

  function applyI18n() {
    document.documentElement.lang = LANG;
    const map = {
      "t-back": T.back, "t-step1": T.step1, "t-step2": T.step2,
      "t-formtitle": T.formtitle, "t-formlead": T.formlead,
      "t-f-first": T.first, "t-f-last": T.last, "t-f-company": T.company,
      "t-f-vat": T.vat, "t-f-phone": T.phone, "t-f-email": T.email,
      "t-f-street": T.street, "t-f-zip": T.zip, "t-f-city": T.city, "t-f-country": T.country,
      "t-f-shipmode": T.shipMode, "t-f-promo": promoT().label,
      "t-continue": T.cont, "t-saved": T.saved,
      "t-doctitle": T.doctitle, "t-ref": T.ref, "t-date": T.date, "t-client": T.client,
      "t-th-prod": T.thProd, "t-th-ean": T.thEan, "t-th-u": T.thU, "t-th-b": T.thB,
      "t-th-tot": T.thTot, "t-th-pu": T.thPu, "t-th-sub": T.thSub,
      "t-totalht": T.totalht, "t-legal": T.legal,
      "t-send": T.send, "t-print": T.print, "t-edit": T.edit,
      "t-donetitle": T.donetitle, "t-print2": T.print, "t-backcat": T.back,
    };
    Object.keys(map).forEach((id) => txt(id, map[id]));

    // Les listes déroulantes : on traduit ce qui s'affiche, jamais la
    // valeur, qui part telle quelle dans le devis et dans Odoo.
    etiquetterOptions("f-country", {
      Belgique: T.paysBE, France: T.paysFR, Luxembourg: T.paysLU,
    });
    etiquetterOptions("f-shipmode", {
      livraison: T.shipDelivery, retrait: T.shipPickup,
    });
  }

  function etiquetterOptions(id, libelles) {
    const sel = $(id);
    if (!sel) return;
    for (const opt of sel.options) {
      if (libelles[opt.value]) opt.textContent = libelles[opt.value];
    }
  }

  // ---------- Initialisation ----------

  async function init() {
    applyI18n();
    loadSelection();
    loadClient();
    const connecte = await chargerCompte();
    fillForm();
    brancherPays();
    if (connecte) montrerBandeauCompte();

    if (Object.keys(selection).length === 0) {
      $("step-form").innerHTML =
        '<h1 class="quote-title">' + esc(T.empty) + "</h1>" +
        '<div class="quote-portes"><a class="quote-alt" href="/produits/">' + esc(T.back) + "</a></div>";
      return;
    }

    // Les prix sont visibles de tous, mais une demande de devis engage une
    // relation commerciale : elle part d'un compte. La sélection, elle, reste
    // dans le navigateur — l'inscription ne la fait pas perdre.
    if (!connecte) {
      const retour = encodeURIComponent(location.pathname);
      $("step-form").innerHTML =
        '<p class="quote-eyebrow">' + esc(T.step1) + "</p>" +
        '<h1 class="quote-title">' + esc(T.loginTitle) + "</h1>" +
        '<p class="quote-lead">' + esc(T.loginText) + "</p>" +
        // Deux liens côte à côte : sans conteneur, ce sont deux éléments
        // en ligne, leur largeur de 100 % est ignorée et ils se chevauchent.
        '<div class="quote-portes">' +
          '<a class="quote-cta" href="/pro/connexion/?retour=' + retour + '">' +
            esc(T.loginBtn) + "</a>" +
          '<a class="quote-alt" href="/pro/connexion/?creer&retour=' + retour + '">' +
            esc(T.createBtn) + "</a>" +
        "</div>";
      return;
    }

    await Promise.all([loadProducts(), loadPrices()]);

    $("to-recap").addEventListener("click", () => {
      const data = validateForm();
      if (!data) return;
      client = data;
      localStorage.setItem(CLIENT_KEY, JSON.stringify(client));
      renderDoc();
      $("step-form").hidden = true;
      $("step-recap").hidden = false;
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    $("btn-edit").addEventListener("click", () => {
      $("step-recap").hidden = true;
      $("step-form").hidden = false;
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    $("btn-send").addEventListener("click", sendQuote);

    /* DÉCEMBRE : LE CODE EST DÉJÀ DANS LE CHAMP. La publicité et la page
       grossiste annoncent « −15 % sur votre commande » sans parler de code,
       et le code n'était donné que dans le mailing : du 1er au 3/12, une
       seule commande pro sur onze l'a tapé (relevé le 3/12). On pré-remplit
       donc le champ pendant l'opération ; le serveur reste seul juge (une
       fois par salon), et un client peut toujours effacer le code. */
    const chpPromo = $("f-promo");
    if (POUR_TOUS && chpPromo && !chpPromo.value) chpPromo.value = "DECEMBRE15";
    $("btn-print").addEventListener("click", () => window.print());
    $("btn-print-2").addEventListener("click", () => window.print());
  }

  document.addEventListener("DOMContentLoaded", init);
})();
