/* Teste le calcul rallonge / echeance / retard du volet location, sur les donnees reelles.
 * Usage : node test-location.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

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

const ref = r => DB.LOCATIONS.find(l => (l['Référence'] || '').startsWith(r));
let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

/* --- le cas qui compte : une location rallongee ne doit pas paraitre en retard --- */
const solal = ref('1005');
check('1005 est bien rallongee par 1012', app.rallonges(solal).length === 1);
check('echeance de 1005 = fin de la rallonge (2026-08-21), pas la fin initiale (2026-08-10)',
  app.finEffective(solal) === '2026-08-21');
check('1005 rendue le 18/08 avant l echeance rallongee -> 0 jour de retard',
  app.joursRetard(solal) === 0);
// la version naive aurait facture 8 jours
const naif = Math.round((new Date('2026-08-18T12:00:00') - new Date('2026-08-10T12:00:00')) / 86400000);
check(`sans la rallonge le calcul naif donnait ${naif} jours (piege evite)`, naif === 8);

/* --- une location rallongee (etat REEL, il bouge : retour saisi le 27/08) --- */
const tazibt = ref('1007');
check('echeance de 1007 = fin de sa rallonge (2026-08-23)', app.finEffective(tazibt) === '2026-08-23');
if (tazibt['Date retour effective']) {
  check('1007 rendue avant l echeance rallongee -> 0 jour de retard', app.joursRetard(tazibt) === 0);
} else {
  check('1007 pas encore rendue -> retard null (et non 0)', app.joursRetard(tazibt) === null);
}

/* --- cas synthetiques --- */
const base = { id: 'recA', 'Date fin prévue': '2026-08-10' };
DB.LOCATIONS.push(base);
check('sans rallonge ni retour -> null', app.joursRetard(base) === null);

base['Date retour effective'] = '2026-08-13';
check('rendue 3 jours apres la fin -> 3 jours de retard', app.joursRetard(base) === 3);

base['Date retour effective'] = '2026-08-08';
check('rendue en avance -> 0 et jamais un nombre negatif', app.joursRetard(base) === 0);

base['Date retour effective'] = '2026-08-10';
check('rendue le jour meme -> 0', app.joursRetard(base) === 0);

DB.LOCATIONS.push({ id: 'recB', 'Prolongation de': ['recA'], 'Date fin prévue': '2026-08-20' });
base['Date retour effective'] = '2026-08-25';
check('avec rallonge au 20/08, rendue le 25 -> 5 jours de retard', app.joursRetard(base) === 5);

// plusieurs rallonges : la plus lointaine gagne
DB.LOCATIONS.push({ id: 'recC', 'Prolongation de': ['recA'], 'Date fin prévue': '2026-08-27' });
check('deux rallonges -> on retient la plus lointaine (27/08)', app.finEffective(base) === '2026-08-27');
check('rendue le 25 alors que la rallonge court au 27 -> 0', app.joursRetard(base) === 0);

const orphelin = { id: 'recD' };
check('sans date de fin -> echeance null et retard null',
  app.finEffective(orphelin) === null && app.joursRetard(orphelin) === null);

console.log(`\n${ok} verifications passees`);
