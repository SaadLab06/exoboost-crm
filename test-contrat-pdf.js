/* Verifie la conversion du contrat HTML -> blocs -> PDF (contrat.js).
 *
 * Le risque ici n'est pas l'esthetique, c'est la PERTE. Le contrat est la piece qui fait
 * foi dans un litige : un article qui disparait a la conversion, une clause coupee en
 * deux, une variable {{...}} restee visible, et le document envoye au client ne dit plus
 * ce que le gabarit dit. D'ou des tests qui comptent et qui relisent, plutot que des
 * tests qui regardent si « ca sort un PDF ».
 *
 * Usage : node test-contrat-pdf.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('./contrat.js');
const { pdf } = require('./pdf.js');
const { remplirHtml, varsSignature } = require('./public/rental.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

const GABARIT = fs.readFileSync(path.join(__dirname, 'public', 'contrat-x-series-v13.html'), 'utf8');

console.log('# extraction du texte : les balises en ligne disparaissent, le texte reste');
check('les balises en ligne sont retirees', C.texte('<p>Le <strong>Locataire</strong> paie</p>') === 'Le Locataire paie');
check('un <br> devient une espace, pas un saut', C.texte('a<br>b') === 'a b');
check('les entites nommees sont decodees', C.texte('<p>5&nbsp;000,00&euro;</p>') === '5 000,00€');
check('les entites numeriques aussi', C.decoder('&#233;t&#233;') === 'été');
check('une entite inconnue reste telle quelle plutot que de disparaitre',
  C.decoder('&pasunentite;') === '&pasunentite;');

console.log('\n# tableaux');
const tab = C.rangees('<table><tr><td>Société</td><td>36BLUE</td></tr><tr><td>Siège</td><td>Paris</td></tr></table>');
check('deux rangees, deux cellules', tab.length === 2 && tab[0].length === 2);
check('le contenu est le bon', tab[0][1] === '36BLUE' && tab[1][0] === 'Siège');
check('deux colonnes : la premiere est la plus etroite (intitule / valeur)',
  C.colonnes(2, 483)[0] < C.colonnes(2, 483)[1]);
check('les largeurs couvrent exactement la page, sans reste',
  C.colonnes(2, 483).reduce((a, b) => a + b, 0) === 483
  && C.colonnes(4, 483).reduce((a, b) => a + b, 0) === 483);

console.log('\n# conversion du vrai gabarit');
const blocs = C.blocs(GABARIT);
const parType = (t) => blocs.filter(b => b[0] === t);
check('un titre de document, un seul', parType('titre').length === 1);
check('les 21 articles du contrat sont tous des sections',
  parType('section').length === (GABARIT.match(/<h3\b/gi) || []).length);
check('les <h2> deviennent des bandeaux',
  parType('bandeau').length === (GABARIT.match(/<h2\b/gi) || []).length);
check('les 8 tableaux sont convertis', parType('tableau').length === (GABARIT.match(/<table\b/gi) || []).length);
check('aucun paragraphe perdu',
  parType('ligne').length >= (GABARIT.match(/<p>/gi) || []).length);
check('les puces sont marquees', parType('ligne').some(b => b[1].startsWith('· ')));
check('aucun bloc vide ne se glisse dans le document',
  blocs.every(b => b[0] === 'tableau' || (typeof b[1] === 'string' && b[1].trim().length > 0)));
check('aucune balise HTML ne survit dans le texte rendu',
  blocs.filter(b => b[0] !== 'tableau').every(b => !/<[a-z/]/i.test(b[1])));

console.log('\n# les rangees de tableau sont toutes de la meme longueur');
// pdf.js pose les cellules sur des colonnes declarees : une rangee plus courte
// decalerait la grille sans erreur, donc sans que personne ne le voie.
for (const t of parType('tableau')) {
  const largeurs = t[1].colonnes.length;
  assert.ok(t[2].every(r => r.length === largeurs), 'ECHEC : rangee de longueur differente');
}
check('chaque rangee a autant de cellules que de colonnes declarees', true);

console.log('\n# variables : un contrat ne part jamais avec un {{trou}}');
check('le gabarit non rempli en declare', C.variablesRestantes(GABARIT).length > 0);
check('les variables sont nommees sans accolades', C.variablesRestantes('{{ nom_test }}')[0] === 'nom_test');
check('un texte sans variable en rend zero', C.variablesRestantes('rien ici').length === 0);

const loc = {
  id: 'recTEST', 'Référence': 'LOC-2026-014', 'N° commande': '#1019',
  'Date début': '2026-09-01', 'Date fin prévue': '2026-09-08', 'Durée (jours)': 7,
  'Prix location': 210, 'Caution': 300, 'Modèle commandé': 'Hypershell X Pro',
  'Point relais': 'Relais Paris 8', 'Montant Option Sérénité': 0,
};
const client = {
  id: 'recCLI', 'Nom': 'Isabelle Yung Serac', 'Email': 'isabelle@exemple.test',
  'Téléphone': '0612345678', 'Adresse': '25 rue Tronchet, 75008 Paris', 'Date de naissance': '1990-04-12',
};
const machine = { id: 'recFLO', 'N° série': 'HS-X-0042', 'Modèle': 'Hypershell X Pro' };
const rempli = remplirHtml(GABARIT, varsSignature(loc, client, machine, '2026-09-09T10:00:00.000Z'));

const restantes = C.variablesRestantes(rempli);
check(`aucune variable ne survit au remplissage${restantes.length ? ' -> ' + restantes.join(', ') : ''}`,
  restantes.length === 0);
check('les donnees du client sont bien dans le contrat rempli',
  rempli.includes('Isabelle Yung Serac') && rempli.includes('HS-X-0042'));

console.log('\n# rendu PDF et relecture');
const blocsRemplis = C.blocs(rempli);
const doc = pdf(blocsRemplis, { titre: 'Contrat test', marque: C.MARQUE_CONTRAT });
check('le PDF se genere', Buffer.isBuffer(doc) && doc.length > 5000);

const tmp = path.join(require('os').tmpdir(), `exo-contrat-${process.pid}.pdf`);
fs.writeFileSync(tmp, doc);
try {
  const texte = require('child_process').execFileSync(
    'pdftotext', ['-enc', 'UTF-8', tmp, '-'], { encoding: 'utf8' });
  check('le titre du contrat se relit', /CONTRAT DE LOCATION/i.test(texte));
  check('le nom du locataire se relit', texte.includes('Isabelle Yung Serac'));
  check('le numero de serie se relit', texte.includes('HS-X-0042'));
  check('les mentions legales de la societe survivent', texte.includes('36BLUE') || texte.includes('36blue'));
  check('aucune accolade de variable dans le document final', !texte.includes('{{'));
  check('les accents passent l\'encodage WinAnsi', /é/.test(texte) && !/�/.test(texte));
  // La preuve qui compte : chaque article du gabarit doit se retrouver dans le PDF relu.
  const articles = [...GABARIT.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)].map(m => C.texte(m[1]));
  const perdus = articles.filter(a => {
    const debut = a.split(/\s+/).slice(0, 4).join(' ');
    return debut.length > 8 && !texte.replace(/\s+/g, ' ').includes(debut);
  });
  check(`les ${articles.length} articles se relisent tous dans le PDF${perdus.length ? ' -> perdus : ' + perdus.join(' | ') : ''}`,
    perdus.length === 0);
} catch (e) {
  if (e.code === 'ENOENT') console.log('  SAUTE : pdftotext indisponible.');
  else throw e;
}
fs.rmSync(tmp, { force: true });

console.log(`\n${ok} verifications OK.`);
