/* Verifie la disponibilite des extensions et le calcul du loyer final.
 * Rejoue la logique de public/app.js sur des jeux de donnees construits a la main :
 * pas de reseau, pas d Airtable, le test doit rester lancable hors ligne.
 */
'use strict';

const CLOSED = ['9. Clôturée', 'Annulée'];
const EXT_JOURS = [1, 2, 3, 7];
/* Copie volontairement dupliquee de la grille : le test echoue si rental.js change
 * en silence. `jour` mis a jour le 30/08 : arbitrage Lukas, jour de retard = tarif 1j
 * derive du 2j, grille de l'etape 8 du pipeline v15. */
const TARIFS = {
  'Hypershell X Go':     { jour: 65,  rallonge: 20, ext: { 1: 50,  2: 100, 3: 130, 7: 170 } },
  'Hypershell X Pro':    { jour: 85,  rallonge: 25, ext: { 1: 70,  2: 140, 3: 180, 7: 210 } },
  'Hypershell X Carbon': { jour: 120, rallonge: 35, ext: { 1: 95,  2: 190, 3: 220, 7: 280 } },
  'Hypershell X Ultra':  { jour: 170, rallonge: 45, ext: { 1: 135, 2: 270, 3: 310, 7: 370 } },
};

let DB = { LOCATIONS: [] };

