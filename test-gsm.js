/* Verifie le comptage GSM 03.38 puis passe les vrais modeles SMS de la base au crible.
 *
 * L'enjeu est financier : un seul caractere hors alphabet GSM fait basculer le message
 * en UCS-2, ou un segment ne contient plus que 70 caracteres au lieu de 160. Un SMS de
 * 150 caracteres passe alors de 1 segment a 3.
 *
 * Usage : node test-gsm.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.document = { addEventListener() {} };
const app = require('./public/app.js');
const { gsmInfo } = app;

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

console.log('# alphabet');

check('texte ASCII simple -> GSM, 1 segment',
  gsmInfo('Bonjour, votre location se termine demain a 18h.').encodage === 'GSM');

check('vide -> 0 segment', gsmInfo('').segments === 0 && gsmInfo('').longueur === 0);

/* Les accents que le jeu GSM contient vraiment. Se tromper ici coute de l'argent
 * a chaque envoi, donc chaque caractere est teste separement. */
for (const c of 'éèùìàäöñüÉÄÖÑÜÇß£¥§¿¡') {
  check(`« ${c} » est dans le jeu GSM`, gsmInfo(c).encodage === 'GSM');
}

/* Ceux qu'il ne contient pas, malgre l'intuition. Le piege classique : on suppose que
 * « tous les accents francais passent », alors que les circonflexes n'y sont pas. */
for (const c of 'îêôûâçÀÈÙëïÿœ') {
  check(`« ${c} » fait basculer en UCS-2`, gsmInfo(c).encodage === 'UCS-2');
}

console.log('');
console.log('# caracteres etendus, 2 unites');

check('« € » coute 2 unites mais reste du GSM',
  gsmInfo('€').encodage === 'GSM' && gsmInfo('€').longueur === 2);
check('les crochets coutent 2 unites chacun', gsmInfo('[]').longueur === 4);
check('160 « a » tiennent en 1 segment', gsmInfo('a'.repeat(160)).segments === 1);
check('161 « a » passent a 2 segments', gsmInfo('a'.repeat(161)).segments === 2);
check('80 « € » = 160 unites = 1 segment',
  gsmInfo('€'.repeat(80)).longueur === 160 && gsmInfo('€'.repeat(80)).segments === 1);

console.log('');
console.log('# bascule UCS-2');

check('70 caracteres avec un circonflexe -> 1 segment UCS-2',
  gsmInfo('â' + 'a'.repeat(69)).segments === 1);
check('71 caracteres avec un circonflexe -> 2 segments',
  gsmInfo('â' + 'a'.repeat(70)).segments === 2);

/* Le cas qui justifie tout ce fichier : un message parfaitement acceptable en GSM
 * qui triple de cout a cause d'un seul caractere. */
const propre = 'Votre location se termine demain a 18h. Pensez a deposer le colis en point relais avant la fermeture. Merci !';
const sale = propre.replace('deposer', 'déposêr');
check('un seul circonflexe fait passer de 1 a 2 segments',
  gsmInfo(propre).segments === 1 && gsmInfo(sale).segments === 2);
check('le caractere fautif est nomme', gsmInfo(sale).hors.includes('ê'));

console.log('');
console.log('# les vrais modeles SMS de la base');

const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const backup = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
console.log('  Donnees : ' + file);

const sms = (backup.data['MODELES MESSAGES'] || [])
  .map(r => r.fields)
  .filter(f => f['Canal'] === 'SMS');

let multi = 0;
let ucs2 = 0;
for (const m of sms) {
  const g = gsmInfo(m['Texte'] || '');
  if (g.segments > 1) multi++;
  if (g.encodage !== 'GSM') ucs2++;
  const drapeau = g.segments > 1 ? ' !!' : (g.encodage !== 'GSM' ? ' ! ' : '   ');
  console.log(`  ${drapeau}${String(g.longueur).padStart(4)} car · ${g.encodage.padEnd(6)} · ${g.segments} seg · ${m['Nom']}`);
  if (g.hors.length) console.log(`        hors GSM : ${g.hors.join(' ')}`);
}

console.log(`\n  ${sms.length} modeles SMS · ${ucs2} en UCS-2 · ${multi} sur plusieurs segments`);

/* Volontairement non bloquant : ce test decrit l'etat, il ne l'impose pas. Les textes
 * sont de Lukas, c'est a lui de trancher s'il veut les raccourcir. Le jour ou la regle
 * "1 segment" est validee, remplacer par un assert. */
check('les modeles SMS ont ete mesures', sms.length > 0);

/* ---- signature : deux champs coexistent, le select doit primer ---- */
console.log('');
console.log('# etat de signature');

const { signatureEtat, nonSigne } = app;

check('select vide + case non cochee -> Non envoyé',
  signatureEtat({}) === 'Non envoyé');
check('select vide + case cochee -> Signé (repli sur l ancien champ)',
  signatureEtat({ 'Contrat signé': true }) === 'Signé');
check('le select prime sur la case, meme quand ils se contredisent',
  signatureEtat({ 'Signature statut': 'Envoyé', 'Contrat signé': true }) === 'Envoyé');
check('Envoyé n est pas Signé : la pastille reste',
  nonSigne({ 'Signature statut': 'Envoyé', 'Étape': '5. En location' }) === true);
check('Signé enleve la pastille',
  nonSigne({ 'Signature statut': 'Signé', 'Étape': '5. En location' }) === false);

/* Une location cloturee non signee n est plus actionnable : la signaler serait du bruit
 * permanent sur des affaires terminees. */
check('location cloturee non signee -> pas de pastille',
  nonSigne({ 'Signature statut': 'Non envoyé', 'Étape': '9. Clôturée' }) === false);
check('location annulee non signee -> pas de pastille',
  nonSigne({ 'Signature statut': 'Non envoyé', 'Étape': 'Annulée' }) === false);

console.log('');
console.log(`TOUT OK (${ok} verifications au total)`);
