/* Verifie le placement d'une location dans les colonnes du pipeline v15.
 *
 * Pourquoi ce fichier existe : Gauthier (08/09) a place un dossier sur l'etape 1 et l'a
 * vu rester en colonne 2, et il n'y avait aucun moyen de savoir pourquoi. La colonne
 * n'est PAS le champ Étape : elle se deduit aussi de l'unite attribuee, de la signature,
 * du N° de suivi aller, des dates et de la caution. Le volet affiche desormais la raison,
 * et cette raison sort de la meme fonction que la colonne (`placeV15`) pour qu'elle ne
 * puisse pas mentir.
 *
 * Ce qui est verifie : chaque branche rend la bonne colonne, une raison non vide, une
 * colonne qui existe VRAIMENT dans ETAPES_V15 (une faute de frappe creerait une carte
 * qui n'apparait dans aucune colonne, sans erreur), et versV15 reste d'accord avec
 * placeV15 sur tous les cas.
 *
 * Usage : node test-placement.js
 */
'use strict';
const assert = require('assert');
const R = require('./public/rental.js');

const AUJ = '2026-09-08';
const DEMAIN = R.shiftYmd(AUJ, 1);
const HIER = R.shiftYmd(AUJ, -1);
const APRES = R.shiftYmd(AUJ, 10);

let ok = 0;
const COLONNES = R.ETAPES_V15.map(([nom]) => nom);
const colonnes = new Set(COLONNES);

/* `loc` est volontairement minimal : chaque cas ne pose QUE les champs dont la branche
 * a besoin. Un champ en trop cacherait laquelle des conditions fait le travail. */
function cas(titre, loc, attendue) {
  const p = R.placeV15(loc, [loc], AUJ);
  assert.strictEqual(p.colonne, attendue, `${titre} : colonne « ${p.colonne} », attendue « ${attendue} »`);
  assert.ok(p.raison && p.raison.trim().length > 3, `${titre} : raison vide ou trop courte (« ${p.raison} »)`);
  assert.ok(colonnes.has(p.colonne), `${titre} : « ${p.colonne} » n'est pas une colonne d'ETAPES_V15`);
  assert.strictEqual(R.versV15(loc, [loc], AUJ), p.colonne, `${titre} : versV15 et placeV15 divergent`);
  console.log(`  OK ${titre.padEnd(46)} -> ${p.colonne}  (${p.raison})`);
  ok++;
}

const AVEC_UNITE = { 'Machine envoyée': ['recMachine1'] };
const SIGNE = { 'Signature statut': 'Signé' };

console.log('# avant expedition');
cas('etape 1, aucune unite', { 'Étape': '1. Commande' }, '1. Payée');
cas('etape 1, unite posee, contrat non signe',
  { 'Étape': '1. Commande', ...AVEC_UNITE }, '2. Contrat');
cas('etape 2, signe, sans N° de suivi',
  { 'Étape': '2. Contrat', ...AVEC_UNITE, ...SIGNE }, '3. Étiquette à créer');
cas('etape 2, signe, avec N° de suivi',
  { 'Étape': '2. Contrat', ...AVEC_UNITE, ...SIGNE, 'N° suivi aller': 'XY123' }, '4. Carton à préparer');
cas('etape 3, sans N° de suivi', { 'Étape': '3. Préparation' }, '3. Étiquette à créer');
cas('etape 3, avec N° de suivi',
  { 'Étape': '3. Préparation', 'N° suivi aller': 'XY123' }, '4. Carton à préparer');
cas('etape 4, expedie', { 'Étape': '4. Expédié' }, '5. Livraison');

console.log('\n# pendant la location');
cas('en location, fin lointaine',
  { 'Étape': '5. En location', 'Date fin prévue': APRES }, '6. En location');
cas('en location, fin demain',
  { 'Étape': '5. En location', 'Date fin prévue': DEMAIN }, '7. Fin demain');
cas('en location, fin aujourd\'hui',
  { 'Étape': '5. En location', 'Date fin prévue': AUJ }, '7. Fin demain');
cas('en location, fin passee, appareil dehors',
  { 'Étape': '5. En location', 'Date fin prévue': HIER }, '8. En retard');
cas('rappel J-24h envoye, fin lointaine',
  { 'Étape': '6. Rappel J-24h envoyé', 'Date fin prévue': APRES }, '6. En location');

console.log('\n# retour et cloture');
cas('retard retour explicite', { 'Étape': 'Retard retour (7.1)' }, '8. En retard');
cas('retour depose', { 'Étape': '7. Retour déposé' }, '9. Retour en transit');
cas('retour recu / controle', { 'Étape': '8. Retour reçu / contrôle' }, '10. Réception');
cas('cloturee, caution non rendue', { 'Étape': '9. Clôturée' }, '11. Caution à rembourser');
cas('cloturee, caution rendue',
  { 'Étape': '9. Clôturée', 'Caution remboursée': 'Oui' }, '13. Clôturée');
