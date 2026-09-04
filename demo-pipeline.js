/* Locations de DEMONSTRATION, une par colonne du pipeline v15.
 *
 * Pourquoi : Gauthier, 02/09 : « juste des fakes locations, à chaque étape et les mails
 * et SMS validés à chaque étape, pour qu'on puisse vérifier que tous les éléments sont
 * présents, que ce sont les bons mails aux bons endroits avant le déploiement. »
 * On ne peut pas relire une carte qui n'existe pas, ni un message qui n'a jamais été
 * écrit sur un dossier.
 *
 * Ce module FABRIQUE des locations fictives, une par colonne v15, et les messages qui
 * vont avec. Il n'écrit RIEN dans Airtable. Deux points d'entrée seulement :
 *   - `node build-review.js --demo`  -> un fichier html autonome
 *   - DEMO_PIPELINE=1 dans .env      -> le CRM local sert la démo par-dessus le réel
 * Aucune de ces lignes ne touche la base.
 *
 * Les fiches sont marquées : référence préfixée DEMO, client « Démo », note explicite.
 * Impossible de les confondre avec un vrai dossier, y compris dans une capture d'écran.
 *
 * DEUX REGLES D'HONNETETE, elles font toute la valeur de la relecture :
 *
 *   1. La colonne d'arrivée n'est pas choisie à la main. Elle est DEDUITE par
 *      `versV15()`, exactement comme pour une vraie location. Une carte qui apparaît
 *      au mauvais endroit signale un vrai bug de placement, pas un décor.
 *
 *   2. Le titre et le texte des messages viennent des VRAIS modèles de la table
 *      MODELES MESSAGES, sans retouche. Un modèle absent de la base reste absent ici :
 *      la ligne manquante est le constat, pas un oubli du script. Tordre un titre pour
 *      faire verdir une ligne de carte reviendrait à cacher exactement ce que Gauthier
 *      cherche à vérifier.
 */
'use strict';
const R = require('./public/rental');

const jour = (base, n) => R.shiftYmd(base, n);
const horo = (ymd, h) => new Date(`${ymd}T${String(h).padStart(2, '0')}:00:00Z`).toISOString();

/* Un dossier fictif complet. Les champs sont ceux de la vraie table LOCATIONS
 * (voir la sauvegarde Airtable), pas une forme inventée : les cartes et le volet
 * lisent les mêmes clés que pour un dossier réel. */
function fiche(i, cible, modele, patch, aujourdHui) {
  const court = modele.replace('Hypershell X ', '');
  const debut = patch['Date début'] || jour(aujourdHui, -3);
  const fin = patch['Date fin prévue'] || jour(debut, 7);
  return {
    id: 'demo-loc-' + i,
    createdTime: new Date(debut + 'T09:00:00Z').toISOString(),
    'Référence': `DEMO ${i} · ${cible}`,
    'N° commande': `DEMO-${1000 + i}`,
    'Modèle commandé': modele,
    'Durée (jours)': 7,
    'Date début': debut,
    'Date fin prévue': fin,
    'Prix location': { Go: 210, Pro: 259, Carbon: 350, Ultra: 462 }[court],
    'Prix total': { Go: 210, Pro: 259, Carbon: 350, Ultra: 462 }[court],
    'Caution': (R.CAUTIONS && R.CAUTIONS[modele] ? R.CAUTIONS[modele].pleine : null),
    'Statut paiement': 'Payée',
    'Client': ['demo-cli-' + i],
    'Notes': `Dossier de DEMONSTRATION, fabriqué pour la relecture du pipeline. Sert à montrer la colonne « ${cible} » et les messages attendus à cette étape. Rien de tout ceci n'existe dans Airtable.`,
    ...patch,
  };
}

const client = (i, nom, ville) => ({
  id: 'demo-cli-' + i,
  'Nom': nom, 'Prénom': nom.split(' ')[0],
  'Téléphone': '06 00 00 00 ' + String(10 + i).slice(-2),
  'Email': 'demo' + i + '@exemple.test',
  'Adresse': ville,
  'Notes': 'Client de démonstration.',
});

