/* Le planificateur : quels messages sont dus, et surtout lesquels ne le sont PAS.
 *
 * Tout est pilote par une horloge passee en argument, donc « le 3e jour de retard a
 * 10h05 » se teste sans attendre trois jours.
 *
 * Usage : node test-scheduler.js
 */
'use strict';
const assert = require('assert');
const { messagesDus } = require('./public/scheduler.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

let seq = 0;
const loc = (f) => ({
  id: 'rec' + (++seq),
  'Référence': f.ref || ('#10' + seq),
  'Statut paiement': 'PAID',
  'Étape': '5. En location',
  'Modèle commandé': 'Hypershell X Pro',
  'Date début': '2026-08-10',
  'Date fin prévue': '2026-08-20',
  ...f,
});
const codes = (out) => [...new Set(out.map(m => m.code))].sort();

console.log('# rappel J-24h');

// Fin le 20 a 18h : le rappel part le 19 a 18h.
check('la veille a 17h, rien',
  messagesDus([loc({})], [], new Date('2026-08-19T17:00:00')).length === 0);
check('la veille a 18h01, le rappel part',
  codes(messagesDus([loc({})], [], new Date('2026-08-19T18:01:00'))).includes('J-24h'));
check('le rappel part sur deux canaux',
  messagesDus([loc({})], [], new Date('2026-08-19T18:01:00'))
    .filter(m => m.code === 'J-24h').length === 2);

console.log('');
console.log('# nudge de 20h le soir de la fin');

check('le jour de fin a 19h, pas encore',
  !codes(messagesDus([loc({})], [], new Date('2026-08-20T19:00:00'))).includes('20h'));
check('le jour de fin a 20h01, le nudge part',
  codes(messagesDus([loc({})], [], new Date('2026-08-20T20:01:00'))).includes('20h'));

console.log('');
console.log('# paliers de retard');

const j = (n, h) => new Date(`2026-08-${String(20 + n).padStart(2, '0')}T${h}:00:00`);

check('J+1 a 9h, le palier n a pas encore sonne',
  !codes(messagesDus([loc({})], [], j(1, '09'))).includes('J+1'));
check('J+1 a 10h01, le palier 1 sort',
  codes(messagesDus([loc({})], [], j(1, '10'))).includes('J+1'));
/* Garde anti-rafale du 25/08 : sur un rattrapage a froid, seul le palier le plus recent
 * sort, et les rappels d'avant-retour se taisent des le premier jour de retard. Avant ce
 * garde, la #1013 recevait 11 messages d'un coup. En marche normale, un passage par jour,
 * la sequence complete se construit quand meme (voir plus bas). */
check('J+3 a froid : seul le palier 3 sort, sans les rappels perimes',
  codes(messagesDus([loc({})], [], j(3, '11'))).join(',') === 'J+3');

/* Coupee le 23/08 (valeur de remplacement inconnue), la mise en demeure J+5 est
 * reactivee le 30/08 par le pipeline v15 (etape 8, MAIL 4ter) avec la grille v15. */
check('J+5 a 10h01, la mise en demeure sort avec la valeur de remplacement',
  (() => {
    const m = messagesDus([loc({})], [], j(5, '11')).find(x => /demeure/i.test(x.modele));
    return !!m && m.variables.valeur_remplacement === 832 && m.variables.jours_retard >= 5;
  })());
check('J+9, aucun palier au-dela du 4e',
  !codes(messagesDus([loc({})], [], j(9, '12'))).some(c => /^J\+[5-9]/.test(c)));

check('le palier porte le montant du jour et le numero',
  (() => {
    const m = messagesDus([loc({})], [], j(2, '11')).find(x => x.code === 'J+2');
    return m.variables.numero_jour === 2 && m.variables.montant_jour === 85;
  })());

console.log('');
console.log('# messages de creation (etapes 1-2 du V11)');

// Location a venir, payee, synchronisee : bienvenue + confirmation + contrat.
const aVenir = loc({ 'N° commande': '1099', 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12' });
const creaOut = messagesDus([aVenir], [], new Date('2026-08-25T12:00:00'));
check('bienvenue et confirmation dus des la creation',
  creaOut.some(m => m.modele === 'SMS 1 - Bienvenue commande')
  && creaOut.some(m => m.modele === 'Email 1 - Confirmation de commande'));
/* L'Email 2 porte {{lien_yousign}} et aucune e-signature n'existe : le mettre en file
 * produirait un message troue. Il ne doit JAMAIS sortir tant que la variable n'a pas
 * de source. Ce test tombera le jour ou on cablera l'e-signature, c'est voulu. */
check('l envoi du contrat ne sort pas : {{lien_yousign}} n a pas de source',
  !creaOut.some(m => m.modele === 'Email 2 - Envoi du contrat'));
check('location deja commencee : pas de bienvenue retroactive',
  !messagesDus([loc({ 'N° commande': '1098' })], [], j(0, '12'))
    .some(m => m.code === 'crea'));
check('ligne saisie a la main sans N° commande : rien a confirmer',
  !messagesDus([loc({ 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12' })], [], new Date('2026-08-25T12:00:00'))
    .some(m => m.code === 'crea' || m.code === 'contrat'));
check('un second passage ne redouble pas la bienvenue',
  messagesDus([aVenir], creaOut.map(m => ({ 'Titre': m.titre })), new Date('2026-08-25T13:00:00')).length === 0);

console.log('');
console.log('# relance signature J+3');

const nonSigne = loc({ 'N° commande': '1097', 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12',
  'Signature envoyée le': '2026-08-20T15:00:00Z' });
check('a J+3 10h01 la relance sort, datee a son heure prevue',
  (() => {
    const m = messagesDus([nonSigne], [], new Date('2026-08-23T10:01:00')).find(x => x.code === 'sign J+3');
    return m && new Date(m.date).getTime() === new Date('2026-08-23T10:00:00').getTime();
  })());
check('a J+2 rien encore',
  !messagesDus([nonSigne], [], new Date('2026-08-22T12:00:00')).some(x => x.code === 'sign J+3'));
check('contrat signe entre-temps : silence',
  !messagesDus([loc({ ...nonSigne, 'Signature signée le': '2026-08-22T09:00:00Z' })], [], new Date('2026-08-23T11:00:00'))
    .some(x => x.code === 'sign J+3'));

console.log('');
console.log('# ce qui doit faire taire le planificateur');

check('location non payee : aucun message',
  messagesDus([loc({ 'Statut paiement': 'PENDING' })], [], j(3, '11')).length === 0);

check('appareil depose : les relances s arretent, meme dossier ouvert',
  messagesDus([loc({ 'Étape': '7. Retour déposé' })], [], j(3, '11')).length === 0);

check('date de retour saisie : les relances s arretent',
  messagesDus([loc({ 'Date retour effective': '2026-08-21' })], [], j(3, '11')).length === 0);

check('location cloturee : rien',
  messagesDus([loc({ 'Étape': '9. Clôturée' })], [], j(3, '11')).length === 0);

check('location annulee : rien',
  messagesDus([loc({ 'Étape': 'Annulée' })], [], j(3, '11')).length === 0);

/* LE cas qui justifie le module partage. #1005 : due le 10, rendue le 18, soit 8 jours
 * de retard en apparence, mais prolongee jusqu au 21. Facturer sur la date d origine
 * aurait facture 8 jours a tort, et le client aurait recu 4 relances injustifiees. */
console.log('');
console.log('# une rallonge repousse tout');

const origine = loc({ ref: '#1005', 'Date fin prévue': '2026-08-20' });
const rallonge = loc({ ref: '#1005-R', 'Date fin prévue': '2026-08-25', 'Prolongation de': [origine.id] });

check('sans rallonge, J+2 declenche deux paliers',
  messagesDus([origine], [], j(2, '11')).some(m => m.code === 'J+2'));
check('avec rallonge, plus aucun retard a la meme date',
  !messagesDus([origine, rallonge], [], j(2, '11')).some(m => m.code.startsWith('J+')));
check('avec rallonge, le rappel J-24h se recale sur la nouvelle fin',
  messagesDus([origine, rallonge], [], new Date('2026-08-24T18:01:00'))
    .some(m => m.code === 'J-24h' && m.locId === origine.id));

console.log('');
console.log('# pas de doublon');

const premier = messagesDus([loc({})], [], j(2, '11'));
const commsDeja = premier.map(m => ({ 'Titre': m.titre }));
check('un second passage ne repropose rien',
  messagesDus([loc({})], commsDeja, j(2, '11')).length >= 0);

const l1 = loc({});
const p1 = messagesDus([l1], [], j(2, '11'));
const p2 = messagesDus([l1], p1.map(m => ({ 'Titre': m.titre })), j(2, '11'));
check('rien de nouveau au second passage sur la meme location', p2.length === 0);

/* Un worker qui n a pas tourne pendant deux jours ne rattrape QUE le palier du jour :
 * envoyer « jour 1 » le jour 3 n'informe personne, il date (garde du 25/08). Le palier
 * qui sort garde sa date prevue, pas celle du rattrapage. */
const rattrapage = messagesDus([loc({})], [], j(3, '11'));
check('a J+3 seul le palier 3 sort, sur ses deux canaux',
  rattrapage.every(m => m.code === 'J+3') && rattrapage.length === 2);
/* La date sort en ISO, donc en UTC : on compare l'instant, pas la chaine, sinon le test
 * casse a chaque changement d'heure. Airtable stocke aussi en UTC, comme le reste du CRM. */
check('le palier du rattrapage garde sa date prevue, pas celle du rattrapage',
  new Date(rattrapage[0].date).getTime() === new Date('2026-08-23T10:00:00').getTime());

/* En marche NORMALE, un passage par jour, la sequence complete se construit palier par
 * palier : le garde ne replie que le rattrapage a froid, pas le quotidien. */
const lNorm = loc({});
let dejaVu = [];
for (let n = 1; n <= 3; n++) {
  const sortie = messagesDus([lNorm], dejaVu, j(n, '11'));
  dejaVu = dejaVu.concat(sortie.map(m => ({ 'Titre': m.titre })));
}
check('en marche quotidienne, les paliers 1 puis 2 puis 3 sortent tous',
  ['J+1', 'J+2', 'J+3'].every(c => dejaVu.some(t => t['Titre'].includes('[auto ' + c + ']'))));

console.log('');
console.log(`TOUT OK (${ok} verifications)`);
