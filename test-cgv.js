/* Les montants du CRM contre les CGV de septembre 2026.
 *
 * Pourquoi ce test existe : le 30/08 Lukas a baisse les tarifs, le CRM a suivi, la
 * boutique non. Personne ne s'en est apercu pendant deux jours parce qu'aucun test ne
 * comparait le code a un document. Ici, chaque nombre est recopie a la main depuis les
 * CGV : si quelqu'un change une constante sans changer les CGV, ce test tombe.
 *
 * Les valeurs de reference viennent de « CGV_Exoboost_V5.docx », recues le 02/09/2026,
 * articles 2.2 (penalites), 2.3 (depots), 2.4 (Option Serenite) et 2.5 (valeurs de
 * remplacement). Voir docs/sources/cgv-v5.md.
 * NE PAS les reprendre depuis rental.js : le test ne verifierait plus rien.
 *
 * Les CGV V5 ne changent AUCUN montant par rapport a celles du 01/09 : ce test est passe
 * tel quel a la reception. Les cinq ecarts sont textuels, listes dans cgv-v5.md.
 *
 * Le contrat V6 n'est PAS une source valable, Lukas l'a declare perime le 30/08. Le
 * contrat V13 du 02/09 (docs/sources/contrat-x-series-v13.md) porte les memes montants.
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

/* CGV art. 2.2, derniere phrase : « Le depot effectif du colis aupres du transporteur,
 * constate par le suivi du transporteur, met fin au decompte des jours supplementaires. »
 *
 * Bug corrige le 02/09 : joursRetard() lisait « Date retour effective », posee a
 * l'ARRIVEE chez Lumecav, donc les jours de transport etaient factures a un client qui
 * avait depose a l'heure. Le premier cas ci-dessous rend 3 avec l'ancien code, 0 avec le
 * bon : c'est le test qui aurait attrape la surfacturation. */
console.log('# CGV art. 2.2 le decompte s\'arrete au depot, pas a l\'arrivee');
const base = { 'Modèle commandé': 'Hypershell X Pro', 'Date début': '2026-08-01', 'Date fin prévue': '2026-08-08' };
check('depot le jour de la fin, arrivee 3 jours plus tard -> 0 jour de retard',
  R.joursRetard({ ...base, 'Date dépôt retour': '2026-08-08', 'Date retour effective': '2026-08-11' }, []) === 0);
check('depot 2 jours apres la fin -> 2 jours, l\'arrivee ne change rien',
  R.joursRetard({ ...base, 'Date dépôt retour': '2026-08-10', 'Date retour effective': '2026-08-13' }, []) === 2);
check('depot jamais saisi -> repli sur l\'arrivee, les vieux dossiers restent chiffrables',
  R.joursRetard({ ...base, 'Date retour effective': '2026-08-11' }, []) === 3);
check('rien rendu -> null, et surtout pas 0',
  R.joursRetard({ ...base }, []) === null);

/* CGV art. 2.5 : la grille prime sur la fiche machine partout ou le montant part vers un
 * client. Les fiches FLOTTE portent les prix de VENTE Shopify (799/999/1399/1899), pas
 * des valeurs opposables ; elles gagnaient jusqu'au 02/09 et la mise en demeure reclamait
 * jusqu'a 399 EUR de trop. Verifie sur la source : fillTemplate() vit dans app.js, qui est
 * du code navigateur non importable ici, et test-selectors.js lit deja app.js de la meme
 * facon. Ce qui compte est l'ORDRE des deux termes. */
console.log('# CGV art. 2.5 la grille prime sur la fiche machine');
const src = require('fs').readFileSync(require('path').join(__dirname, 'public', 'app.js'), 'utf8');
// fenetre fixe apres la cle : pas d'ancre de fin de ligne, le fichier est en CRLF
const iVR = src.indexOf('valeur_remplacement:');
const ligne = iVR < 0 ? '' : src.slice(iVR, iVR + 190);
const posGrille = ligne.indexOf('VALEURS_REMPLACEMENT');
const posFiche = ligne.indexOf("machine['Valeur remplacement']");
check('valeur_remplacement lit bien les deux sources', posGrille >= 0 && posFiche >= 0);
check('la grille CGV est lue AVANT la fiche machine', posGrille >= 0 && posFiche > posGrille);

console.log(ko ? `\n${ko} verification(s) en echec` : '\nTout est conforme aux CGV de septembre 2026.');
process.exit(ko ? 1 : 0);
