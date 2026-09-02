/* Rental.segmentsLiens() decoupe le contenu d'une ligne de carte en texte et en liens.
 *
 * Pourquoi ce test : le contenu vient d'Airtable, donc de personnes exterieures. La zone
 * « Étiquette aller + retour » doit afficher des liens cliquables (Gauthier, 02/09), mais
 * tout ce qui n'est pas une URL doit rester du texte inerte. Le dernier controle verifie
 * exactement ca : si un jour quelqu'un remplace ce decoupage par un innerHTML « plus
 * simple », une note contenant du HTML s'executerait dans le CRM.
 *
 * Usage : node test-liens.js
 */
'use strict';
const R = require('./public/rental.js');

let ko = 0;
const check = (nom, ok) => { console.log(`${ok ? '  ok  ' : '  KO  '}${nom}`); if (!ok) ko++; };
// prend des segments deja decoupes, pas une chaine : segmentsLiens n'est appele qu'une fois
const liensDe = segments => segments.filter(x => x.type === 'lien');

console.log('# decoupage texte / lien');
const r1 = R.segmentsLiens('Étiquette aller : https://ex.fr/a.pdf\nSuivi aller : 6A123');
check('3 morceaux : texte, lien, texte', r1.length === 3);
check('le morceau du milieu est un lien', r1[1].type === 'lien');
check('URL complete', r1[1].valeur === 'https://ex.fr/a.pdf');
check('le texte autour est preserve',
  r1[0].valeur === 'Étiquette aller : ' && r1[2].valeur === '\nSuivi aller : 6A123');

console.log('# cas sans lien');
const r2 = R.segmentsLiens('Suivi aller : 6A123');
check('un seul morceau, du texte', r2.length === 1 && r2[0].type === 'texte');
check('chaine vide -> aucun morceau', R.segmentsLiens('').length === 0);
check('null -> aucun morceau, pas de plantage', R.segmentsLiens(null).length === 0);
check('undefined -> aucun morceau', R.segmentsLiens(undefined).length === 0);

console.log('# deux liens, le cas reel de la zone etiquettes');
const r3 = R.segmentsLiens(
  'Étiquette aller : https://ex.fr/1.pdf\nÉtiquette retour : https://ex.fr/2.pdf');
check('2 liens reconnus', liensDe(r3).length === 2);
check('le 2e lien est complet', liensDe(r3)[1].valeur === 'https://ex.fr/2.pdf');
// Une URL en fin de chaine ne doit pas produire un morceau de texte vide derriere elle.
check('pas de morceau vide en fin', r3[r3.length - 1].type === 'lien');

console.log('# le HTML d\'Airtable reste du texte');
const r4 = R.segmentsLiens('<img src=x onerror=alert(1)>');
check('balise non reconnue comme lien', r4.length === 1 && r4[0].type === 'texte');
check('texte rendu intact', r4[0].valeur === '<img src=x onerror=alert(1)>');
// javascript: n'est pas http(s), donc jamais promu en lien cliquable.
const r5 = R.segmentsLiens('cliquez javascript:alert(1) ici');
check('javascript: n\'est pas un lien', liensDe(r5).length === 0);

console.log(ko ? `\n${ko} verification(s) en echec` : '\nsegmentsLiens : conforme.');
process.exit(ko ? 1 : 0);