/* Une recette par colonne v15. Chaque entrée dit :
 *   - `patch`   : ce qu'il faut poser sur le dossier pour que versV15() le range là,
 *                 en suivant le vrai branchement (rental.js, versV15) ;
 *   - `machine` : true fait attribuer une unité libre du parc ;
 *   - `msgs`    : les messages attendus à cette étape d'après la spec v15
 *                 (ETAPES_V15), par leur NOM EXACT dans MODELES MESSAGES.
 *                 `ref` dit sur quelle date le message s'accroche (creation, debut,
 *                 fin), `off` le décalage en jours, `h` l'heure.
 *
 * Une étape sans `msgs` est une étape sans message client dans la spec : notification
 * interne (Jay, Lumecav), scan transporteur, questionnaire. Ce n'est pas un trou.
 */
function recettes(aujourdHui) {
  return [
    { cible: '1. Payée', modele: 'Hypershell X Go', machine: false, patch: {
        'Étape': '1. Commande', 'Date début': jour(aujourdHui, 6), 'Date fin prévue': jour(aujourdHui, 13) },
      msgs: [
        { nom: 'Email 1 - Confirmation', ref: 'creation', off: 0, h: 9 },
        { nom: 'SMS 1 - Confirmation', ref: 'creation', off: 0, h: 9 },
        { nom: 'WhatsApp 1 - Bienvenue commande', ref: 'creation', off: 0, h: 9 },
      ] },

    /* Machine attribuée mais signature NON signée : c'est ce couple, et lui seul, qui
     * range le dossier en « 2. Contrat » (versV15, branche 1. Commande / 2. Contrat). */
    { cible: '2. Contrat', modele: 'Hypershell X Pro', machine: true, patch: {
        'Étape': '2. Contrat', 'Signature statut': 'Envoyée',
        'Date début': jour(aujourdHui, 5), 'Date fin prévue': jour(aujourdHui, 12),
        'Signature envoyée le': jour(aujourdHui, -4) },
      msgs: [
        { nom: 'Email 2 - Contrat à signer', ref: 'creation', off: 0, h: 10 },
        { nom: 'WhatsApp 2 - Invitation signature', ref: 'creation', off: 0, h: 10 },
        { nom: 'Email 2bis - Relance J+1', ref: 'creation', off: 1, h: 10 },
        { nom: 'Email 2ter - Relance J+3', ref: 'creation', off: 3, h: 10 },
        { nom: 'WhatsApp - Contrat non signé J+3', ref: 'creation', off: 3, h: 10 },
      ] },

    /* Le seul dossier signé qui ne soit pas encore parti : c'est ici que l'accusé de
     * signature v15 a un sens, sur la carte du dossier « 2. Contrat » il serait envoyé
     * à quelqu'un qui n'a justement pas signé. */
    /* Les deux liens d'etiquette sont poses ici pour que Gauthier voie la zone remplie :
     * c'est le point qu'il a demande de verifier (02/09 16:32). URL fictives, comme le
     * reste de la fiche DEMO. */
    { cible: '3. Étiquette à créer', modele: 'Hypershell X Carbon', machine: true, patch: {
        'Étape': '2. Contrat', 'Signature statut': 'Signé',
        /* Pas de « N° suivi aller » ici : versV15 s'en sert pour faire passer le dossier
         * a l'etape 4, la carte quitterait la colonne qu'elle est censee illustrer.
         * test-modeles.js a attrape exactement ca. Les liens d'etiquette, eux, ne pesent
         * sur aucun routage. */
        'Étiquette aller': 'https://exemple.exoboost.fr/etiquettes/DEMO-aller.pdf',
        'Étiquette retour': 'https://exemple.exoboost.fr/etiquettes/DEMO-retour.pdf',
        'Date début': jour(aujourdHui, 4), 'Date fin prévue': jour(aujourdHui, 11) },
      msgs: [
        { nom: 'Email 2.1 - Confirmation signature', ref: 'creation', off: 1, h: 11 },
      ] },

    { cible: '4. Carton à préparer', modele: 'Hypershell X Ultra', machine: true, patch: {
        'Étape': '3. Préparation', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A1234567890',
        'Date début': jour(aujourdHui, 3), 'Date fin prévue': jour(aujourdHui, 10) },
      /* TROU V15 : l'ancien Email 4 / SMS 3 « carton en préparation » disparaît, leurs
       * numéros sont réattribués au rappel de fin de location. Aucun message client ne
       * reste à cette étape, seul le WhatsApp survit (le document ne traite pas WhatsApp).
       * Question posée à Gauthier le 02/09, pas encore tranchée. */
      msgs: [
        { nom: 'WhatsApp 3 - Carton en préparation', ref: 'debut', off: -2, h: 11 },
      ] },

    { cible: '5. Livraison', modele: 'Hypershell X Go', machine: true, patch: {
        'Étape': '4. Expédié', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A2234567890',
        'Date envoi colis': jour(aujourdHui, -1),
        'Date début': jour(aujourdHui, 1), 'Date fin prévue': jour(aujourdHui, 8) },
      msgs: [] },

    { cible: '6. En location', modele: 'Hypershell X Pro', machine: true, patch: {
        'Étape': '5. En location', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A3234567890',
        'Date début': jour(aujourdHui, -2), 'Date fin prévue': jour(aujourdHui, 5) },
      msgs: [
        { nom: 'Email 3 - Exo arrivé + guides', ref: 'debut', off: 0, h: 14 },
        { nom: 'SMS 2 - Arrivée', ref: 'debut', off: 0, h: 14 },
        { nom: 'WhatsApp 4 - Bienvenue réception', ref: 'debut', off: 0, h: 14 },
      ] },

    // fin = demain -> la branche « 7. Fin demain » de versV15
    { cible: '7. Fin demain', modele: 'Hypershell X Carbon', machine: true, patch: {
        'Étape': '6. Rappel J-24h envoyé', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A4234567890',
        'Date début': jour(aujourdHui, -6), 'Date fin prévue': jour(aujourdHui, 1) },
      msgs: [
        { nom: 'Email 4 - Rappel', ref: 'fin', off: -1, h: 18 },
        { nom: 'SMS 3 - Rappel', ref: 'fin', off: -1, h: 18 },
        { nom: 'WhatsApp 5 - Rappel fin de location', ref: 'fin', off: -1, h: 18 },
      ] },

    /* Retard de 2 jours. V15 supprime toute l'escalade : plus de paliers J+1 à J+4, plus
     * de mise en demeure J+5, un seul déclenchement à 18h le jour de la fin (SMS 4 puis
     * Email 5). Les CGV V5 art. 2.2 vont dans le même sens, la fenêtre de 24h a disparu.
     * Reste la contradiction avec l'article 14bis du contrat V13, qui garde la mise en
     * demeure J+5 : question ouverte pour Gauthier. */
    { cible: '8. En retard', modele: 'Hypershell X Ultra', machine: true, patch: {
        'Étape': 'Retard retour (7.1)', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A5234567890',
        'Date début': jour(aujourdHui, -9), 'Date fin prévue': jour(aujourdHui, -2) },
      msgs: [
        { nom: 'SMS 4 - Retard', ref: 'fin', off: 0, h: 18 },
        { nom: 'Email 5 - Retard', ref: 'fin', off: 0, h: 18 },
        { nom: 'WhatsApp 6bis - Points relais fermés', ref: 'fin', off: 0, h: 20 },
        { nom: 'WhatsApp 6ter - Palier retard', ref: 'fin', off: 2, h: 10, vars: { numero_jour: 2 } },
      ] },

    { cible: '9. Retour en transit', modele: 'Hypershell X Go', machine: true, patch: {
        'Étape': '7. Retour déposé', 'Signature statut': 'Signé',
        'N° suivi aller': 'DEMO6A6234567890', 'N° suivi retour': 'DEMO6R6234567890',
        'Date début': jour(aujourdHui, -9), 'Date fin prévue': jour(aujourdHui, -2),
        'Date dépôt retour': jour(aujourdHui, -2) },
      msgs: [
        { nom: 'Email 6 - Dépôt confirmé', ref: 'fin', off: 0, h: 17 },
        { nom: 'WhatsApp 6 - Confirmation de dépôt', ref: 'fin', off: 0, h: 17 },
      ] },

    { cible: '10. Réception', modele: 'Hypershell X Pro', machine: true, patch: {
        'Étape': '8. Retour reçu / contrôle', 'Signature statut': 'Signé',
        'N° suivi aller': 'DEMO6A7234567890', 'N° suivi retour': 'DEMO6R7234567890',
        'Date début': jour(aujourdHui, -12), 'Date fin prévue': jour(aujourdHui, -5),
        'Date dépôt retour': jour(aujourdHui, -5), 'Date retour effective': jour(aujourdHui, -3) },
      msgs: [], controle: 'Contrôle retour' },

    // cloture en cours, caution NON remboursee -> « 11. Caution à rembourser »
    { cible: '11. Caution à rembourser', modele: 'Hypershell X Carbon', machine: true, patch: {
        'Étape': '9. Clôturée', 'Signature statut': 'Signé', 'Caution remboursée': '',
        'N° suivi aller': 'DEMO6A8234567890', 'N° suivi retour': 'DEMO6R8234567890',
        'Date début': jour(aujourdHui, -14), 'Date fin prévue': jour(aujourdHui, -7),
        'Date dépôt retour': jour(aujourdHui, -7), 'Date retour effective': jour(aujourdHui, -5) },
      msgs: [
        { nom: 'Email 7 - OK + retour caution 7j', ref: 'fin', off: 2, h: 12 },
      ], controle: 'Contrôle retour' },

    /* Litige état -> v11 « 10. Facturation finale » -> colonne 12. L'incident du
     * contrôle est ce que la carte compte, il doit donc exister. */
    { cible: '12. Retenue à valider', modele: 'Hypershell X Ultra', machine: true, patch: {
        'Étape': 'Litige état (9.1)', 'Signature statut': 'Signé',
        'N° suivi aller': 'DEMO6A9234567890', 'N° suivi retour': 'DEMO6R9234567890',
        'Date début': jour(aujourdHui, -16), 'Date fin prévue': jour(aujourdHui, -9),
        'Date dépôt retour': jour(aujourdHui, -9), 'Date retour effective': jour(aujourdHui, -7) },
      msgs: [
        { nom: 'Email 9 - Retenu sur caution', ref: 'fin', off: 3, h: 12 },
      ], controle: 'Contrôle retour', incident: true },

    { cible: '13. Clôturée', modele: 'Hypershell X Go', machine: true, patch: {
        'Étape': '9. Clôturée', 'Signature statut': 'Signé', 'Caution remboursée': 'Oui',
        'N° suivi aller': 'DEMO6B1234567890', 'N° suivi retour': 'DEMO6S1234567890',
        'Date début': jour(aujourdHui, -21), 'Date fin prévue': jour(aujourdHui, -14),
        'Date dépôt retour': jour(aujourdHui, -14), 'Date retour effective': jour(aujourdHui, -12) },
      msgs: [
        { nom: 'Email 8 - Caution remboursée', ref: 'fin', off: 3, h: 12 },
        { nom: 'Email 10 - Avis, prévu', ref: 'fin', off: 10, h: 9 },
      ], controle: 'Contrôle retour' },

    { cible: 'Annulée', modele: 'Hypershell X Pro', machine: false, patch: {
        'Étape': 'Annulée', 'Issue': 'Retour normal',
        'Date début': jour(aujourdHui, 10), 'Date fin prévue': jour(aujourdHui, 17) },
      msgs: [] },
  ];
}