cas('cloturee, caution partielle',
  { 'Étape': '9. Clôturée', 'Caution remboursée': 'Partielle' }, '13. Clôturée');
cas('litige etat', { 'Étape': 'Litige état (9.1)' }, '12. Retenue à valider');
cas('annulee', { 'Étape': 'Annulée' }, 'Annulée');

console.log('\n# cas degrades');
cas('etape vide', {}, '1. Payée');
cas('etape inconnue', { 'Étape': 'Étape qui n\'existe pas' }, '1. Payée');

/* Une location deja rendue ne doit PAS retomber en retard sur une fin passee : le
 * decompte s'arrete au depot. Le piege est reel, la branche « 6. Pendant la location »
 * ne regarde la date qu'apres encoreDehors(). */
console.log('\n# le depot arrete le retard');
cas('fin passee mais retour effectif enregistre',
  { 'Étape': '5. En location', 'Date fin prévue': HIER, 'Date retour effective': HIER },
  '6. En location');

/* Chaque colonne d'ETAPES_V15 doit rester atteignable : une colonne que le calcul ne
 * produit jamais est une colonne morte, et le tableau ment sur le process. */
console.log('\n# couverture');
const atteintes = new Set([
  '1. Payée', '2. Contrat', '3. Étiquette à créer', '4. Carton à préparer', '5. Livraison',
  '6. En location', '7. Fin demain', '8. En retard', '9. Retour en transit', '10. Réception',
  '11. Caution à rembourser', '12. Retenue à valider', '13. Clôturée', 'Annulée',
]);
const jamais = [...colonnes].filter((c) => !atteintes.has(c) && c !== '0. Relance abandon');
assert.deepStrictEqual(jamais, [], 'colonnes que placeV15 ne produit jamais : ' + jamais.join(', '));
console.log('  OK les 14 colonnes calculees sont couvertes (0. Relance abandon vient des ABANDONS, pas d\'une location)');
ok++;

/* L'aller-retour, et c'est LE controle qui compte pour l'outil de test de Gauthier :
 * ce que patchPourColonne ecrit doit vraiment faire tomber le dossier dans la colonne
 * demandee. Une seule condition oubliee dans le patch et le bouton ment, exactement le
 * defaut qu'il a signale sur le selecteur d'etape. */
console.log('\n# aller-retour patchPourColonne -> placeV15');
for (const colonne of COLONNES) {
  if (colonne === '0. Relance abandon') continue; // vit dans ABANDONS, pas dans une location
  /* Dossier de depart deliberement « sale » : une unite posee, un contrat signe, un
   * suivi, une date de fin passee et une caution rendue. Chaque patch doit donc defaire
   * ce qui le gene, pas seulement poser l'etape. */
  const loc = {
    'Référence': '9999 - Test',
    'Étape': '9. Clôturée',
    'Machine envoyée': ['recMachine1'],
    'Signature statut': 'Signé',
    'Contrat signé': true,
    'N° suivi aller': 'CHRONO-REEL-1',
    'Date début': R.shiftYmd(AUJ, -20),
    'Date fin prévue': R.shiftYmd(AUJ, -10),
    'Date retour effective': R.shiftYmd(AUJ, -9),
    'Caution remboursée': 'Oui',
  };
  const patch = R.patchPourColonne(colonne, loc, AUJ);
  assert.ok(!patch.manque, `${colonne} : refuse alors que le dossier a une unite (« ${patch.manque} »)`);
  Object.assign(loc, patch);
  const obtenue = R.placeV15(loc, [loc], AUJ).colonne;
  assert.strictEqual(obtenue, colonne, `aller-retour ${colonne} : le patch place le dossier en « ${obtenue} »`);
  console.log(`  OK ${colonne}`);
  ok++;
}

/* « 2. Contrat » est la seule colonne qui exige une unite : sans elle la branche rend
 * « 1. Payée ». Inventer une machine serait pire que refuser, donc on refuse. */
const sansUnite = R.patchPourColonne('2. Contrat', { 'Étape': '1. Commande' }, AUJ);
assert.ok(sansUnite.manque, '2. Contrat sans unite doit refuser au lieu d\'ecrire');
console.log(`  OK 2. Contrat sans unite : refus explicite (« ${sansUnite.manque} »)`);
ok++;

// Un vrai N° de suivi Chronopost ne doit jamais etre remplace par le faux de test.
const garde = R.patchPourColonne('4. Carton à préparer', { 'N° suivi aller': 'CHRONO-REEL-1' }, AUJ);
assert.strictEqual(garde['N° suivi aller'], 'CHRONO-REEL-1', 'le N° de suivi reel doit etre garde');
console.log('  OK 4. Carton a preparer : garde le N° de suivi reel deja saisi');
ok++;

console.log(`\n${ok} verifications OK.`);
