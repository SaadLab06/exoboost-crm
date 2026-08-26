/* Teste le statut parc calcule (decision de Lukas du 22/08) sur les donnees reelles,
 * puis sur des cas construits pour les regles que les donnees actuelles ne couvrent pas.
 * Usage : node test-statut-parc.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.document = { addEventListener() {} };
const app = require('./public/app.js');
const { DB } = app;

const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const backup = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
console.log('Donnees :', file);

const flat = t => backup.data[t].map(r => ({ id: r.id, ...r.fields }));
Object.assign(DB, {
  FLOTTE: flat('FLOTTE'), CLIENTS: flat('CLIENTS'), LOCATIONS: flat('LOCATIONS'),
  COMMUNICATIONS: flat('COMMUNICATIONS'), CONTROLES: flat('CONTROLES ENTRETIENS'), MODELES: flat('MODELES MESSAGES'),
});

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };
const machine = nom => DB.FLOTTE.find(m => m['Nom'] === nom);

/* --- ce que le calcul dit des donnees reelles --- */
console.log('\n# statut stocke vs calcule (aujourd hui)');
let ecarts = 0;
for (const m of DB.FLOTTE.filter(x => x['Type'] === 'Exosquelette')) {
  const calc = app.statutCalcule(m);
  const flag = calc === m['Statut'] ? '   ' : ' !=';
  if (calc !== m['Statut']) ecarts++;
  console.log(`  ${flag} ${(m['Nom'] || '').padEnd(10)} stocke=${(m['Statut'] || '').padEnd(17)} calcule=${calc}`);
}
console.log(`  ${ecarts} ecart(s)`);

/* Le bug connu du 19/08 : des machines marquees En location sans aucune location
 * rattachee (Go 1, Go 2 et Pro 2 a l'origine). Les attributions faites depuis dans le
 * CRM resorbent la liste au fil de l'eau (Pro 2 a recu sa location le 25/08, l'action
 * « Machine attribuée » du journal en fait foi) : on DETECTE donc les cas restants au
 * lieu de figer la liste, et le calcul doit corriger chacun en Disponible. */
console.log('\n# le bug que le calcul corrige');
for (const nom of ['Go 1', 'Go 2', 'Pro 2']) {
  const m = machine(nom);
  if (!m) continue;
  if (!(m['Statut'] === 'En location' && app.machineLocs(m).length === 0)) {
    console.log(`  (${nom} : plus concernee, une location lui est desormais rattachee)`);
    continue;
  }
  check(`${nom} : calcule -> Disponible`, app.statutCalcule(m) === 'Disponible');
}

/* --- regles non couvertes par les donnees reelles, sur cas construits --- */
console.log('\n# regles de priorite');
const fake = { id: 'recFAKE', 'Nom': 'Test 1', 'Type': 'Exosquelette', 'Modèle': 'Hypershell X Go' };
DB.FLOTTE.push(fake);
const addLoc = f => { const l = { id: 'recL' + DB.LOCATIONS.length, 'Machine envoyée': ['recFAKE'], ...f }; DB.LOCATIONS.push(l); return l; };
const reset = () => {
  DB.LOCATIONS = DB.LOCATIONS.filter(l => !(l['Machine envoyée'] || []).includes('recFAKE'));
  DB.CONTROLES = DB.CONTROLES.filter(k => !(k['Machine'] || []).includes('recFAKE'));
};

reset();
check('aucune location -> Disponible', app.statutCalcule(fake) === 'Disponible');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '5. En location', 'Date début': '2026-08-20', 'Date fin prévue': '2026-08-25' });
check('location payee en cours -> En location', app.statutCalcule(fake) === 'En location');

reset();
addLoc({ 'Statut paiement': 'PENDING', 'Étape': '5. En location', 'Date début': '2026-08-20', 'Date fin prévue': '2026-08-25' });
check('location NON payee en cours -> Disponible (le paiement fait la validite)',
  app.statutCalcule(fake) === 'Disponible');

reset();
addLoc({ 'Statut paiement': 'PARTIALLY_REFUNDED', 'Étape': '5. En location', 'Date début': '2026-08-20', 'Date fin prévue': '2026-08-25' });
check('remboursement partiel : l argent a ete accepte -> En location',
  app.statutCalcule(fake) === 'En location');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '1. Commande', 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12' });
check('location payee a venir -> Réservé', app.statutCalcule(fake) === 'Réservé');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '7. Retour déposé', 'Date début': '2026-08-10', 'Date fin prévue': '2026-08-20' });
check('retour depose -> Retour en cours', app.statutCalcule(fake) === 'Retour en cours');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '9. Clôturée', 'Date début': '2026-08-10', 'Date fin prévue': '2026-08-25' });
check('location cloturee -> Disponible meme si les dates courent encore',
  app.statutCalcule(fake) === 'Disponible');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '5. En location', 'Date début': '2026-08-20', 'Date fin prévue': '2026-08-25' });