/* Les variables des modèles, mêmes sources que runRelances (server.js). Une variable
 * sans source reste visible sous la forme {{nom}} : c'est voulu, remplir() ne comble
 * pas les trous et un trou visible est un trou qu'on peut corriger. */
function variables(loc, cli, machine, extra) {
  const t = R.TARIFS[loc['Modèle commandé']] || null;
  return {
    prenom: cli ? String(cli['Prénom'] || cli['Nom'] || '').split(' ')[0] : '',
    modele: machine ? machine['Modèle'] : loc['Modèle commandé'],
    date_debut: R.dateFr(loc['Date début']),
    date_fin: R.dateFr(loc['Date fin prévue']),
    adresse_point_relais: R.pointRelais(loc['Point relais']),
    adresse_client: cli ? cli['Adresse'] : '',
    loyer_total_ttc: loc['Prix location'] ? `${loc['Prix location']} €` : '',
    montant_caution: loc['Caution'] || '',
    depot_garantie: loc['Caution'] || '',
    montant_jour: t ? t.jour : null,
    prix_rallonge: t ? t.rallonge : null,
    valeur_remplacement: R.VALEURS_REMPLACEMENT[loc['Modèle commandé']] || null,
    ...(extra || {}),
  };
}

/* Un message de démo à partir d'un VRAI modèle. Le titre porte le nom du modèle tel
 * qu'il est en base, sans retouche : si la carte v15 ne fait pas verdir sa ligne, c'est
 * que le libellé de la carte et le nom du modèle ne se correspondent pas, et c'est
 * précisément ce qu'il faut voir. */
