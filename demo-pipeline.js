/* Locations de DEMONSTRATION, une par colonne v15 vide.
 *
 * Pourquoi : Gauthier, 02/09 : « les étapes du pipeline n'ont pas bougé de mon côté, y en a
 * toujours plein de vides. Sans avoir de locations qui s'affichent à ces étapes je ne sais pas
 * trop comment vérifier les éléments. » Il a raison : sur les 14 colonnes du pipeline v15,
 * 9 sont vides avec les vraies données, parce que les 13 locations réelles se concentrent
 * sur 5 étapes. On ne peut pas relire une carte qui n'existe pas.
 *
 * Ce module FABRIQUE des locations fictives placées dans les colonnes vides. Il n'écrit
 * RIEN dans Airtable : il est appelé par `node build-review.js --demo`, qui produit un
 * fichier html autonome. Aucune de ces lignes ne touche la base ni le serveur.
 *
 * Les fiches sont marquées : référence préfixée DEMO, client « Démo », note explicite.
 * Impossible de les confondre avec un vrai dossier, y compris dans une capture d'écran.
 *
 * La colonne d'arrivée n'est pas choisie à la main : elle est DEDUITE par `versV15()`,
 * exactement comme pour une vraie location. C'est ce qui rend la démo honnête, une carte
 * qui apparaît au mauvais endroit signale un vrai bug de placement, pas un décor.
 */
'use strict';
const R = require('./public/rental');

const jour = (base, n) => R.shiftYmd(base, n);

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
    'Notes': `Dossier de DEMONSTRATION, fabriqué pour la relecture du pipeline. Sert à montrer la colonne « ${cible} », qui est vide avec les données réelles. Rien de tout ceci n'existe dans Airtable.`,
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

/* Une recette par colonne vide. Chaque entrée dit ce qu'il faut poser sur le dossier pour
 * que versV15() le range là, en suivant le vrai branchement (rental.js, versV15).
 * `machine` = true fait attribuer une unité libre du parc au moment de la construction. */
function recettes(aujourdHui) {
  return [
    { cible: '1. Payée', modele: 'Hypershell X Go', machine: false, patch: {
      'Étape': '1. Commande', 'Date début': jour(aujourdHui, 6), 'Date fin prévue': jour(aujourdHui, 13) } },

    { cible: '3. Étiquette à créer', modele: 'Hypershell X Pro', machine: true, patch: {
      'Étape': '2. Contrat', 'Signature statut': 'Signé',
      'Date début': jour(aujourdHui, 4), 'Date fin prévue': jour(aujourdHui, 11) } },

    { cible: '4. Carton à préparer', modele: 'Hypershell X Carbon', machine: true, patch: {
      'Étape': '3. Préparation', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A1234567890',
      'Date début': jour(aujourdHui, 3), 'Date fin prévue': jour(aujourdHui, 10) } },

    { cible: '5. Livraison', modele: 'Hypershell X Ultra', machine: true, patch: {
      'Étape': '4. Expédié', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A2234567890',
      'Date début': jour(aujourdHui, 1), 'Date fin prévue': jour(aujourdHui, 8) } },

    { cible: '6. En location', modele: 'Hypershell X Go', machine: true, patch: {
      'Étape': '5. En location', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A3234567890',
      'Date début': jour(aujourdHui, -2), 'Date fin prévue': jour(aujourdHui, 5) } },

    // fin = demain -> la branche « 7. Fin demain » de versV15
    { cible: '7. Fin demain', modele: 'Hypershell X Pro', machine: true, patch: {
      'Étape': '6. Rappel J-24h envoyé', 'Signature statut': 'Signé', 'N° suivi aller': 'DEMO6A4234567890',
      'Date début': jour(aujourdHui, -6), 'Date fin prévue': jour(aujourdHui, 1) } },

    { cible: '9. Retour en transit', modele: 'Hypershell X Carbon', machine: true, patch: {
      'Étape': '7. Retour déposé', 'Signature statut': 'Signé',
      'N° suivi aller': 'DEMO6A5234567890', 'N° suivi retour': 'DEMO6R5234567890',
      'Date début': jour(aujourdHui, -9), 'Date fin prévue': jour(aujourdHui, -2),
      'Date dépôt retour': jour(aujourdHui, -2) } },

    // cloture en cours, caution NON remboursee -> « 11. Caution à rembourser »
    { cible: '11. Caution à rembourser', modele: 'Hypershell X Ultra', machine: true, patch: {
      'Étape': '9. Clôturée', 'Signature statut': 'Signé', 'Caution remboursée': '',
      'N° suivi aller': 'DEMO6A6234567890', 'N° suivi retour': 'DEMO6R6234567890',
      'Date début': jour(aujourdHui, -14), 'Date fin prévue': jour(aujourdHui, -7),
      'Date dépôt retour': jour(aujourdHui, -7), 'Date retour effective': jour(aujourdHui, -5) } },

    { cible: 'Annulée', modele: 'Hypershell X Go', machine: false, patch: {
      'Étape': 'Annulée', 'Issue': 'Retour normal',
      'Date début': jour(aujourdHui, 10), 'Date fin prévue': jour(aujourdHui, 17) } },
  ];
}

