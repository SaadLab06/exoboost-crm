/* Verifie que chaque {{variable}} d'un modele a une SOURCE dans le code.
 *
 * Pourquoi ce fichier existe. `remplir()` (public/rental.js) laisse une variable
 * inconnue VISIBLE telle quelle, volontairement : mieux vaut « {{prenom}} » dans un
 * message interne qu'un trou silencieux. Mais dans un mail qui part chez un client,
 * « Montant retenu sur votre caution : {{montant_retenu}} € » est indefendable, et rien
 * dans le code ne l'empeche aujourd'hui : aucune erreur, aucun log, l'envoi reussit.
 *
 * Le commentaire de server.js le dit deja (« chaque variable d'un modele mis en file DOIT
 * avoir sa source ici »). Ce test transforme cette phrase en verification.
 *
 * Deux niveaux, parce que les deux chemins n'ont pas le meme filet :
 *   - modeles MIS EN FILE AUTOMATIQUEMENT par le planificateur : zero variable sans
 *     source toleree. Personne ne relit ces messages avant qu'ils n'entrent dans la file.
 *   - modeles MANUELS (mails 7, 8, 9, envoyes depuis le volet) : l'operateur voit le
 *     texte avant d'envoyer. Les manques sont listes et compares a un ensemble connu,
 *     pour qu'un NOUVEAU manque fasse echouer sans figer ceux qui sont deja documentes.
 *
 * Usage : node test-variables-modeles.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

// Fins de ligne normalisees : server.js est en CRLF, les autres en LF. Sans ca les
// reperes ci-dessous ne matchent que sur la moitie des fichiers.
const lire = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8').replace(/\r\n/g, '\n');

/* Les cles de premier niveau d'un litteral `const vars = { ... }`, en comptant les
 * accolades. Lire la source plutot que tenir une liste a la main est le seul moyen
 * qu'une variable ajoutee au code soit vue ici sans que personne n'y pense.
 *
 * `depart` designe la PREMIERE CLE de l'objet, pas le `const vars = {` : viser la
 * declaration ferait tomber sur l'accolade de la fonction englobante dans app.js, et les
 * cles se retrouveraient a une profondeur de 1, donc ignorees. */
function clesDuBloc(source, depart) {
  const i = source.indexOf(depart);
  if (i < 0) throw new Error(`bloc introuvable : ${depart}`);
  const ouvre = source.lastIndexOf('{', i);
  let profondeur = 0, fin = ouvre;
  for (let j = ouvre; j < source.length; j++) {
    if (source[j] === '{') profondeur++;
    else if (source[j] === '}') { profondeur--; if (!profondeur) { fin = j; break; } }
  }
  const corps = source.slice(ouvre + 1, fin);
  const cles = new Set();
  let p = 0;
  for (let k = 0; k < corps.length; k++) {
    const ch = corps[k];
    if (ch === '{' || ch === '(' || ch === '[') { p++; continue; }
    if (ch === '}' || ch === ')' || ch === ']') { p--; continue; }
    if (p !== 0) continue;
    const avant = corps.slice(0, k).replace(/[ \t]+$/, '');
    const debutDeLigne = k === 0 || avant.endsWith('\n') || avant.endsWith(',');
    if (!debutDeLigne) continue;
    const m = /^([a-z_][a-z0-9_]*)\s*:/i.exec(corps.slice(k));
    if (m) { cles.add(m[1]); k += m[0].length - 1; }
  }
  return cles;
}

const serveur = lire('server.js');
const composeur = lire('public', 'app.js');
const planificateur = lire('public', 'scheduler.js');

const SOURCES_FILE = clesDuBloc(serveur, "prenom: client ? String(client[");
const SOURCES_COMPOSEUR = clesDuBloc(composeur, 'prenom: firstName(client)');
// Le planificateur ajoute les siennes par `...d.variables` sur la branche retard.
const SOURCES_PLANIF = new Set(['jours_retard', 'montant_jour', 'valeur_remplacement']);

console.log('# les sources de variables sont bien lues');
check(`server.js expose ${SOURCES_FILE.size} variables`, SOURCES_FILE.size >= 8);
check(`app.js (composeur) expose ${SOURCES_COMPOSEUR.size} variables`, SOURCES_COMPOSEUR.size >= 12);
check('prenom est source des deux cotes', SOURCES_FILE.has('prenom') && SOURCES_COMPOSEUR.has('prenom'));

/* Les modeles que le planificateur met en file tout seul, releves dans son code. Tout
 * nom de modele cite dans scheduler.js est, par construction, un envoi automatique. */