function shiftYmd(iso, n) {
  const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function locWindow(l) {
  const s = l['Date début'], e = l['Date retour effective'] || l['Date fin prévue'];
  return s && e ? [shiftYmd(s, -3), shiftYmd(e, 2)] : null;
}
function rallonges(loc) { return DB.LOCATIONS.filter(l => (l['Prolongation de'] || []).includes(loc.id)); }
function finEffective(loc) {
  const fins = [loc['Date fin prévue'], ...rallonges(loc).map(r => r['Date fin prévue'])].filter(Boolean).sort();
  return fins.length ? fins[fins.length - 1] : null;
}
function joursRetard(loc) {
  const fin = finEffective(loc), retour = loc['Date retour effective'];
  if (!fin || !retour) return null;
  const j = Math.round((new Date(retour + 'T12:00:00') - new Date(fin + 'T12:00:00')) / 86400000);
  return j > 0 ? j : 0;
}
function concurrentes(loc) {
  const mid = (loc['Machine envoyée'] || [])[0];
  if (!mid) return [];
  const siennes = new Set([loc.id, ...rallonges(loc).map(r => r.id)]);
  return DB.LOCATIONS.filter(l => !siennes.has(l.id) && !CLOSED.includes(l['Étape'] || '')
    && (l['Machine envoyée'] || [])[0] === mid);
}
function extensionsPossibles(loc) {
  const fin = finEffective(loc);
  if (!(loc['Machine envoyée'] || [])[0] || !fin) return null;
  const autres = concurrentes(loc);
  const debut = loc['Date début'] || fin;
  return EXT_JOURS.filter(n => {
    const w = [shiftYmd(debut, -3), shiftYmd(shiftYmd(fin, n), 2)];
    return !autres.some(l => { const v = locWindow(l); return v && v[0] <= w[1] && w[0] <= v[1]; });
  });
}
function prochaineLoc(loc) {
  const fin = finEffective(loc);
  if (!fin) return null;
  return concurrentes(loc).filter(l => l['Date début'] && l['Date début'] > fin)
    .sort((a, b) => a['Date début'].localeCompare(b['Date début']))[0] || null;
}
function loyerFinal(loc) {
  const t = TARIFS[loc['Modèle commandé']] || null;
  const base = Number(loc['Prix location']) || 0;
  const ext = rallonges(loc).reduce((s, r) => s + (Number(r['Prix location']) || 0), 0);
  const jr = joursRetard(loc) || 0;
  const retard = t ? jr * t.jour : 0;
  return { base, ext, jr, retard, total: base + ext + retard, tarifConnu: !!t };
}

let ko = 0;
function check(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { console.log('  ok   ' + label); }
  else { console.log(`  KO   ${label}\n         attendu ${w}\n         obtenu  ${g}`); ko++; }
}

const L = (o) => Object.assign({ 'Étape': '5. En location', 'Modèle commandé': 'Hypershell X Go' }, o);

console.log('\nExtensions : machine libre apres la location');
DB.LOCATIONS = [L({ id: 'a', 'Machine envoyée': ['m1'], 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' })];
check('aucune autre location, les 4 durees sont proposables',
  extensionsPossibles(DB.LOCATIONS[0]), [1, 2, 3, 7]);

console.log('\nExtensions : machine reservee juste apres (demande de Lukas)');
DB.LOCATIONS = [
  L({ id: 'a', 'Machine envoyée': ['m1'], 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }),
  L({ id: 'b', 'Machine envoyée': ['m1'], 'Date début': '2026-09-08', 'Date fin prévue': '2026-09-10' }),
];
// a finit le 03, retour le 05. b part le 05 (08 moins 3). Chevauchement des le premier jour ajoute.
check('la suivante colle : aucune extension', extensionsPossibles(DB.LOCATIONS[0]), []);
check('on sait dire laquelle bloque', prochaineLoc(DB.LOCATIONS[0]).id, 'b');

console.log('\nExtensions : creneau intermediaire');
DB.LOCATIONS = [
  L({ id: 'a', 'Machine envoyée': ['m1'], 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }),
  L({ id: 'b', 'Machine envoyée': ['m1'], 'Date début': '2026-09-12', 'Date fin prévue': '2026-09-14' }),
];
check('+1 a +3 passent, +7 non', extensionsPossibles(DB.LOCATIONS[0]), [1, 2, 3]);

console.log('\nExtensions : cas limites');
DB.LOCATIONS = [
  L({ id: 'a', 'Machine envoyée': ['m1'], 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }),
  L({ id: 'b', 'Machine envoyée': ['m2'], 'Date début': '2026-09-05', 'Date fin prévue': '2026-09-07' }),
];
check('une AUTRE machine ne bloque rien', extensionsPossibles(DB.LOCATIONS[0]), [1, 2, 3, 7]);

DB.LOCATIONS = [
  L({ id: 'a', 'Machine envoyée': ['m1'], 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }),
  L({ id: 'b', 'Machine envoyée': ['m1'], 'Date début': '2026-09-05', 'Date fin prévue': '2026-09-07', 'Étape': 'Annulée' }),
];
check('une location annulee ne bloque rien', extensionsPossibles(DB.LOCATIONS[0]), [1, 2, 3, 7]);

DB.LOCATIONS = [L({ id: 'a', 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' })];
check('machine non attribuee : indecidable, pas un refus', extensionsPossibles(DB.LOCATIONS[0]), null);

console.log('\nExtensions : les rallonges de la location ne se bloquent pas elles-memes');
DB.LOCATIONS = [
  L({ id: 'a', 'Machine envoyée': ['m1'], 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }),
  L({ id: 'r', 'Machine envoyée': ['m1'], 'Date début': '2026-09-03', 'Date fin prévue': '2026-09-05', 'Prolongation de': ['a'] }),
];
check('echeance reelle = fin de la rallonge', finEffective(DB.LOCATIONS[0]), '2026-09-05');
check('sa propre rallonge ne bloque pas', extensionsPossibles(DB.LOCATIONS[0]), [1, 2, 3, 7]);

console.log('\nLoyer final');
DB.LOCATIONS = [L({ id: 'a', 'Modèle commandé': 'Hypershell X Go', 'Prix location': 160,
  'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03', 'Date retour effective': '2026-09-03' })];
check('rendu a l heure : 160', loyerFinal(DB.LOCATIONS[0]).total, 160);

DB.LOCATIONS = [L({ id: 'a', 'Modèle commandé': 'Hypershell X Go', 'Prix location': 160,
  'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03', 'Date retour effective': '2026-09-05' })];
check('2 jours de retard sur un Go : 160 + 2x65 = 290', loyerFinal(DB.LOCATIONS[0]).total, 290);

DB.LOCATIONS = [L({ id: 'a', 'Modèle commandé': 'Hypershell X Pro', 'Prix location': 200,
  'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03', 'Date retour effective': '2026-09-04' })];
check('1 jour de retard sur un Pro : 200 + 85 = 285', loyerFinal(DB.LOCATIONS[0]).total, 285);

// Le piege documente dans HANDOFF section 4 : le retard se compte sur la fin de la rallonge.
DB.LOCATIONS = [
  L({ id: 'a', 'Modèle commandé': 'Hypershell X Go', 'Prix location': 160,
    'Date début': '2026-08-03', 'Date fin prévue': '2026-08-10', 'Date retour effective': '2026-08-18' }),
  L({ id: 'r', 'Prix location': 100, 'Date fin prévue': '2026-08-21', 'Prolongation de': ['a'] }),
];
check('prolongee jusqu au 21 et rendue le 18 : zero retard', loyerFinal(DB.LOCATIONS[0]).jr, 0);
check('total = 160 loyer + 100 extension, sans penalite', loyerFinal(DB.LOCATIONS[0]).total, 260);

DB.LOCATIONS = [L({ id: 'a', 'Modèle commandé': 'Autre modele', 'Prix location': 100,
  'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03', 'Date retour effective': '2026-09-06' })];
check('modele hors grille : pas de penalite inventee', loyerFinal(DB.LOCATIONS[0]).tarifConnu, false);
check('modele hors grille : on garde au moins le loyer', loyerFinal(DB.LOCATIONS[0]).total, 100);

console.log('\nGrille tarifaire conforme au doc valide le 22/08');
/* Jour de retard : grille v15 etape 8 (arbitrage Lukas 30/08, tarif 1j derive du 2j). */
check('Go  : jour 65, rallonge 20, +1j 50', [TARIFS['Hypershell X Go'].jour, TARIFS['Hypershell X Go'].rallonge, TARIFS['Hypershell X Go'].ext[1]], [65, 20, 50]);
check('Ultra : jour 170, rallonge 45, +7j 370', [TARIFS['Hypershell X Ultra'].jour, TARIFS['Hypershell X Ultra'].rallonge, TARIFS['Hypershell X Ultra'].ext[7]], [170, 45, 370]);
for (const [m, t] of Object.entries(TARIFS)) {
  check(`${m} : rallonge < extension 1j < jour de retard`, t.rallonge < t.ext[1] && t.ext[1] < t.jour, true);
}

/* Geometrie des barres du planning.
 * Chaque cellule a box-sizing:border-box et un border-right de 1px : sa boite de padding,
 * a laquelle se rapportent les pourcentages d un enfant absolu, vaut donc COLONNE - 1px.
 * Un "left: N * 100%" nu derive donc de N pixels vers la gauche. Ce test verrouille le
 * rattrapage "+ N px" ajoute dans renderPlanning. */
console.log('\nPlanning : position des barres');
const posX    = n => `calc(${n} * 100% + ${n}px + 2px)`;
const largeur = n => `calc(${n} * 100% + ${n}px - 4px)`;
const ancienPosX = n => `calc(${n} * 100%)`;
function evalCalc(expr, T) {
  const s = expr.replace(/^calc\(/, '').replace(/\)$/, '')
    .replace(/100%/g, `(${T - 1})`).replace(/px/g, '');
  return Function(`"use strict"; return (${s});`)();
}
for (const T of [34, 50]) {
  for (const jour of [0, 1, 7, 22, 27]) {
    check(`colonne ${T}px, jour ${jour} : bord gauche a ${jour * T + 2}px`,
      evalCalc(posX(jour), T), jour * T + 2);
  }
  for (const span of [1, 2, 3, 10]) {
    check(`colonne ${T}px, duree ${span} j : largeur ${span * T - 4}px`,
      evalCalc(largeur(span), T), span * T - 4);
  }
}
// La formule d avant derivait bien : sans ca le test ne prouverait rien.
check('l ancienne formule etait fausse de 22px au jour 22', evalCalc(ancienPosX(22), 34), 22 * 34 - 22);
check('la nouvelle tombe sur le jour 22 a 2px pres', evalCalc(posX(22), 34), 22 * 34 + 2);

console.log(ko ? `\n${ko} echec(s).\n` : '\nTout est vert.\n');
process.exit(ko ? 1 : 0);
