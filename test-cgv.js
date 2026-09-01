/* Les montants du CRM contre les CGV de septembre 2026.
 *
 * Pourquoi ce test existe : le 30/08 Lukas a baisse les tarifs, le CRM a suivi, la
 * boutique non. Personne ne s'en est apercu pendant deux jours parce qu'aucun test ne
 * comparait le code a un document. Ici, chaque nombre est recopie a la main depuis les
 * CGV : si quelqu'un change une constante sans changer les CGV, ce test tombe.
 *
 * Les valeurs de reference viennent de « CGV -EXB.docx », septembre 2026, articles
 * 2.2 (penalites), 2.3 (depots), 2.4 (Option Serenite) et 2.5 (valeurs de remplacement).
 * NE PAS les reprendre depuis rental.js : le test ne verifierait plus rien.
 *
 * Le contrat V6 n'est PAS une source valable, Lukas l'a declare perime le 30/08.
 *
 * Usage : node test-cgv.js
 */
'use strict';
const R = require('./public/rental.js');

let ko = 0;
const check = (nom, ok) => { console.log(`${ok ? '  ok  ' : '  KO  '}${nom}`); if (!ok) ko++; };

const MODELES = ['Go', 'Pro', 'Carbon', 'Ultra'].map(n => 'Hypershell X ' + n);

// CGV art. 2.2 : penalites de retard, par jour supplementaire entame, TTC.
console.log('# CGV art. 2.2 penalites de retard');
const RETARD = { Go: 65, Pro: 85, Carbon: 120, Ultra: 170 };
for (const [court, attendu] of Object.entries(RETARD)) {
  const t = R.TARIFS['Hypershell X ' + court];
  check(`${court} : ${attendu} EUR/jour`, t && t.jour === attendu);
}

// CGV art. 2.3 : depot de garantie, sans puis avec Option Serenite.
console.log('# CGV art. 2.3 depots de garantie');
const DEPOTS = { Go: [500, 250], Pro: [600, 300], Carbon: [900, 450], Ultra: [1200, 600] };
for (const [court, [pleine, reduite]] of Object.entries(DEPOTS)) {
  const c = R.CAUTIONS['Hypershell X ' + court];
  check(`${court} : ${pleine} EUR sans option`, c && c.pleine === pleine);
  check(`${court} : ${reduite} EUR avec option`, c && c.reduite === reduite);
}

// CGV art. 2.4 : tarif de l'Option Serenite, par location.
console.log('# CGV art. 2.4 Option Serenite');
const SERENITE = { Go: 39, Pro: 39, Carbon: 49, Ultra: 49 };
for (const [court, attendu] of Object.entries(SERENITE)) {
  const c = R.CAUTIONS['Hypershell X ' + court];
  check(`${court} : ${attendu} EUR`, c && c.serenite === attendu);
}

// CGV art. 2.5 : valeur de remplacement en cas de perte, vol ou non-restitution.
console.log('# CGV art. 2.5 valeurs de remplacement');
const REMPLACEMENT = { Go: 720, Pro: 832, Carbon: 1279, Ultra: 1500 };
for (const [court, attendu] of Object.entries(REMPLACEMENT)) {
  check(`${court} : ${attendu} EUR`, R.VALEURS_REMPLACEMENT['Hypershell X ' + court] === attendu);
}

// cautionAttendue() choisit la bonne colonne selon Option Serenite. C'est cette fonction
// que le volet utilise pour signaler un ecart, elle ne doit jamais se tromper de colonne.
console.log('# cautionAttendue()');
check('Pro sans option -> 600', R.cautionAttendue({ 'Modèle commandé': 'Hypershell X Pro' }) === 600);
check('Pro avec option -> 300',
  R.cautionAttendue({ 'Modèle commandé': 'Hypershell X Pro', 'Option Sérénité': true }) === 300);
check('Ultra avec option -> 600',
  R.cautionAttendue({ 'Modèle commandé': 'Hypershell X Ultra', 'Option Sérénité': true }) === 600);
check('modele hors grille -> null', R.cautionAttendue({ 'Modèle commandé': 'Modele Inconnu' }) === null);
check('modele absent -> null', R.cautionAttendue({}) === null);

// Les quatre modeles sont couverts par les quatre grilles. Un Ultra manquant est le
// piege connu : le contrat V6 l'omettait dans trois articles sur quatre.
console.log('# couverture des 4 modeles');
for (const m of MODELES) {
  check(`${m} present partout`,
    !!R.TARIFS[m] && !!R.CAUTIONS[m] && !!R.VALEURS_REMPLACEMENT[m]);
}

/* L'echelle incitative des prix : prevenir doit toujours couter moins cher que subir.
 * Si une extension d'un jour devenait plus chere qu'un jour de retard, le client aurait
 * interet a ne rien dire, et la relance J-24h perdrait tout son sens. */
console.log('# echelle incitative, extension +1j moins chere que le retard');
for (const m of MODELES) {
  const t = R.TARIFS[m];
  check(`${m} : ext ${t.ext[1]} < retard ${t.jour}`, t.ext[1] < t.jour);
}

console.log(ko ? `\n${ko} verification(s) en echec` : '\nTout est conforme aux CGV de septembre 2026.');
process.exit(ko ? 1 : 0);