const AUTO = new Set([...planificateur.matchAll(/'((?:Email|SMS|WhatsApp) [^']+)'/g)].map(m => m[1]));
console.log(`\n# ${AUTO.size} modeles mis en file automatiquement`);
check('le planificateur cite bien des modeles', AUTO.size >= 8);

const source = JSON.parse(lire('docs', 'sources', 'modeles-v15.json'));
const { nomModele } = require('./modeles-v15.js');
const modeles = source.messages.filter(m => !m.supprimer);

const variablesDe = m => new Set(
  [...`${m.objet || ''} ${m.texte || ''}`.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(x => x[1]));

console.log('\n# chemin AUTOMATIQUE : aucune variable sans source toleree');
let auto = 0;
for (const m of modeles) {
  const nom = nomModele(m);
  if (!AUTO.has(nom)) continue;
  auto++;
  const manquantes = [...variablesDe(m)].filter(v => !SOURCES_FILE.has(v) && !SOURCES_PLANIF.has(v));
  check(`${nom} : toutes ses variables ont une source${manquantes.length ? ' -> ' + manquantes.join(', ') : ''}`,
    manquantes.length === 0);
}
check(`${auto} modeles automatiques verifies`, auto >= 8);

console.log('\n# chemin MANUEL : les manques sont connus, pas nouveaux');
/* Etat au 09/09. Ces variables n'existent nulle part dans le code : elles decrivent une
 * retenue sur caution, et la retenue est produite par l'etat des lieux retour, qui n'est
 * pas encore construit (table ETATS DES LIEUX, champs « Retenue proposée / validée »).
 * MAIL 8 en porte deux depuis le changement demande par Gauthier le 09/09.
 * A brancher en meme temps que le generateur d'etat des lieux, PAS avant : inventer un
 * montant serait pire que de laisser le trou visible. */
const MANQUES_CONNUS = {
  'Email 8 - Caution remboursée': ['montant_restant', 'montant_retenu'],
  'Email 9 - Retenu sur caution': ['montant_restant', 'montant_retenu'],
};
/* Troisieme chemin, ni automatique ni compose depuis une location : la relance
 * d'abandon. Email 0 et SMS 0 ne partent pas d'un dossier, ils partent d'une ligne
 * ABANDONS, et leurs variables sont les colonnes de cette table (voir la route
 * /api/abandon de server.js). Ils n'ont pas encore de chemin d'envoi du tout, mais leurs
 * trois variables existent bien en base : les mesurer contre le composeur de locations
 * les declarerait « sans source » a tort. */
const ABANDON = new Set(['Email 0 - Relance', 'SMS 0 - Relance']);
const SOURCES_ABANDON = new Set(['prenom', 'modele', 'lien_checkout']);

const trouves = {};
for (const m of modeles) {
  const nom = nomModele(m);
  if (AUTO.has(nom)) continue;
  const sources = ABANDON.has(nom) ? SOURCES_ABANDON : SOURCES_COMPOSEUR;
  const manquantes = [...variablesDe(m)].filter(v => !sources.has(v));
  if (manquantes.length) trouves[nom] = manquantes.sort();
}
for (const nom of ABANDON) {
  check(`${nom} : ses variables sont des colonnes ABANDONS`, !trouves[nom]);
}
for (const [nom, attendues] of Object.entries(MANQUES_CONNUS)) {
  check(`${nom} : manques identiques a ceux documentes`,
    JSON.stringify(trouves[nom] || []) === JSON.stringify([...attendues].sort()));
}
const nouveaux = Object.keys(trouves).filter(n => !(n in MANQUES_CONNUS));
check(`aucun NOUVEAU modele manuel avec variable sans source${nouveaux.length ? ' -> ' + nouveaux.join(' | ') : ''}`,
  nouveaux.length === 0);

console.log('\n# placeholders que le moteur ne peut meme pas VOIR');
/* Piege d'une autre nature, trouve en ecrivant ce test. `remplir()` reconnait
 * /\{\{\s*(\w+)\s*\}\}/, et `\w` s'arrete a [A-Za-z0-9_]. Un accent dans un nom de
 * variable rend donc le placeholder invisible au moteur : il n'est pas « non rempli »,
 * il n'est jamais examine, et aucune source ne le sauvera jamais.
 *
 * Un seul cas aujourd'hui, {{liste_dommages_barème}} dans Email 9. Il est liste ici
 * plutot que corrige en douce : renommer une variable d'un modele est un changement de
 * texte, et les textes appartiennent a Gauthier. La liste fige le connu, elle ne doit
 * pas grandir. */
const ACCENT_CONNU = { 'Email 9 - Retenu sur caution': ['liste_dommages_barème'] };
const MOTEUR = /\{\{\s*\w+\s*\}\}/;
const invisibles = {};
for (const m of modeles) {
  const tous = [...`${m.objet || ''} ${m.texte || ''}`.matchAll(/\{\{[^}]*\}\}/g)].map(x => x[0]);
  const muets = tous.filter(t => !MOTEUR.test(t)).map(t => t.slice(2, -2).trim());
  if (muets.length) invisibles[nomModele(m)] = muets.sort();
}
for (const [nom, attendus] of Object.entries(ACCENT_CONNU)) {
  check(`${nom} : placeholder illisible connu, inchange`,
    JSON.stringify(invisibles[nom] || []) === JSON.stringify(attendus));
}
const nouveauxMuets = Object.keys(invisibles).filter(n => !(n in ACCENT_CONNU));
check(`aucun NOUVEAU placeholder invisible du moteur${nouveauxMuets.length ? ' -> ' + nouveauxMuets.join(' | ') : ''}`,
  nouveauxMuets.length === 0);

console.log('\n# le changement du 09/09 sur MAIL 8');
const m8 = modeles.find(m => m.canal === 'Email' && m.numero === '8');
check('MAIL 8 annonce un dossier finalise, plus une facture', /finalisée/.test(m8.objet));
check('MAIL 8 porte les deux montants',
  m8.texte.includes('{{montant_retenu}}') && m8.texte.includes('{{montant_restant}}'));
check('MAIL 8 annonce la facture jointe', /facture finale est jointe/.test(m8.texte));
check('MAIL 8 garde la facture en piece jointe', /facture/i.test(m8.pieces || ''));
// La ligne vide apres la salutation : c'est le defaut que Gauthier a fait corriger le
// 08/09 sur quatre autres mails, il ne doit pas revenir par la porte du copier-coller.
check('MAIL 8 a une ligne vide apres la salutation', /\{\{prenom\}\},\n\n/.test(m8.texte));
check('MAIL 8 garde les apostrophes droites de la base', !m8.texte.includes(String.fromCharCode(8217)));
const m9 = modeles.find(m => m.canal === 'Email' && m.numero === '9');
check("MAIL 9 annonce l'etat des lieux en piece jointe", /état des lieux/i.test(m9.pieces || ''));

console.log(`\n${ok} verifications OK.`);