DB.CONTROLES.push({ id: 'recI1', 'Machine': ['recFAKE'], 'Type': 'Incident', 'Statut incident': 'Ouvert' });
check('incident ouvert gagne sur la location en cours -> SAV / Réparation',
  app.statutCalcule(fake) === 'SAV / Réparation');

DB.CONTROLES = DB.CONTROLES.filter(k => k.id !== 'recI1');
DB.CONTROLES.push({ id: 'recI2', 'Machine': ['recFAKE'], 'Type': 'Incident', 'Statut incident': 'Résolu' });
check('incident resolu ne sort pas la machine du parc -> En location',
  app.statutCalcule(fake) === 'En location');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '9. Clôturée', 'Issue': 'Rachat par le client', 'Date début': '2026-08-01', 'Date fin prévue': '2026-08-05' });
DB.CONTROLES.push({ id: 'recI3', 'Machine': ['recFAKE'], 'Type': 'Incident', 'Statut incident': 'Ouvert' });
check('rachat gagne sur tout, incident ouvert compris -> Vendu',
  app.statutCalcule(fake) === 'Vendu');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '1. Commande' });
addLoc({ 'Statut paiement': 'PAID', 'Étape': '5. En location' });
check('deux locations ouvertes : la plus occupante gagne -> En location',
  app.statutCalcule(fake) === 'En location');

/* Les deux cas que les donnees reelles ont fait tomber. Une premiere version comparait
 * les dates du jour a la fenetre de location et se trompait sur les deux : c'est l'etape
 * qui dit ou se trouve physiquement l'appareil, jamais le calendrier. */
console.log('\n# l etape prime sur les dates');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '3. Préparation',
         'Date début': '2026-08-21', 'Date fin prévue': '2026-08-23' });
check('dans ses dates mais encore en preparation -> Réservé, pas En location (cas Ultra 1)',
  app.statutCalcule(fake) === 'Réservé');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '5. En location',
         'Date début': '2026-08-13', 'Date fin prévue': '2026-08-20' });
check('date de fin depassee mais pas revenue -> toujours En location (cas Carbon 2)',
  app.statutCalcule(fake) === 'En location');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': 'Retard retour (7.1)' });
check('retard retour -> En location, l appareil n est pas revenu',
  app.statutCalcule(fake) === 'En location');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': 'Annulée' });
check('location annulee -> Disponible', app.statutCalcule(fake) === 'Disponible');

/* --- statutRaison : depuis que le statut n'est plus saisissable, l'operateur doit
 * savoir POURQUOI. Si la raison ne suit pas le meme ordre de priorite que le calcul,
 * l'ecran affiche un statut et une explication qui se contredisent. --- */
console.log('');
console.log('# statutRaison suit le meme ordre que statutCalcule');

const addCtrl = f => {
  const k = { id: 'recK' + DB.CONTROLES.length, 'Machine': ['recFAKE'], ...f };
  DB.CONTROLES.push(k); return k;
};

reset();
check('aucune location, aucun incident -> raison explicite',
  app.statutRaison(fake) === 'Aucune location en cours, aucun incident ouvert');

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '5. En location', 'Référence': '#1099' });
check('en location -> la raison cite la reference et l etape',
  app.statutRaison(fake).includes('#1099'));

reset();
addCtrl({ 'Type': 'Incident', 'Statut incident': 'Ouvert', 'Date': '2026-08-19', 'Description': 'Batterie HS' });
check('incident ouvert -> la raison cite l incident',
  app.statutCalcule(fake) === 'SAV / Réparation' && app.statutRaison(fake).includes('Batterie HS'));

reset();
addCtrl({ 'Type': 'Incident', 'Statut incident': 'Résolu', 'Description': 'Reparee' });
check('incident resolu -> ni SAV ni raison d incident',
  app.statutCalcule(fake) === 'Disponible' && !app.statutRaison(fake).includes('Reparee'));

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '5. En location', 'Référence': '#1100' });
addCtrl({ 'Type': 'Incident', 'Statut incident': 'Ouvert', 'Description': 'Casse en location' });
check('incident + location -> le calcul dit SAV et la raison parle de l incident, pas de la location',
  app.statutCalcule(fake) === 'SAV / Réparation'
  && app.statutRaison(fake).includes('Casse en location')
  && !app.statutRaison(fake).includes('#1100'));

reset();
addLoc({ 'Statut paiement': 'PAID', 'Étape': '5. En location', 'Référence': '#1101', 'Issue': 'Rachat par le client' });
addCtrl({ 'Type': 'Incident', 'Statut incident': 'Ouvert', 'Description': 'Casse' });
check('rachat + incident -> Vendu, et la raison cite le rachat',
  app.statutCalcule(fake) === 'Vendu'
  && app.statutRaison(fake).includes('Rachet') && app.statutRaison(fake).includes('#1101'));

reset();

console.log(`\nTOUT OK (${ok} verifications)`);
