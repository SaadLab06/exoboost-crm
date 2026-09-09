/* Verifie les deux montants annonces au client dans MAIL 8 et MAIL 9.
 *
 * C'est un chemin d'ARGENT dans un mail client : « Montant retenu sur votre caution :
 * X € / Montant restitué : Y € ». Se tromper ici, c'est soit annoncer a un client qu'on
 * ne lui retient rien alors qu'on retient 170 €, soit lui annoncer une retenue que
 * personne n'a validee. Les deux se decouvrent APRES l'envoi.
 *
 * La regle n'est pas inventee, elle etait deja ecrite dans la base avant ce code :
 *   « Montant retenue proposé » : « Calcule depuis le bareme. Jamais envoye au client
 *     tel quel » (add-airtable-fields.js)
 *   « Retenue validée le »      : « debloque l envoi de la facture »
 * et la chronologie de l'etape 12 place la validation de Lukasz AVANT le MAIL 9.
 *
 * Usage : node test-caution-vars.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { varsCaution, remplir } = require('./public/rental.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

const loc = (f) => ({ 'Caution': 450, ...f });

console.log('# retour sans dommage : rien retenu, tout rendu');
let v = varsCaution(loc({}));
check('rien retenu', v.montant_retenu === 0);
check('la caution entiere est restituee', v.montant_restant === 450);
check('aucun blocage', v.aValider === false);

console.log('\n# retenue validee');
v = varsCaution(loc({ 'Montant retenue proposé': 170, 'Montant retenue validé': 170 }));
check('le montant valide est annonce', v.montant_retenu === 170);
check('le solde est la caution moins la retenue', v.montant_restant === 280);

console.log('\n# retenue PROPOSEE mais pas validee : refus');
/* Le coeur du fichier. Deux mauvaises reponses possibles, toutes deux plausibles a
 * ecrire, toutes deux fausses envers un client :
 *   rendre 0        -> « nous ne retenons rien », alors qu'une retenue est en cours
 *   rendre la proposition -> contredit la regle du champ, montant non approuve
 * La seule sortie honnete est de ne rien annoncer et de le faire voir. */
v = varsCaution(loc({ 'Montant retenue proposé': 170 }));
check('le refus est signale', v.aValider === true);
check('aucun montant retenu n\'est annonce', v.montant_retenu === null);
check('aucun solde n\'est annonce', v.montant_restant === null);

console.log('\n# une validation a zero est une DECISION, pas une absence');
// Lukasz peut regarder les dommages et decider de ne rien retenir. Ce zero-la doit
// gagner sur la proposition, sinon la decision humaine serait ignoree.
v = varsCaution(loc({ 'Montant retenue proposé': 170, 'Montant retenue validé': 0 }));
check('la validation a 0 leve le blocage', v.aValider === false);
check('rien retenu', v.montant_retenu === 0);
check('caution entiere restituee', v.montant_restant === 450);

console.log('\n# une proposition a zero ne bloque pas');
v = varsCaution(loc({ 'Montant retenue proposé': 0 }));
check('proposition a 0 : pas de blocage', v.aValider === false && v.montant_retenu === 0);

console.log('\n# « Montant remboursé » est ignore, et c\'est le piege du fichier');
/* Ce champ a l'air d'etre la meilleure source possible : c'est le virement reellement
 * effectue. Il ne l'est pas. Il porte le virement ENTIER, caution comprise mais pas
 * seulement. Cas reel de la base, dossier « 1009 - Arnaud », caution de 300 et champ a
 * 360, avec en Notes « Go envoye au lieu du Pro commande : 60 EUR rembourses en plus de
 * la caution ». Le mail aurait annonce 360 € restitues juste sous une ligne parlant de
 * la caution.
 *
 * Ce cas existe VRAIMENT en production, il n'est pas theorique. */
v = varsCaution(loc({ 'Caution': 300, 'Montant remboursé': 360 }));
check('un remboursement gonfle par un geste commercial n\'est pas annonce', v.montant_restant === 300);
v = varsCaution(loc({ 'Montant retenue validé': 170, 'Montant remboursé': 999 }));
check('le solde reste caution moins retenue', v.montant_restant === 280);
check('la retenue reste celle validee', v.montant_retenu === 170);

console.log('\n# bords');
v = varsCaution(loc({ 'Caution': null }));
check('caution inconnue : aucun solde invente', v.montant_restant === null);
v = varsCaution(loc({ 'Montant retenue validé': 500 }));
check('retenue superieure a la caution : solde a 0, jamais negatif', v.montant_restant === 0);
v = varsCaution(loc({ 'Caution': 450.5, 'Montant retenue validé': 170.25 }));
check('arrondi au centime', v.montant_restant === 280.25);
v = varsCaution(loc({ 'Montant retenue validé': '170' }));
check('une valeur texte est traitee comme un nombre', v.montant_restant === 280);
v = varsCaution(loc({ 'Montant retenue proposé': '', 'Montant retenue validé': '' }));
check('des champs vides ne bloquent pas', v.aValider === false && v.montant_retenu === 0);

console.log('\n# rendu reel dans le texte de MAIL 8');
const source = JSON.parse(fs.readFileSync(path.join(__dirname, 'docs', 'sources', 'modeles-v15.json'), 'utf8'));
const m8 = source.messages.find(m => m.canal === 'Email' && m.numero === '8');
const rendu = (l) => {
  const c = varsCaution(l);
  return remplir(m8.texte, c.aValider
    ? { montant_retenu: '(retenue à valider)', montant_restant: '(retenue à valider)' }
    : { montant_retenu: c.montant_retenu, montant_restant: c.montant_restant ?? '' });
};
const propre = rendu(loc({}));
check('MAIL 8 propre : plus aucune accolade', !/\{\{/.test(propre.replace(/\{\{prenom\}\}/, '')));
check('MAIL 8 propre annonce 0 retenu', /Montant retenu sur votre caution : 0 €/.test(propre));
check('MAIL 8 propre annonce 450 restitues', /Montant restitué : 450 €/.test(propre));
// Le « € € » deja corrige une fois sur loyer_total_ttc : les modeles portent l'unite,
// varsCaution rend le nombre nu.
check('pas de double euro', !/€ €/.test(propre));

const avecRetenue = rendu(loc({ 'Montant retenue validé': 170 }));
check('MAIL 8 avec retenue annonce 170 et 280',
  /caution : 170 €/.test(avecRetenue) && /restitué : 280 €/.test(avecRetenue));

const bloque = rendu(loc({ 'Montant retenue proposé': 170 }));
check('MAIL 8 non valide affiche un repere lisible, pas {{...}}',
  bloque.includes('(retenue à valider)') && !bloque.includes('{{montant_retenu}}'));

console.log('\n# les deux chemins d\'envoi lisent la MEME regle');
// Une regle recopiee des deux cotes finirait par diverger, et deux chiffres differents
// pour un meme dossier arriveraient chez le meme client.
const composeur = fs.readFileSync(path.join(__dirname, 'public', 'app.js'), 'utf8');
const serveur = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
check('le composeur appelle varsCaution', /Rental\.varsCaution\(loc\)/.test(composeur));
check('la mise en file appelle varsCaution', /varsCaution\(loc\)/.test(serveur));
check('aucun des deux ne recalcule la soustraction lui-meme',
  !/Caution'\]\s*-\s*/.test(composeur) && !/Caution'\]\s*-\s*/.test(serveur));

console.log(`\n${ok} verifications OK.`);