/* Ajoute au snapshot une location de démo par colonne vide, et les communications
 * qui vont avec (sinon les blocs « Communications » et la chronologie sont vides et
 * il n'y a rien à relire non plus).
 *
 * Ne remplit QUE les colonnes réellement vides : si Lukas saisit un vrai dossier en
 * « 5. Livraison », la démo s'efface d'elle-même et laisse la place aux vraies données. */
function ajouterDemo(snapshot, aujourdHui) {
  const occupees = new Set(snapshot.LOCATIONS.map(l => R.versV15(l, snapshot.LOCATIONS, aujourdHui)));
  const noms = ['Camille Démo', 'Alex Démo', 'Dominique Démo', 'Sacha Démo', 'Charlie Démo',
    'Noa Démo', 'Louison Démo', 'Andrea Démo', 'Maxime Démo'];
  const villes = ['Relais Colis · Paris 11e', 'Relais Colis · Lyon 3e', 'Point Relais · Bordeaux Centre',
    'Relais Colis · Lille', 'Point Relais · Nantes', 'Relais Colis · Toulouse',
    'Point Relais · Rennes', 'Relais Colis · Nice', 'Point Relais · Strasbourg'];

  const ajoutees = [];
  let i = 0;
  for (const r of recettes(aujourdHui)) {
    if (occupees.has(r.cible)) continue; // une vraie location occupe deja la colonne
    i += 1;
    const patch = { ...r.patch, 'Point relais': villes[i - 1] };
    if (r.machine) {
      // une unite du modele demandé, libre de préférence : la démo ne doit pas faire
      // apparaître un faux conflit de calendrier sur une vraie machine.
      const m = snapshot.FLOTTE.find(x => x['Type'] === 'Exosquelette' && x['Modèle'] === r.modele
        && !R.machineOccupee(x.id, { 'Date début': patch['Date début'], 'Date fin prévue': patch['Date fin prévue'] }, snapshot.LOCATIONS))
        || snapshot.FLOTTE.find(x => x['Type'] === 'Exosquelette' && x['Modèle'] === r.modele);
      if (m) patch['Machine envoyée'] = [m.id];
    }
    const loc = fiche(i, r.cible, r.modele, patch, aujourdHui);
    snapshot.CLIENTS.push(client(i, noms[i - 1], villes[i - 1]));
    snapshot.LOCATIONS.push(loc);
    snapshot.COMMUNICATIONS.push({
      id: 'demo-comm-' + i,
      'Titre': 'Dossier de démonstration créé',
      'Canal': 'Action', 'Statut': 'Fait', 'Par': 'Script de démo',
      'Date': new Date(patch['Date début'] + 'T09:05:00Z').toISOString(),
      'Contenu': `Fabriqué pour la relecture du pipeline, colonne « ${r.cible} ». Aucune écriture Airtable.`,
      'Location': [loc.id],
    });
    ajoutees.push(`${r.cible} (${r.modele.replace('Hypershell X ', '')})`);
  }
  return ajoutees;
}

module.exports = { ajouterDemo, recettes };