function message(i, k, loc, cli, machine, m, modeles) {
  const base = m.ref === 'fin' ? loc['Date fin prévue']
    : m.ref === 'debut' ? loc['Date début']
      : String(loc.createdTime).slice(0, 10);
  const quand = horo(jour(base, m.off || 0), m.h == null ? 10 : m.h);
  const t = modeles.find(x => x['Nom'] === m.nom);

  if (!t) {
    return {
      id: `demo-msg-${i}-${k}`,
      'Titre': `[DEMO] ${m.nom}`,
      'Canal': /^SMS/.test(m.nom) ? 'SMS' : /^WhatsApp/.test(m.nom) ? 'WhatsApp' : 'Email',
      'Statut': 'À envoyer', 'Date': quand,
      'Contenu': `MODELE ABSENT DE LA BASE.\n\nLa spec v15 attend « ${m.nom} » à cette étape, mais aucun modèle de ce nom n'existe dans la table MODELES MESSAGES. Il n'y a donc aucun texte à relire, et rien ne partirait au client aujourd'hui.`,
      'Location': [loc.id], 'Client': [cli.id],
    };
  }

  const texte = R.remplir(t['Texte'] || '', variables(loc, cli, machine, m.vars));
  const trous = texte.includes('{{')
    ? "\nVariables encore visibles entre accolades : elles n'ont pas de source dans le CRM aujourd'hui."
    : '';
  return {
    id: `demo-msg-${i}-${k}`,
    'Titre': `[DEMO] ${t['Nom']}`,
    'Canal': t['Canal'],
    'Statut': 'Envoyé',
    'Date': quand,
    'Contenu': `${texte}\n\n. . .\nDEMO · modèle « ${t['Nom']} » (table MODELES MESSAGES), texte non retouché.${trous}`,
    'Location': [loc.id], 'Client': [cli.id],
  };
}

