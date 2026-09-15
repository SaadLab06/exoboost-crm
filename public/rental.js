/* Regles metier partagees entre le navigateur et le serveur.
 *
 * Pourquoi ce fichier existe : le moteur d'envoi tourne cote serveur et doit savoir
 * quand une location se termine vraiment. Ce calcul vivait uniquement dans app.js,
 * donc invisible du serveur. En recopier une version serveur aurait cree deux sources
 * de verite pour la meme regle, exactement ce que le projet evite partout ailleurs
 * (voir Type caution, et le statut parc).
 *
 * Contrainte : pas d'etape de build. Le navigateur le charge par <script>, le serveur
 * par require(). D'ou l'enveloppe ci-dessous.
 *
 * Regle du fichier : AUCUNE fonction ici ne lit un global. Les locations se passent en
 * argument. C'est ce qui rend le tout testable sans base et sans DOM.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rental = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STEPS = [
    '1. Commande', '2. Contrat', '3. Préparation', '4. Expédié', '5. En location',
    '6. Rappel J-24h envoyé', '7. Retour déposé', '8. Retour reçu / contrôle', '9. Clôturée',
    'Anomalie réception (5.1)', 'Retard retour (7.1)', 'Litige état (9.1)', 'Annulée',
  ];
  const CLOSED = ['9. Clôturée', 'Annulée'];
  const ALERT_STEPS = ['Anomalie réception (5.1)', 'Retard retour (7.1)', 'Litige état (9.1)'];

  /* L'appareil est physiquement revenu. Ce n'est pas la meme question que « la location
   * est close » : entre le depot et le controle, l'appareil est rentre mais le dossier
   * est ouvert. Les relances de retard doivent s'arreter au depot, pas a la cloture. */
  const RENDUES = ['7. Retour déposé', '8. Retour reçu / contrôle', '9. Clôturée', 'Annulée'];

  /* Les 10 etapes du Pipeline Global V11 de Lukas, version des fiches du 26/08/2026
   * (PDF lukas-process, une fiche par phase). Changements vs le xlsx d'origine :
   * la preparation part au PAIEMENT (la signature ne bloque jamais), le contact client
   * revient a Lukasz, la prolongation devient self-serve payee en ligne, la mise en
   * demeure J+5 est reactivee, le timer 72h art. 7 demarre a la reception.
   * Le champ Étape d'Airtable porte encore les ANCIENS noms : VERS_V11 est la table
   * de passage, purement affichage. STEPS reste la verite du champ tant que la
   * migration Airtable n'est pas deployee avec le code qui l'accompagne. */
  const ETAPES_V11 = [
    ['1. Commande', 'Fiches Client + Location (CRM) · Mail 1 + SMS confirmation (CRM)'],
    ['2. Contrat', 'Envoi contrat (CRM) · Signature sans OTP (Client) · Relances J+1 / J+3 (CRM) · jamais bloquant'],
    ['3. Préparation', 'Déclenchée au paiement · Étiquettes aller + retour (Jay) · Carton, checklist 9 points + photo (Lumecav)'],
    ['4. Expédition', 'Dépôt colis (Lumecav) · Scan prise en charge → Parc « En location » (Chronopost)'],
    ['5. Réception', 'Webhook livraison (Chronopost) · Mail 3 + SMS arrivée (CRM) · Timer 72h art. 7 (CRM)'],
    ['6. Pendant la location', 'Rappel J-24h + check dispo (CRM) · Contact client (Lukasz) · Prolongation self-serve (Client)'],
    ['7. Retour', 'Dépôt scanné (Chronopost) · Escalade 20h puis J+1 à J+4 (CRM) · Mise en demeure J+5 (CRM)'],
    ['8. Contrôle retour', 'QR + vidéo d\'ouverture + questionnaire 13 points (Lumecav) · Fiches dommage auto (CRM)'],
    ['9. Clôture', 'Clôturer bon état (Lumecav) · Caution + facture + mails 5.1 / 5.2 / 5.4 (CRM)'],
    ['10. Facturation finale (si retenue)', 'Calcul retenue barème art. 12 (CRM) · Validation (Lukasz) · Mail 5bis, contestation 72h (Client)'],
    ['Annulée', 'État de sortie (hors spec V11, écrit par la synchro Shopify)'],
  ];
  const VERS_V11 = {
    '1. Commande': '1. Commande', '2. Contrat': '2. Contrat', '3. Préparation': '3. Préparation',
    '4. Expédié': '4. Expédition',
    '5. En location': '6. Pendant la location', '6. Rappel J-24h envoyé': '6. Pendant la location',
    'Anomalie réception (5.1)': '6. Pendant la location',
    '7. Retour déposé': '7. Retour', 'Retard retour (7.1)': '7. Retour',
    '8. Retour reçu / contrôle': '8. Contrôle retour',
    '9. Clôturée': '9. Clôture', 'Litige état (9.1)': '10. Facturation finale (si retenue)',
    'Annulée': 'Annulée',
  };
  const CLOSED_V11 = ['9. Clôture', 'Annulée'];

  /* ---- Pipeline v15 (spec du 30/08 : docs/sources/original/pipeline-locations-exoboost-v15.html).
   * 13 colonnes, affichage seulement, meme principe que VERS_V11 : le champ Étape d'Airtable
   * garde les anciens noms, versV15 place chaque location dans sa colonne v15 a partir de
   * l'etape, des dates et de la signature. Les vrais declencheurs (webhooks Chronopost,
   * crons, questionnaires) arrivent avec l'implementation etape par etape. */
  const ETAPES_V15 = [
    /* Etape 0, demandee par Gauthier le 04/09 : le panier abandonne au checkout. Elle est
     * AVANT la commande, donc avant tout ce que le CRM sait faire : pas de N° commande,
     * pas de paiement, pas d'unite. La source est le fichier Sheets qui collecte les
     * abandons ; tant qu'il n'est pas branche, la colonne reste vide et c'est honnete :
     * elle montre la structure du process, elle n'invente pas de dossier. */
    ['0. Relance abandon', 'Abandon checkout (Sheets) → J+1 : MAIL 0 + SMS 0 avec le lien de reprise'],
    ['1. Payée', 'Webhook order paid → Fiches Client + Location · attribution d\'unité · MAIL 1 + SMS 1'],
    /* Un seul contrat pour les 4 modeles depuis le V13 (Gauthier, 02/09) : ce sont les
     * champs de fusion qui changent, pas le document. */
    ['2. Contrat', 'Contrat unique rempli auto (champs par modèle) · page de signature · relances J+1 / J+3 · MAIL 2.1'],
    ['3. Étiquette à créer', 'Notification Jay · étiquettes aller + retour + point relais uploadés sur la Fiche Location'],
    ['4. Carton à préparer', 'J-3 « Expéditions à préparer » · questionnaire 9 étapes + photo (Lumecav) · état des lieux ALLER'],
    ['5. Livraison', 'Scan prise en charge Chronopost → Parc « En location » · barre Planning bleu plein'],
    /* Numeros V15 : SMS 2 / 2 bis ici et SMS 3 a l'etape 7. Les libelles portaient encore
     * SMS 4 / 4 bis et SMS 5, l'ancienne numerotation, alors que le mapping interne etait
     * deja juste (Gauthier, 04/09). Declencheur : « dès que livré, à partir de J-1 avant
     * la livraison ». Pas de webhook Chronopost encore, le signal est le passage a
     * l'etape « 5. En location ». */
    ['6. En location', 'Livré au point relais (dès livraison, à partir de J-1) → MAIL 3 + 4 PJ · SMS 2 ou 2 bis selon signature · accord tacite 72h (art. 7)'],
    ['7. Fin demain', 'Cron 18h la veille de la fin → MAIL 4 + SMS 3 · dépôt attendu avant 18h'],
    /* V15 (02/09) : l'escalade quotidienne et la mise en demeure J+5 sont supprimees du
     * cote messages. Un seul declenchement, 18h le jour de la fin. La mise en demeure
     * reste dans le contrat (art. 14bis) mais Gauthier la gere en direct avec le SAV. */
    ['8. En retard', 'Cron 18h le jour de la fin → SMS 4 + MAIL 5 · retenue par jour · relance SAV en direct'],
    ['9. Retour en transit', 'Scan dépôt retour → date retour effective · MAIL dépôt confirmé · arrivée Lumecav estimée'],
    ['10. Réception', 'Livré chez Lumecav → QR + questionnaire état des lieux retour · incidents auto · PDF archivé'],
    /* Meme correction de numerotation qu'aux etapes 6 et 7 : MAIL 5.1 / 5.2 / 5.4 etaient
     * les numeros de la maquette, remplaces par MAIL 7 / 8 / 10 dans le document V15. */
    ['11. Caution à rembourser', 'Conforme → facture + MAIL 7 / MAIL 8 · remboursement = caution − retenue retard (Lukasz)'],
    ['12. Retenue à valider', 'Incident(s) ouvert(s) → barème art. 12 + retenue retard · validation Lukasz · MAIL 9 + 72h'],
    ['13. Clôturée', 'Caution remboursée · cron J+10 ouvrés → MAIL 10 demande d\'avis'],
    ['Annulée', 'État de sortie (écrit par la synchro Shopify)'],
  ];
  const CLOSED_V15 = ['13. Clôturée', 'Annulée'];

  /* La colonne v15 est CALCULEE, jamais saisie. Elle depend du champ Étape, mais aussi
   * de l'unite attribuee, de la signature, du N° de suivi aller, des dates et de la
   * caution. Gauthier (08/09) a place un dossier sur « 1. Commande » et l'a vu rester
   * en colonne 2 : c'est ce calcul qui parle, pas un enregistrement rate.
   *
   * D'ou `placeV15`, qui rend la colonne ET la raison en clair. Le volet l'affiche sous
   * le selecteur, pour que l'operateur lise ce qui retient le dossier au lieu de le
   * deviner. Toutes les conditions restent ici, une seule fois : dupliquer la raison
   * cote affichage, c'est se garantir qu'elle mentira au premier changement de regle. */
  function placeV15(loc, locs, aujourdHui) {
    const col = (colonne, raison) => ({ colonne, raison });
    const etape = loc['Étape'] || '';
    if (etape === 'Annulée') return col('Annulée', 'étape « Annulée »');
    const v11 = VERS_V11[etape] || '';
    const fin = finEffective(loc, locs);
    switch (v11) {
      case '1. Commande':
      case '2. Contrat':
        if (!(loc['Machine envoyée'] || []).length) return col('1. Payée', 'aucune unité attribuée');
        if (signatureEtat(loc) !== 'Signé') return col('2. Contrat', 'unité attribuée, contrat pas encore signé');
        return loc['N° suivi aller']
          ? col('4. Carton à préparer', 'contrat signé et N° de suivi aller saisi')
          : col('3. Étiquette à créer', 'contrat signé, pas encore de N° de suivi aller');
      case '3. Préparation':
        return loc['N° suivi aller']
          ? col('4. Carton à préparer', 'N° de suivi aller saisi')
          : col('3. Étiquette à créer', 'pas encore de N° de suivi aller');
      case '4. Expédition':
        return col('5. Livraison', 'étape « 4. Expédié »');
      case '6. Pendant la location':
        if (fin && fin < aujourdHui && encoreDehors(loc)) {
          return col('8. En retard', 'date de fin dépassée, appareil pas encore déposé');
        }
        if (fin && (fin === aujourdHui || fin === shiftYmd(aujourdHui, 1))) {
          return col('7. Fin demain', 'la location se termine aujourd\'hui ou demain');
        }
        return col('6. En location', 'location en cours');
      case '7. Retour':
        return etape === 'Retard retour (7.1)'
          ? col('8. En retard', 'étape « Retard retour (7.1) »')
          : col('9. Retour en transit', 'étape « 7. Retour déposé »');
      case '8. Contrôle retour':
        return col('10. Réception', 'étape « 8. Retour reçu / contrôle »');
      case '9. Clôture':
        return ['Oui', 'Partielle'].includes(loc['Caution remboursée'] || '')
          ? col('13. Clôturée', 'clôturée, caution remboursée')
          : col('11. Caution à rembourser', 'clôturée, caution pas encore remboursée');
      case '10. Facturation finale (si retenue)':
        return col('12. Retenue à valider', 'étape « Litige état (9.1) »');
      default:
        return col('1. Payée', 'étape non reconnue, dossier placé au début');
    }
  }

  function versV15(loc, locs, aujourdHui) {
    return placeV15(loc, locs, aujourdHui).colonne;
  }

  /* L'inverse de placeV15 : ce qu'il faut ECRIRE sur un dossier pour qu'il tombe dans
   * une colonne donnee.
   *
   * Demande de Gauthier (08/09) : « sans pouvoir mettre le dossier dans l'etape choisie
   * je n'ai pas pu verifier toutes les etapes ». Poser l'Étape ne suffit pas, plusieurs
   * colonnes ne se distinguent que par une date de fin, un N° de suivi ou la caution.
   *
   * C'est un outil de TEST, pas de gestion. Y placer un dossier ECRASE ces champs, et
   * sur une vraie location changer la date de fin change la duree, donc le loyer. Le
   * volet enumere les champs et fait confirmer avant d'ecrire.
   *
   * `manque` remplace le patch quand la colonne est hors d'atteinte : « 2. Contrat »
   * suppose une unite attribuee, et en inventer une serait pire que refuser. */
  function patchPourColonne(colonne, loc, aujourdHui) {
    const unite = (loc['Machine envoyée'] || []).length > 0;
    // Les trois colonnes « pendant la location » ne different QUE par la date de fin.
    const enLocation = (fin) => ({
      'Étape': '5. En location', 'Date fin prévue': fin, 'Date retour effective': null,
    });
    switch (colonne) {
      case '1. Payée':
        // Seule route possible : la branche 1/2 ne rend « 1. Payée » que sans unite.
        return { 'Étape': '1. Commande', 'Machine envoyée': [] };
      case '2. Contrat':
        return unite
          ? { 'Étape': '2. Contrat', 'Signature statut': 'Non envoyé', 'Contrat signé': false }
          : { manque: 'attribuer une unité au dossier avant de le placer ici' };
      case '3. Étiquette à créer':
        return { 'Étape': '3. Préparation', 'N° suivi aller': null };
      case '4. Carton à préparer':
        // Un vrai N° de suivi deja saisi est garde : ecraser un suivi Chronopost reel
        // par un faux serait la seule perte irrattrapable de cet outil.
        return { 'Étape': '3. Préparation', 'N° suivi aller': loc['N° suivi aller'] || 'TEST-ALLER' };
      case '5. Livraison':
        return { 'Étape': '4. Expédié' };
      case '6. En location':
        return enLocation(shiftYmd(aujourdHui, 7));
      case '7. Fin demain':
        return enLocation(shiftYmd(aujourdHui, 1));
      case '8. En retard':
        return enLocation(shiftYmd(aujourdHui, -1));
      case '9. Retour en transit':
        return { 'Étape': '7. Retour déposé' };
      case '10. Réception':
        return { 'Étape': '8. Retour reçu / contrôle' };
      case '11. Caution à rembourser':
        return { 'Étape': '9. Clôturée', 'Caution remboursée': 'Non' };
      case '12. Retenue à valider':
        return { 'Étape': 'Litige état (9.1)' };
      case '13. Clôturée':
        return { 'Étape': '9. Clôturée', 'Caution remboursée': 'Oui' };
      case 'Annulée':
        return { 'Étape': 'Annulée' };
      default:
        // « 0. Relance abandon » vit dans la table ABANDONS, pas dans une location.
        return { manque: `« ${colonne} » ne se pose pas depuis une location` };
    }
  }

  /* Grille du 22/08 (doc Pricing_Scenarios_V1) pour rallonge et extensions.
   * `jour` (le jour de retard) : arbitrage Lukas 30/08, l'ancienne majoration est morte
   * avec le contrat V6 ; un jour de retard = le tarif 1 jour derive du tarif 2 jours,
   * soit la grille de l'etape 8 du pipeline v15 : Go 65, Pro 85, Carbon 120, Ultra 170. */
  const TARIFS = {
    'Hypershell X Go':     { jour: 65,  rallonge: 20, ext: { 1: 50,  2: 100, 3: 130, 7: 170 } },
    'Hypershell X Pro':    { jour: 85,  rallonge: 25, ext: { 1: 70,  2: 140, 3: 180, 7: 210 } },
    'Hypershell X Carbon': { jour: 120, rallonge: 35, ext: { 1: 95,  2: 190, 3: 220, 7: 280 } },
    'Hypershell X Ultra':  { jour: 170, rallonge: 45, ext: { 1: 135, 2: 270, 3: 310, 7: 370 } },
  };

  /* Valeur de remplacement par modele : grille de l'etape 8 du pipeline v15 (30/08),
   * confirmee par les CGV art. 2.5 de septembre 2026. DEUX sources a jour concordent,
   * c'est donc la valeur contractuelle.
   * Les fiches FLOTTE portent encore 799/999/1399/1899 : ce sont les PRIX DE VENTE
   * Shopify du 25/08 recopies par fill-replacement.js, pas des valeurs opposables.
   * Depuis le 02/09 cette grille PRIME sur la fiche machine partout ou le montant part
   * vers un client (voir valeur_remplacement dans app.js). Nettoyer les fiches un jour,
   * mais le code ne doit plus en dependre. */
  const VALEURS_REMPLACEMENT = {
    'Hypershell X Go': 720, 'Hypershell X Pro': 832,
    'Hypershell X Carbon': 1279, 'Hypershell X Ultra': 1500,
  };

  /* Depots de garantie et Option Serenite, CGV de septembre 2026 art. 2.3 et 2.4.
   * Verifie le 01/09 contre le theme en ligne (location-configurator.liquid, un bloc par
   * modele) : le checkout facture exactement ces montants. C'est ce qui confirme
   * l'arbitrage Lukas du 30/08, « Deposit = same as we charge currently ».
   *
   * Le CRM n'ecrit JAMAIS ces valeurs : la caution arrive de Shopify avec la commande
   * (v15 etape 1). Cette grille sert uniquement a signaler un ecart a l'operateur.
   * Ecraser la valeur recue effacerait ce qui a reellement ete debite au client. */
  const CAUTIONS = {
    'Hypershell X Go':     { pleine: 500,  reduite: 250, serenite: 39 },
    'Hypershell X Pro':    { pleine: 600,  reduite: 300, serenite: 39 },
    'Hypershell X Carbon': { pleine: 900,  reduite: 450, serenite: 49 },
    'Hypershell X Ultra':  { pleine: 1200, reduite: 600, serenite: 49 },
  };

  /* Le depot attendu pour cette location, null si le modele est hors grille. */
  function cautionAttendue(loc) {
    const c = CAUTIONS[loc['Modèle commandé']];
    if (!c) return null;
    return loc['Option Sérénité'] ? c.reduite : c.pleine;
  }

  /* Bareme art. 12, « stocke dans le CRM » (v15 etape 12). Sert au calcul de retenue.
   * ATTENTION : article 12 du CONTRAT, pas des CGV. Dans les CGV de septembre 2026,
   * l'article 12 est la mediation de la consommation. */
  const BAREME_ART12 = [
    ["Rayure superficielle / marque d'usage", 60],
    ['Dommage sangle ou textile', 100],
    ['Dommage mécanique', 180],
    ['Dommage structure / articulation', 400],
    ['Câble ou chargeur manquant', 10],
    ['Perte de la batterie', 140],
  ];

  // Decalage d'une date YYYY-MM-DD de n jours. Midi local pour eviter qu'un changement
  // d'heure ne fasse basculer la date d'un jour.
  function shiftYmd(iso, n) {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* Meme chose, mais en JOURS OUVRES : samedi et dimanche ne comptent pas. Sert au
   * MAIL 10 « votre avis compte », que Gauthier veut a J+10 ouvres apres la cloture
   * (04/09) et non a J+10 calendaires, deux semaines pleines d'ecart de comportement
   * sur une annee. Les jours feries ne sont pas geres : il faudrait un calendrier, et
   * la demande d'avis n'est pas un courrier opposable.
   * ponytail: week-ends seulement, ajouter les feries si un delai contractuel s'en sert. */
  function shiftOuvres(iso, n) {
    let d = iso;
    for (let i = 0; i < n; i++) {
      do { d = shiftYmd(d, 1); } while ([0, 6].includes(new Date(d + 'T12:00:00').getDay()));
    }
    return d;
  }

  /* Le nom du point relais part tel quel dans un SMS. Le « · » (U+00B7) n'est pas dans
   * l'alphabet GSM 03.38 : un seul suffit a faire basculer TOUT le message en UCS-2, ou
   * un segment ne porte plus que 70 caracteres au lieu de 160. « Point Relais · Nantes »
   * faisait ainsi passer le SMS 2 a 2 segments (Gauthier, 04/09). La virgule dit la meme
   * chose et reste dans le jeu GSM. Normalise ici, une seule fois, parce que les quatre
   * endroits qui construisent {{adresse_point_relais}} finiraient sinon par diverger. */
  function pointRelais(v) {
    return String(v || '').replace(/\s*·\s*/g, ', ');
  }

  /* Une rallonge est une location a part entiere qui pointe sur celle d'origine. */
  function rallonges(loc, locs) {
    return (locs || []).filter(l => (l['Prolongation de'] || []).includes(loc.id));
  }

  /* L'echeance REELLE : la fin de la derniere rallonge, jamais « Date fin prévue ».
   * Cas reel #1005, due le 10/08 et rendue le 18/08, soit 8 jours de retard en
   * apparence. Elle etait prolongee jusqu'au 21/08 : zero jour de retard, rendue
   * 3 jours en avance. Facturer sur la date d'origine aurait facture 8 jours a tort. */
  function finEffective(loc, locs) {
    const fins = [loc['Date fin prévue'], ...rallonges(loc, locs).map(r => r['Date fin prévue'])]
      .filter(Boolean).sort();
    return fins.length ? fins[fins.length - 1] : null;
  }

  /* Jours de retard FACTURABLES.
   *
   * Le decompte s'arrete au DEPOT chez le transporteur, pas a l'arrivee chez Lumecav.
   * CGV art. 2.2 : « Le depot effectif du colis aupres du transporteur, constate par le
   * suivi du transporteur, met fin au decompte des jours supplementaires. » Meme regle
   * a l'etape 9 du pipeline v15.
   *
   * Corrige le 02/09. Avant, cette fonction lisait « Date retour effective », que le
   * bouton « Retour reçu à Lumecav » pose a l'ARRIVEE, alors que le bouton « Confirmer
   * le depot retour » pose « Date depot retour » et promet a l'ecran que « le compteur
   * de retard s'arrete ». Les jours de transport etaient donc factures a un client qui
   * avait rendu a l'heure, et l'ecran affirmait le contraire de ce que faisait le code.
   *
   * Repli sur « Date retour effective » pour les dossiers anciens ou le depot n'a jamais
   * ete saisi : sans lui, ces locations repasseraient a « pas encore rendu ».
   * On ne touche PAS aux autres lectures de « Date retour effective » (chronologie,
   * jalon « Retour reçu ») : la-bas elle veut bien dire l'arrivee chez Lumecav. */
  function joursRetard(loc, locs) {
    const fin = finEffective(loc, locs);
    const retour = loc['Date dépôt retour'] || loc['Date retour effective'];
    if (!fin || !retour) return null;
    const j = Math.round((new Date(retour + 'T12:00:00') - new Date(fin + 'T12:00:00')) / 86400000);
    return j > 0 ? j : 0;
  }

  function loyerFinal(loc, locs) {
    const t = TARIFS[loc['Modèle commandé']] || null;
    const base = Number(loc['Prix location']) || 0;
    const ext = rallonges(loc, locs).reduce((s, r) => s + (Number(r['Prix location']) || 0), 0);
    const jr = joursRetard(loc, locs) || 0;
    const retard = t ? jr * t.jour : 0;
    return { base, ext, jr, retard, total: base + ext + retard, tarifConnu: !!t };
  }

  /* L'appareil est-il encore chez le client ? Le depot suffit a repondre non, meme si
   * le dossier reste ouvert : c'est ce qui doit faire taire les relances de retard. */
  function encoreDehors(loc) {
    if (loc['Date retour effective']) return false;
    return !RENDUES.includes(loc['Étape'] || '');
  }

  /* Substitution de variables, volontairement betes : on lui donne le dictionnaire deja
   * construit. La version du navigateur (fillTemplate dans app.js) sait resoudre bien
   * plus de choses parce qu'elle a toute la base sous la main ; le serveur n'a besoin
   * que des variables des rappels et des paliers de retard.
   * Une variable inconnue reste visible telle quelle : un trou dans un message doit se
   * voir a la relecture, pas se remplacer silencieusement par du vide. */
  function remplir(texte, vars) {
    // \s* tolere une espace parasite dans les accolades ({{date_signature }}, deux fois
    // dans le contrat V13, piege documente dans contrat-x-series-v13.md) : sans ca la
    // variable ne matche jamais et reste visible telle quelle dans un contrat signe par
    // un vrai client, ce qui n'est acceptable nulle part contrairement a un message interne.
    // [\p{L}\p{N}_] et non \w : {{liste_dommages_barème}} (MAIL 9) porte un accent, et \w
    // s'arrete a [A-Za-z0-9_]. Le placeholder n'etait jamais examine et partait tel quel.
    return String(texte || '').replace(/\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu, (brut, cle) => {
      const v = vars[cle];
      return v === undefined || v === null || v === '' ? brut : String(v);
    });
  }

  /* remplir() sert partout a du texte brut (SMS, email) : jamais echappe, ca casserait
   * les accents. La page de signature injecte, elle, dans du HTML via innerHTML — un nom
   * ou une adresse client qui contiendrait "<" partirait alors comme balise, pas comme
   * texte. Cette variante echappe chaque VALEUR avant de la poser dans le gabarit, le
   * gabarit lui-meme (deja du HTML de confiance) n'est pas touche. Utilisee par le serveur
   * ET le navigateur, pour que le hash calcule cote serveur corresponde a ce qui s'affiche. */
  function echapperHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function remplirHtml(gabarit, vars) {
    const echappees = {};
    for (const [k, v] of Object.entries(vars)) echappees[k] = v === undefined || v === null ? v : echapperHtml(v);
    return remplir(gabarit, echappees);
  }

  const dateFr = (iso) => {
    if (!iso) return '';
    const [a, m, j] = String(iso).slice(0, 10).split('-');
    return `${j}/${m}/${a}`;
  };

  /* Les 15 variables du contrat V13 (docs/sources/contrat-x-series-v13.md, table "Champs
   * de fusion"), en un seul endroit pour que la page de signature et un futur appelant
   * server-side lisent la meme regle. `dateSignature` : null tant que le client n'a pas
   * encore clique Signer (previsualisation), sinon la date reelle de signature.
   *
   * `date_naissance` et `numero_serie_batterie` sont abandonnes (Gauthier, 02/09) : le
   * contrat les affiche encore, mais le CRM ne les remplit plus. Un tiret plutot qu'un
   * {{champ}} laisse visible : ce document part chez un vrai client, pas seulement en
   * lecture interne, un motif brise dans un contrat signe serait inacceptable. */
  function varsSignature(loc, client, machine, dateSignature) {
    return {
      // 'Nom' porte deja le nom complet (cle de rapprochement de la synchro Shopify,
      // voir add-airtable-fields.js) : le concatener avec Prenom doublait le prenom
      // ("Isabelle Isabelle Yung Serac"), trouve en verifiant la page live le 04/09.
      nom_prenom_locataire: client ? (client['Nom'] || '') : '',
      date_naissance: '—',
      adresse_locataire: client ? (client['Adresse'] || '') : '',
      email_locataire: client ? (client['Email'] || '') : '',
      telephone_locataire: client ? (client['Téléphone'] || '') : '',
      numero_serie_appareil: machine ? (machine['N° série'] || '') : '',
      modele: machine ? machine['Modèle'] : (loc['Modèle commandé'] || ''),
      numero_serie_batterie: '—',
      date_debut: dateFr(loc['Date début']),
      date_fin: dateFr(loc['Date fin prévue']),
      duree_jours: loc['Durée (jours)'] ?? '',
      loyer_total_ttc: loc['Prix location'] ?? '',
      depot_garantie: cautionAttendue(loc) ?? '',
      option_serenite_souscrite: loc['Option Sérénité'] ? 'Oui' : 'Non',
      date_signature: dateSignature ? dateFr(dateSignature) : '(à signer)',
    };
  }

  /* Deux champs de signature coexistent : « Signature statut » (l'axe cree le 22/08) et
   * « Contrat signé » (l'ancienne case). Le select fait autorite des qu'il est rempli, la
   * case ne sert que de repli, sinon une location signee a l'ancienne ressortirait comme
   * non signee. Regle montee ici le 24/08 parce que la chronologie en a besoin aussi. */
  function signatureEtat(loc) {
    const statut = loc['Signature statut'];
    if (statut) return statut;
    return loc['Contrat signé'] ? 'Signé' : 'Non envoyé';
  }

  /* Un champ date vaut « YYYY-MM-DD », un champ dateTime un ISO complet. Midi local pour
   * le premier, meme raison que shiftYmd : un changement d'heure ne doit pas decaler le jour. */
  const auMoment = (iso) => new Date(String(iso).length <= 10 ? String(iso) + 'T12:00:00' : String(iso));

  // Le jour local d'une horloge, en YYYY-MM-DD. Comparer deux de ces chaines repond a
  // « est-ce un jour plus tard ? » sans se soucier de l'heure ni du fuseau.
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  /* ---- Chronologie ----
   * Aucune table d'evenements. Tout se deduit des champs de date qui existent deja, ce qui
   * est exactement ce qui la fait marcher sur les onze locations historiques : une table
   * d'evenements serait vide pour elles, et le restera pour toute location anterieure a
   * sa creation. Le prix a payer est qu'un evenement sans champ de date est invisible.
   *
   * L'ordre du tableau ci-dessous ne sert qu'a departager deux evenements du meme jour. */
  const JALONS = [
    ['Signature envoyée le', 'Contrat envoyé à signer'],
    ['Date envoi colis', 'Colis expédié'],
    ['Signature signée le', 'Contrat signé'],
    ['Date début', 'Début de location'],
    ['Date fin prévue', 'Fin prévue'],
    ['Date dépôt retour', 'Retour déposé'],
    ['Date retour effective', 'Retour reçu'],
    ['Date remboursement', 'Caution remboursée'],
  ];

  function detailJalon(loc, champ) {
    if (champ === 'Date envoi colis') return loc['N° suivi aller'] ? 'suivi ' + loc['N° suivi aller'] : '';
    if (champ === 'Date dépôt retour') return loc['N° suivi retour'] ? 'suivi ' + loc['N° suivi retour'] : (loc['Point relais'] || '');
    if (champ === 'Date remboursement') {
      const m = loc['Montant remboursé'];
      return (m || m === 0) ? m + ' €' : (loc['Caution remboursée'] || '');
    }
    return '';
  }

  function chronologie(loc, db) {
    const locs = (db && db.locations) || [];
    const comms = (db && db.communications) || [];
    const ctrls = (db && db.controles) || [];
    const ev = [];
    const push = (iso, label, detail, type, rang, extra) => {
      if (iso) ev.push(Object.assign({ iso: String(iso), label, detail: detail || '', type, rang }, extra || {}));
    };

    JALONS.forEach(([champ, label], i) => push(loc[champ], label, detailJalon(loc, champ), 'jalon', i));

    for (const r of rallonges(loc, locs)) {
      push(r['Date début'] || r['Date fin prévue'], 'Rallonge ' + (r['Référence'] || ''),
        r['Date fin prévue'] ? "jusqu'au " + dateFr(r['Date fin prévue']) : '', 'rallonge', 20);
    }
    for (const m of comms) {
      if (!(m['Location'] || []).includes(loc.id)) continue;
      /* Une ligne Canal=Action est un geste d'operateur (etiquette creee, carton
       * prepare...), pas un message : type a part pour l'affichage, et « par qui »
       * en detail. C'est la regle 2 du pipeline V11 : template, canal, horodatage,
       * statut, et le contenu emporte pour le voir en un clic. */
      const action = m['Canal'] === 'Action';
      push(m['Date'], m['Titre'] || m['Canal'] || 'Message',
        action ? [m['Statut'], m['Par'] ? 'par ' + m['Par'] : ''].filter(Boolean).join(' · ')
               : [m['Canal'], m['Statut']].filter(Boolean).join(' · '),
        action ? 'action' : 'message', 30,
        { contenu: m['Contenu'] || '', canal: m['Canal'] || '', statut: m['Statut'] || '', par: m['Par'] || '' });
    }
    for (const k of ctrls) {
      if (!(k['Location'] || []).includes(loc.id)) continue;
      const incident = k['Type'] === 'Incident';
      push(k['Date'], incident ? 'Incident' : (k['Type'] || 'Contrôle'),
        k['Statut global'] || k['Statut'] || '', incident ? 'incident' : 'controle', 40);
    }

    return ev.sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : a.rang - b.rang));
  }

  /* La derniere chose qui s'est REELLEMENT passee. Un jalon date dans le futur, comme
   * « Fin prévue », n'est pas une action : c'est une prevision, et l'afficher comme
   * derniere action ferait croire que la location est finie alors qu'elle court. */
  function derniereAction(loc, db, maintenant) {
    const now = maintenant || new Date();
    const passes = chronologie(loc, db).filter(e => auMoment(e.iso) <= now);
    return passes.length ? passes[passes.length - 1] : null;
  }

  /* Ce qui attend quelqu'un. C'est cette liste qui colore une carte du pipeline en alerte.
   * Volontairement muette sur une location close : relancer sur un dossier termine est le
   * meilleur moyen de faire ignorer les alertes qui comptent. */
  function enAttente(loc, db, maintenant) {
    const now = maintenant || new Date();
    const out = [];
    const clos = CLOSED.includes(loc['Étape'] || '');

    const files = ((db && db.communications) || [])
      .filter(m => (m['Location'] || []).includes(loc.id) && m['Statut'] === 'À envoyer');
    if (files.length) out.push(files.length + (files.length > 1 ? ' messages en attente' : ' message en attente'));

    if (!clos) {
      const fin = finEffective(loc, (db && db.locations) || []);
      // En retard seulement a partir du LENDEMAIN, comme les paliers du planificateur qui
      // partent a J+1. Une location qui finit aujourd'hui n'est pas en retard : le client a
      // sa journee pour deposer, et l'afficher en alerte des le matin ferait crier au loup
      // sur toutes les locations qui se terminent normalement.
      if (fin && encoreDehors(loc) && ymd(now) > String(fin).slice(0, 10)) {
        out.push('Échéance dépassée le ' + dateFr(fin));
      }
      // La signature ne se reclame que tant que l'appareil est dehors. Une fois rendu,
      // personne ne fera signer le contrat retroactivement : ce serait du bruit permanent
      // sur des dossiers que rien ne peut plus faire avancer.
      if (encoreDehors(loc) && signatureEtat(loc) !== 'Signé') out.push('Contrat non signé');
      if (!(loc['Machine envoyée'] || []).length) out.push('Machine non attribuée');
    }
    if (loc['Étape'] === '9. Clôturée' && !loc['Caution remboursée']) out.push('Caution non remboursée');
    return out;
  }

  /* ---- Regularisation : ce qui est du, et par quel chemin le recuperer ----
   *
   * Regles posees par Lukas le 23/08, dans cet ordre precis :
   *   1. envoyer un LIEN DE PAIEMENT pour ce qui est du
   *   2. si le client ne le paie pas, prelever sur la CAUTION
   *
   * L ordre inverse etait ma suggestion, la sienne est meilleure : elle laisse la caution
   * intacte pour les gens qui paient simplement. Ne pas l inverser.
   *
   * Fait admis et non contournable : Shopify ne conserve pas la carte, donc debiter un
   * jour supplementaire est impossible tel que le contrat le decrit. D ou le plafond,
   * qui est la vraie limite du montage et pas un detail.
   */
  /* Un paiement Shopify accepte. Meme liste que le planificateur, qui ne relance que des
   * locations payees : la definition de « payee » ne doit exister qu'a un seul endroit. */
  const PAIEMENTS_VALIDES = ['PAID', 'PARTIALLY_PAID', 'PARTIALLY_REFUNDED'];
  const estPaye = (l) => PAIEMENTS_VALIDES.includes(l['Statut paiement'] || '');

  /* Ce que le client doit ENCORE.
   *
   * NE PAS comparer a « Prix total ». Verifie sur les onze locations le 24/08 :
   * Prix total = Prix location + Caution, sur les onze sans exception. Il contient donc la
   * caution, qui n'est pas un loyer. Comparer le loyer a ce champ faisait apparaitre un
   * trop-percu sur CHAQUE location, jusqu'a 600 euros, et une premiere version de ce
   * calcul le faisait. Le test ne l'avait pas vu parce que sa location fictive portait
   * Prix total = Prix location, ce qui n'arrive jamais en vrai.
   *
   * Le vrai modele : chaque ligne, la location d'origine comme chacune de ses rallonges,
   * est une commande Shopify payee d'avance. Ce qui reste du est donc la somme des lignes
   * NON payees, plus la penalite de retard, qui n'est facturee nulle part. */
  function montantDu(loc, locations) {
    const f = loyerFinal(loc, locations);
    const impaye = (l) => (estPaye(l) ? 0 : (Number(l['Prix location']) || 0));
    const lignes = impaye(loc) + rallonges(loc, locations).reduce((s, r) => s + impaye(r), 0);
    const brut = lignes + f.retard;
    return {
      du: Math.round(Math.max(0, brut) * 100) / 100,
      lignesImpayees: Math.round(lignes * 100) / 100,
      retard: Math.round(f.retard * 100) / 100,
      detail: f,
      // Sans tarif connu pour le modele, la part « retard » vaut zero et le total est
      // sous-evalue. Le dire, plutot que de reclamer un montant faux en silence.
      fiable: f.tarifConnu,
    };
  }

  /* Les deux montants de MAIL 8 (cloture) et MAIL 9 (retenue) : {{montant_retenu}} et
   * {{montant_restant}}. Ici et pas dans app.js, parce que le composeur du volet et la
   * mise en file du serveur doivent annoncer le MEME chiffre a un client.
   *
   * La regle n'est pas inventee, elle est deja ecrite dans la base : le champ « Montant
   * retenue proposé » porte « Calcule depuis le bareme. Jamais envoye au client tel
   * quel », et « Retenue validée le » porte « debloque l envoi de la facture ». La
   * chronologie de l'etape 12 dit la meme chose : retenue calculee, puis validee par
   * Lukasz, puis MAIL 9. Les deux mails parlent donc du montant VALIDE.
   *
   * D'ou le refus au milieu : une retenue proposee mais pas encore validee rend null.
   * Rendre 0 dirait au client qu'on ne retient rien, et annoncer la proposition
   * contredirait la regle du champ. Les deux erreurs portent sur de l'argent et se
   * decouvriraient apres l'envoi. L'appelant affiche un repere visible, l'operateur voit
   * qu'il manque une validation.
   *
   * Sans unite : les modeles portent deja le « € » (« {{montant_retenu}} € »). L'ajouter
   * ici redonnerait le « 462 € € » deja corrige une fois sur loyer_total_ttc. */
  function varsCaution(loc) {
    const nb = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
    const valide = nb(loc['Montant retenue validé']);
    const propose = nb(loc['Montant retenue proposé']);
    const caution = nb(loc['Caution']);

    if (valide === null && propose !== null && propose > 0) {
      return { montant_retenu: null, montant_restant: null, aValider: true };
    }
    const retenu = valide !== null ? valide : 0;
    /* Calcule depuis la caution, et surtout PAS depuis « Montant remboursé ».
     *
     * Ce champ semble etre la bonne source (c'est ce que le client a recu) et ne l'est
     * pas : il porte le virement ENTIER, caution comprise mais pas seulement. Verifie sur
     * la base reelle, dossier 1009 - Arnaud, caution de 300 et « Montant remboursé » a
     * 360, ses Notes expliquant « Go envoye au lieu du Pro commande : 60 EUR rembourses
     * en plus de la caution ». Le mail aurait annonce « Montant restitué : 360 € » juste
     * sous « Montant retenu sur votre caution », donc 60 € de caution qui n'ont jamais
     * existe.
     *
     * La phrase du mail parle de la caution : la reponse se calcule sur la caution. */
    const restant = caution === null ? null
      : Math.max(0, Math.round((caution - retenu) * 100) / 100);
    return { montant_retenu: retenu, montant_restant: restant, aValider: false };
  }

  /* Le plafond. La caution borne ce qui peut etre recupere SANS action du client.
   * Au-dela, le lien de paiement est la seule route, et si le client ne clique pas, il n'y
   * a aucun recours automatique. C'est la limite reelle du montage, elle doit etre affichee
   * et pas decouverte le jour ou un client doit 400 euros pour une caution de 300. */
  function plafond(loc) {
    const caution = Number(loc['Caution']) || 0;
    const dejaRembourse = Number(loc['Montant remboursé']) || 0;
    return Math.max(0, Math.round((caution - dejaRembourse) * 100) / 100);
  }

  /* Le plan de recuperation, dans l'ordre de Lukas. Rend une liste d'etapes a suivre, pas
   * une action : c'est un humain qui declenche, et la seconde etape n'existe que si la
   * premiere a echoue. */
  function planRecuperation(loc, locations) {
    const m = montantDu(loc, locations);
    const cap = plafond(loc);

    if (m.du === 0) {
      return { montant: 0, plafond: cap, decouvert: 0, fiable: m.fiable, etapes: [],
        note: 'Rien à régulariser.' };
    }

    const etapes = [{
      ordre: 1,
      action: 'lien-paiement',
      montant: m.du,
      libelle: `Envoyer un lien de paiement de ${m.du} €`,
    }, {
      ordre: 2,
      action: 'retenue-caution',
      montant: Math.min(m.du, cap),
      libelle: cap > 0
        ? `Si non payé sous délai, retenir ${Math.min(m.du, cap)} € sur la caution`
        : 'Aucune caution disponible pour une retenue',
      conditionnel: true,
    }];

    const decouvert = Math.round(Math.max(0, m.du - cap) * 100) / 100;
    return {
      montant: m.du,
      plafond: cap,
      decouvert,
      fiable: m.fiable,
      etapes,
      // Le seul cas vraiment dangereux : au-dessus de la caution, rien ne garantit le
      // recouvrement. Il faut que ce soit dit avant, pas apres.
      note: decouvert > 0
        ? `${decouvert} € au-dessus de la caution : ce montant dépend entièrement du client, aucun recours automatique.`
        : 'Couvert par la caution si le lien reste impayé.',
    };
  }

  /* ---- Attribution d'une machine (25/08) ----
   * Shopify vend un MODELE, pas un numero de serie : quelle unite physique part dans le
   * carton n'existe dans aucune de ses donnees. La regle ici choisit pour le CRM :
   * une unite du modele facture, ni vendue ni en SAV, libre sur la fenetre logistique
   * (envoi J-3 -> retour attendu J+2), la moins utilisee d'abord pour repartir l'usure.
   * C'est une REGLE DE CALENDRIER, pas la verite physique : si Lumecav met l'autre
   * unite dans le carton, on corrige dans le volet location. */
  function fenetreLoc(l) {
    const s = l['Date début'], e = l['Date retour effective'] || l['Date fin prévue'];
    return s && e ? [shiftYmd(s, -3), shiftYmd(e, 2)] : null;
  }

  function machineOccupee(mid, loc, locations) {
    const w = fenetreLoc(loc);
    if (!w) return false;
    return (locations || []).some(l => {
      if (l.id === loc.id || CLOSED.includes(l['Étape'] || '')) return false;
      if ((l['Machine envoyée'] || [])[0] !== mid) return false;
      const v = fenetreLoc(l);
      return v && v[0] <= w[1] && w[0] <= v[1];
    });
  }

  function machineProposee(loc, flotte, locations, estIndisponible) {
    const modele = loc['Modèle commandé'];
    if (!modele) return null; // sans modele on ne peut rien proposer d'honnete
    const indispo = estIndisponible || (m => ['Vendu', 'SAV / Réparation'].includes(m['Statut']));
    const cands = (flotte || []).filter(m => m['Type'] === 'Exosquelette' && m['Modèle'] === modele
      && !indispo(m) && !machineOccupee(m.id, loc, locations));
    if (!cands.length) return null;
    const usage = id => (locations || []).filter(l => (l['Machine envoyée'] || [])[0] === id).length;
    cands.sort((a, b) => usage(a.id) - usage(b.id) || (a['Nom'] || '').localeCompare(b['Nom'] || ''));
    return cands[0];
  }

  /* Le parcours d'une location a travers les jalons V11, calcule uniquement depuis ce que
   * les donnees prouvent. C'est la reponse a Lukas (25/08) : « for pipeline I want it
   * visible for all actions... so we know for every rent where we are and what happen ».
   * Etats : ok (fait) / file (attend quelqu'un ou un envoi) / absent (le systeme qui
   * produirait cet evenement n'existe pas encore) / futur (pas encore atteint).
   * Fonction pure : ctx = { locs, comms, controles, aujourdHui }, testable sans DOM. */
  function jalons(loc, ctx) {
    const j = [];
    const jjmm = s => s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) : '';
    const etapeV11 = VERS_V11[loc['Étape'] || ''] || '';
    const num = etapeV11 === 'Annulée' ? -1 : parseInt(etapeV11, 10) || 0;
    const rendu = !!loc['Date retour effective'] || num >= 8;
    const fin = finEffective(loc, ctx.locs) || '';
    const today = ctx.aujourdHui;
    const depasse = fin && fin < today
      ? Math.round((auMoment(today) - auMoment(fin)) / 86400000) : 0;
    const push = (t, s, d) => j.push({ t, s, d: d || '' });

    push('Commande créée', 'ok', jjmm((loc.createdTime || '').slice(0, 10)));

    const conf = (ctx.comms || []).find(m => /Confirmation de commande|Bienvenue commande/.test(m['Titre'] || ''));
    if (conf && conf['Statut'] === 'Envoyé') push('Confirmation client', 'ok', 'envoyée ' + jjmm(conf['Date']));
    else if (conf) push('Confirmation client', 'file', 'en file, jamais partie (pas de fournisseur branché)');
    else push('Confirmation client', 'absent', 'jamais mise en file');

    if (signatureEtat(loc) === 'Signé') push('Contrat signé', 'ok', jjmm(loc['Signature signée le']));
    else push('Contrat', 'absent', 'jamais envoyé, système de signature à construire');

    if (loc['N° suivi aller']) push('Étiquette Chronopost', 'ok', 'suivi ' + loc['N° suivi aller']);
    else if (num >= 3) push('Étiquette Chronopost', 'absent', 'aucune, API Chronopost à construire');
    else if (num >= 0) push('Étiquette Chronopost', 'futur');

    if (loc['Date envoi colis']) push('Expédition', 'ok', jjmm(loc['Date envoi colis']));
    else if (num >= 4) push('Expédition', 'ok', 'faite, date non tracée');
    else if (num >= 0) push('Expédition', 'futur');

    if (num >= 5) push('Livraison au relais', 'absent', 'aucun signal, webhook Chronopost absent');
    else if (num >= 0) push('Livraison au relais', 'futur');

    const rappel = (ctx.comms || []).find(m => /Rappel J-24h|Rappel fin/.test(m['Titre'] || ''));
    if (rappel) push('Rappel J-24h', rappel['Statut'] === 'Envoyé' ? 'ok' : 'file',
      rappel['Statut'] === 'Envoyé' ? jjmm(rappel['Date']) : 'en file');
    else if (num >= 4 && !rendu && fin >= today) push('Rappel J-24h', 'futur', 'attendu le ' + jjmm(shiftYmd(fin, -1)));
    else if (num >= 4) push('Rappel J-24h', 'absent', 'jamais parti');

    const nbRal = rallonges(loc, ctx.locs).length;
    if (nbRal) push('Prolongation', 'ok', nbRal + ' rallonge' + (nbRal > 1 ? 's' : ''));

    /* Le depot arrete le compteur de retard : un colis depose n'est plus en retard,
     * meme s'il n'est pas encore arrive a Lumecav (meme regle que RENDUES). */
    const depose = !!loc['Date dépôt retour'] || loc['Étape'] === '7. Retour déposé';
    if (depose) push('Dépôt retour', 'ok',
      loc['Date dépôt retour'] ? jjmm(loc['Date dépôt retour']) : 'déposé, date non tracée');

    if (loc['Date retour effective']) push('Retour reçu', 'ok', jjmm(loc['Date retour effective']));
    else if (num >= 8) push('Retour reçu', 'ok', loc['Issue'] === 'Rachat par le client'
      ? 'rachat par le client, pas de retour' : 'clôturée, date non tracée');
    else if (depose) push('Retour reçu', 'futur', 'en transit vers Lumecav');
    else if (num >= 4 && depasse > 0) push('Retour', 'file', 'attendu le ' + jjmm(fin) + ', dépassé J+' + depasse + ', escalade en file');
    else if (num >= 4) push('Retour', 'futur', fin ? 'attendu le ' + jjmm(fin) : '');

    /* Fiches du 26/08 : au 5e jour de retard, mise en demeure (art. 14bis), 48h avant le
     * debit de la valeur de remplacement. Le palier n'existe pas dans le scheduler
     * (repousse le 23/08), les fiches le reactivent : rouge tant qu'il n'est pas construit. */
    if (!depose && !rendu && num >= 4 && depasse >= 5)
      push('Mise en demeure J+5', 'absent', 'palier à construire (art. 14bis, fiches du 26/08)');

    /* Une ligne CONTROLES datee avant l'echeance est une inspection de depart, pas le
     * controle retour (cas reel : 1013, inspection le jour de l'expedition). */
    const ctrl = (ctx.controles || []).find(c => (c['Location'] || []).includes(loc.id)
      && (!fin || String(c['Date'] || '').slice(0, 10) >= fin || !!loc['Date retour effective']));
    if (ctrl && rendu) push('Contrôle retour', 'ok', jjmm(String(ctrl['Date'] || '').slice(0, 10)));
    else if (rendu && num !== -1) push('Contrôle retour', 'file', 'à saisir dans Entretien');

    /* Phase 10 des fiches du 26/08 : calcul de retenue propose par le CRM (bareme art. 12
     * + fiches dommage), valide par Lukasz seul, puis MAIL 5bis. Rien de tout cela n'existe. */
    if (etapeV11.startsWith('10'))
      push('Retenue caution', 'absent', 'calcul barème art. 12 + validation Lukasz à construire');

    if (['Oui', 'Partielle'].includes(loc['Caution remboursée'] || ''))
      push('Caution remboursée', 'ok', loc['Montant remboursé'] ? loc['Montant remboursé'] + ' €' : '');
    else if (rendu && num !== -1) push('Caution', 'file', 'à rembourser');
    else if (num >= 0) push('Caution', 'futur');

    if (num === 9 || rendu) push('Facture', 'absent', 'aucune, génération à construire');
    return j;
  }

  /* Decoupe un texte en morceaux « texte » et « lien ». Sert aux lignes de carte, dont
   * le contenu vient d'Airtable : la zone étiquettes doit afficher des liens cliquables
   * (Gauthier, 02/09), et le reste doit rester du texte inerte.
   *
   * Le decoupage est ici, pas dans app.js, pour deux raisons : il est testable sous node
   * (test-liens.js), et il ne fabrique aucun noeud DOM. C'est app.js qui decide quoi en
   * faire. Aucune concatenation de HTML nulle part : le contenu n'est pas a nous. */
  function segmentsLiens(txt) {
    const s = String(txt == null ? '' : txt);
    const out = [];
    let i = 0;
    for (const m of s.matchAll(/https?:\/\/[^\s]+/g)) {
      if (m.index > i) out.push({ type: 'texte', valeur: s.slice(i, m.index) });
      out.push({ type: 'lien', valeur: m[0] });
      i = m.index + m[0].length;
    }
    if (i < s.length) out.push({ type: 'texte', valeur: s.slice(i) });
    return out;
  }

  return {
    segmentsLiens,
    STEPS, CLOSED, ALERT_STEPS, RENDUES, TARIFS, VALEURS_REMPLACEMENT, BAREME_ART12,
    CAUTIONS, cautionAttendue,
    ETAPES_V11, VERS_V11, CLOSED_V11, jalons,
    ETAPES_V15, CLOSED_V15, versV15, placeV15, patchPourColonne,
    fenetreLoc, machineOccupee, machineProposee,
    shiftYmd, shiftOuvres, pointRelais, rallonges, finEffective, joursRetard, loyerFinal, encoreDehors,
    remplir, remplirHtml, dateFr, signatureEtat, varsSignature, auMoment, PAIEMENTS_VALIDES, estPaye,
    montantDu, plafond, planRecuperation, varsCaution,
    chronologie, derniereAction, enAttente,
  };
}));
