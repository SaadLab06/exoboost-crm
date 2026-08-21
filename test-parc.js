/* Teste la logique de l'onglet Parc sur les donnees reelles de la derniere sauvegarde.
 * Usage : node test-parc.js
 * Charge le vrai public/app.js (pas une copie) via un stub minimal de `document`.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

// app.js n'appelle `document` qu'au chargement, pour DOMContentLoaded.
global.document = { addEventListener() {} };
const app = require('./public/app.js');
const { DB } = app;

// derniere sauvegarde en date
const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
if (!file) throw new Error('aucune sauvegarde dans backups/ — lancer node backup-airtable.js');
const backup = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
console.log('Donnees :', file);

const flat = t => backup.data[t].map(r => ({ id: r.id, ...r.fields }));
Object.assign(DB, {
  FLOTTE: flat('FLOTTE'), CLIENTS: flat('CLIENTS'), LOCATIONS: flat('LOCATIONS'),
  COMMUNICATIONS: flat('COMMUNICATIONS'), CONTROLES: flat('CONTROLES ENTRETIENS'), MODELES: flat('MODELES MESSAGES'),
});

// --- colonnes calculees du tableau Parc, verifiees machine par machine ---
for (const m of DB.FLOTTE) {
  const locs = DB.LOCATIONS.filter(l => (l['Machine envoyée'] || []).indexOf(m.id) !== -1);
  assert.strictEqual(app.machineLocs(m).length, locs.length, `nb locations : ${m['Nom']}`);

  const debuts = locs.map(l => l['Date début']).filter(Boolean).sort();
  const last = app.machineLastLoc(m);
  assert.strictEqual(last ? last['Date début'] : null, debuts.length ? debuts[debuts.length - 1] : null,
    `derniere location : ${m['Nom']}`);

  // entretien = travail reel sur la machine (voir ENT_TRAVAIL dans app.js)
  const ents = DB.CONTROLES.filter(k => (k['Machine'] || []).indexOf(m.id) !== -1
    && ['Nettoyage', 'Réparation'].includes(k['Type']));
  const dates = ents.map(k => k['Date']).filter(Boolean).sort();
  const ent = app.machineLastEntretien(m);
  assert.strictEqual(ent ? ent['Date'] : null, dates.length ? dates[dates.length - 1] : null,
    `dernier entretien : ${m['Nom']}`);
}
console.log(`OK colonnes calculees (${DB.FLOTTE.length} machines)`);

// --- seuls Nettoyage et Reparation comptent comme entretien ---
const reel = DB.CONTROLES.slice();
DB.CONTROLES.length = 0;
DB.CONTROLES.push(
  { id: 'a', Machine: ['recX'], Type: 'Incident', Date: '2026-08-20' },
  { id: 'b', Machine: ['recX'], Type: 'Contrôle retour', Date: '2026-08-15' },
  { id: 'c', Machine: ['recX'], Type: 'Contrôle départ', Date: '2026-08-10' },
  { id: 'd', Machine: ['recX'], Type: 'Réparation', Date: '2026-08-05' },
  { id: 'e', Machine: ['recX'], Type: 'Nettoyage', Date: '2026-08-01' });
assert.strictEqual(app.machineLastEntretien({ id: 'recX' })['Date'], '2026-08-05',
  'incidents et controles exclus, la reparation du 05 doit gagner');
assert.strictEqual(app.machineLastEntretien({ id: 'recAucune' }), null, 'machine sans entretien -> null');
// une machine qui n'a eu que des controles n'a jamais ete entretenue
DB.CONTROLES.length = 0;
DB.CONTROLES.push({ id: 'f', Machine: ['recY'], Type: 'Contrôle départ', Date: '2026-08-19' });
assert.strictEqual(app.machineLastEntretien({ id: 'recY' }), null,
  'un controle seul ne vaut pas un entretien');
DB.CONTROLES.length = 0; reel.forEach(x => DB.CONTROLES.push(x));
console.log('OK seuls Nettoyage et Réparation comptent comme entretien');

// --- badges ---
assert.strictEqual(app.statutBadge('SAV / Réparation'), 'balert');
assert.strictEqual(app.statutBadge('Disponible'), 'b9');
assert.strictEqual(app.statutBadge('En location'), 'b5');
assert.strictEqual(app.statutBadge('Vendu'), '');
console.log('OK badges de statut');

// --- apercu de ce que l'onglet affichera ---
console.log('\nApercu onglet Parc (exosquelettes) :');
for (const m of DB.FLOTTE.filter(m => m['Type'] === 'Exosquelette')) {
  const l = app.machineLastLoc(m), e = app.machineLastEntretien(m);
  console.log(`  ${String(m['Nom'] || '').padEnd(16)} | serie ${String(m['N° série'] || '—').padEnd(26)}`
    + ` | ${String(m['Statut'] || '').padEnd(20)} | ${String(app.machineLocs(m).length).padStart(2)} loc`
    + ` | derniere ${l ? l['Date début'] : '—'} | entretien ${e ? e['Date'] : 'jamais'}`);
}

console.log('\nTOUS LES TESTS PASSENT');