/* Ajoute au snapshot une location de démo par colonne v15, avec ses messages.
 *
 * `toutes` (défaut) place une carte dans CHAQUE colonne, y compris celles déjà
 * occupées par un vrai dossier : Gauthier relit les 14 étapes, pas seulement celles
 * qui se trouvent vides le jour où il ouvre le CRM.
 * `{ toutes: false }` revient au comportement du 02/09 au matin, qui ne remplissait
 * que les colonnes vides. */
function ajouterDemo(snapshot, aujourdHui, opts) {
  const toutes = !opts || opts.toutes !== false;
  const occupees = new Set(snapshot.LOCATIONS.map(l => R.versV15(l, snapshot.LOCATIONS, aujourdHui)));
  const noms = ['Camille Démo', 'Alex Démo', 'Dominique Démo', 'Sacha Démo', 'Charlie Démo',
    'Noa Démo', 'Louison Démo', 'Andrea Démo', 'Maxime Démo', 'Gabriel Démo',
    'Lou Démo', 'Elyo Démo', 'Robin Démo', 'Swann Démo'];
  const villes = ['Relais Colis · Paris 11e', 'Relais Colis · Lyon 3e', 'Point Relais · Bordeaux Centre',
    'Relais Colis · Lille', 'Point Relais · Nantes', 'Relais Colis · Toulouse',
    'Point Relais · Rennes', 'Relais Colis · Nice', 'Point Relais · Strasbourg',
    'Relais Colis · Montpellier', 'Point Relais · Grenoble', 'Relais Colis · Rouen',
    'Point Relais · Dijon', 'Relais Colis · Angers'];

  const ajoutees = [];
  const manquants = [];
  let i = 0;
  for (const r of recettes(aujourdHui)) {
    if (!toutes && occupees.has(r.cible)) continue; // une vraie location occupe deja la colonne
    i += 1;
    const patch = { ...r.patch, 'Point relais': villes[i - 1] };
    let machine = null;
    if (r.machine) {
      // une unite du modele demandé, libre de préférence : la démo ne doit pas faire
      // apparaître un faux conflit de calendrier sur une vraie machine.
      machine = snapshot.FLOTTE.find(x => x['Type'] === 'Exosquelette' && x['Modèle'] === r.modele
        && !R.machineOccupee(x.id, { 'Date début': patch['Date début'], 'Date fin prévue': patch['Date fin prévue'] }, snapshot.LOCATIONS))
        || snapshot.FLOTTE.find(x => x['Type'] === 'Exosquelette' && x['Modèle'] === r.modele)
        || null;
      if (machine) patch['Machine envoyée'] = [machine.id];
    }
    const cli = client(i, noms[i - 1], villes[i - 1]);
    const loc = fiche(i, r.cible, r.modele, patch, aujourdHui);
    snapshot.CLIENTS.push(cli);
    snapshot.LOCATIONS.push(loc);

    snapshot.COMMUNICATIONS.push({
      id: 'demo-comm-' + i,
      'Titre': 'Dossier de démonstration créé',
      'Canal': 'Action', 'Statut': 'Fait', 'Par': 'Script de démo',
      'Date': new Date(patch['Date début'] + 'T09:05:00Z').toISOString(),
      'Contenu': `Fabriqué pour la relecture du pipeline, colonne « ${r.cible} ». Aucune écriture Airtable.`,
      'Location': [loc.id], 'Client': [cli.id],
    });

    (r.msgs || []).forEach((m, k) => {
      const rec = message(i, k, loc, cli, machine, m, snapshot.MODELES || []);
      if (rec['Statut'] === 'À envoyer') manquants.push(`${r.cible} → ${m.nom}`);
      snapshot.COMMUNICATIONS.push(rec);
    });

    /* Les colonnes 10 à 13 lisent CONTROLES : sans fiche de contrôle, la carte affiche
     * « Contrôlé » en gris et « Incidents : 0 », donc rien à relire. */
    if (r.controle) {
      snapshot.CONTROLES.push({
        id: 'demo-ctrl-' + i,
        'Titre': `DEMO ${i} · contrôle retour`, 'Type': r.controle,
        'Date': patch['Date retour effective'] || aujourdHui,
        'Statut global': r.incident ? 'Réserves' : 'Validé',
        'Description': 'Contrôle de DEMONSTRATION. Aucune écriture Airtable.',
        'Location': [loc.id], ...(machine ? { 'Machine': [machine.id] } : {}),
      });
    }
    if (r.incident) {
      snapshot.CONTROLES.push({
        id: 'demo-inc-' + i,
        'Titre': `DEMO ${i} · rayure coque`, 'Type': 'Incident',
        'Date': patch['Date retour effective'] || aujourdHui,
        'Statut global': 'Réserves',
        'Description': "Incident de DEMONSTRATION, pour que l'écran de retenue ait quelque chose à calculer. Aucune écriture Airtable.",
        'Location': [loc.id], ...(machine ? { 'Machine': [machine.id] } : {}),
      });
    }

    ajoutees.push(`${r.cible} (${r.modele.replace('Hypershell X ', '')}, ${(r.msgs || []).length} message(s))`);
  }
  return { ajoutees, manquants };
}

module.exports = { ajouterDemo, recettes };
