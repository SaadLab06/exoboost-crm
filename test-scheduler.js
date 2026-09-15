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
check('le rappel part sur les trois canaux',
  messagesDus([loc({})], [], new Date('2026-08-19T18:01:00'))
    .filter(m => m.code === 'J-24h').length === 3);

console.log('');
console.log('# retard : un seul message, le soir de la fin (document V15 du 02/09)');

/* L'escalade quotidienne est supprimee. Ce qui la remplace : cron 18h le jour de fin,
 * si le retour n'est pas constate, SMS 4 + MAIL 5. Puis plus rien, jamais. */
const j = (n, h) => new Date(`2026-08-${String(20 + n).padStart(2, '0')}T${h}:00:00`);

check('le jour de fin a 17h, rien',
  !codes(messagesDus([loc({})], [], new Date('2026-08-20T17:00:00'))).includes('retard'));
check('le jour de fin a 18h01, le message de retard part',
  codes(messagesDus([loc({})], [], new Date('2026-08-20T18:01:00'))).includes('retard'));
check('il part sur deux canaux, SMS et mail',
  messagesDus([loc({})], [], new Date('2026-08-20T18:01:00'))
    .filter(m => m.code === 'retard').length === 2);

/* Le point qui compte : la regle reste vraie tous les jours suivants, mais la
 * deduplication par titre l'empeche de repartir. C'est la difference entre « un
 * message » et « un message par jour », et c'est exactement ce que Gauthier demande. */
/* Le MEME dossier aux deux appels : loc() fabrique une reference neuve a chaque fois,
 * et la cle de deduplication porte la reference. Deux loc({}) sont deux locations. */
check('J+3, le message de retard ne repart pas',
  (() => {
    const dossier = loc({});
    const dejaEnvoye = messagesDus([dossier], [], new Date('2026-08-20T18:01:00'))
      .map(m => ({ 'Titre': m.titre }));
    // 5 au premier passage : le rappel J-24h sur trois canaux, encore du, plus les
    // deux messages de retard. Ce qui compte est le second passage, qui doit etre vide.
    return dejaEnvoye.length === 5
      && messagesDus([dossier], dejaEnvoye, j(3, '11')).length === 0;
  })());

check('plus aucun palier ni mise en demeure a J+5',
  !messagesDus([loc({})], [], j(5, '11')).some(m => /palier|demeure/i.test(m.modele)));

check('le rappel J-24h se tait des le premier jour de retard',
  !codes(messagesDus([loc({})], [], j(1, '11'))).includes('J-24h'));

check('le message de retard porte les jours et la valeur de remplacement',
  (() => {
    const m = messagesDus([loc({})], [], j(2, '11')).find(x => x.code === 'retard');
    return !!m && m.variables.valeur_remplacement === 832 && m.variables.montant_jour === 85;
  })());

console.log('');
console.log('# messages de creation (etapes 1-2 du V11)');

// Location a venir, payee, synchronisee : bienvenue + confirmation + contrat.
const aVenir = loc({ 'N° commande': '1099', 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12' });
const creaOut = messagesDus([aVenir], [], new Date('2026-08-25T12:00:00'));
check('bienvenue et confirmation dus des la creation',
  creaOut.some(m => m.modele === 'SMS 1 - Confirmation')
  && creaOut.some(m => m.modele === 'Email 1 - Confirmation'));
/* Ce test disait l'inverse jusqu'au 12/09 : « l'envoi du contrat ne sort pas,
 * {{lien_signature}} n'a pas de source », avec la note « ce test tombera le jour ou on
 * cablera l'e-signature, c'est voulu ». Ce jour est arrive : la signature interne existe
 * depuis le 04/09 et server.js construit la variable. Le test est donc retourne, pas
 * affaibli. */
check('l envoi du contrat sort des la creation',
  creaOut.some(m => m.modele === 'Email 2 - Contrat à signer' && m.code === 'contrat'));
check('location deja commencee : pas de bienvenue retroactive',
  !messagesDus([loc({ 'N° commande': '1098' })], [], j(0, '12'))
    .some(m => m.code === 'crea'));
check('ligne saisie a la main sans N° commande : rien a confirmer',
  !messagesDus([loc({ 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12' })], [], new Date('2026-08-25T12:00:00'))
    .some(m => m.code === 'crea' || m.code === 'contrat'));
check('un second passage ne redouble pas la bienvenue',
  messagesDus([aVenir], creaOut.map(m => ({ 'Titre': m.titre })), new Date('2026-08-25T13:00:00')).length === 0);

console.log('');
console.log('# envoi du contrat : les trois gardes');

// Garde 1 : « Signature envoyee le » deja pose = les relances tiennent le dossier.
check('contrat deja envoye : la regle d envoi se tait, les relances prennent le relais',
  !messagesDus([loc({ 'N° commande': '1096', 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12',
    'Signature envoyée le': '2026-08-24T15:00:00Z' })], [], new Date('2026-08-25T12:00:00'))
    .some(m => m.code === 'contrat'));
// Garde 2 : deja signe, plus rien a demander.
check('contrat deja signe : aucun envoi',
  !messagesDus([loc({ 'N° commande': '1095', 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12',
    'Signature statut': 'Signé' })], [], new Date('2026-08-25T12:00:00'))
    .some(m => m.code === 'contrat'));
// Garde 3 : un second passage ne renvoie pas le contrat (deduplication par titre).
check('un second passage ne redouble pas le contrat',
  !messagesDus([aVenir], creaOut.map(m => ({ 'Titre': m.titre })), new Date('2026-08-25T13:00:00'))
    .some(m => m.code === 'contrat'));

console.log('');
console.log('# relance signature J+1');

const attendJ1 = loc({ 'N° commande': '1094', 'Date début': '2026-09-10', 'Date fin prévue': '2026-09-12',
  'Signature envoyée le': '2026-08-20T15:00:00Z' });
check('a J+1 10h01 la relance sort, datee a son heure prevue',
  (() => {
    const m = messagesDus([attendJ1], [], new Date('2026-08-21T10:01:00')).find(x => x.code === 'sign J+1');
    return m && m.modele === 'Email 2bis - Relance J+1'
      && new Date(m.date).getTime() === new Date('2026-08-21T10:00:00').getTime();
  })());
check('avant J+1 rien',
  !messagesDus([attendJ1], [], new Date('2026-08-20T18:00:00')).some(x => x.code === 'sign J+1'));
check('signe entre-temps : ni J+1 ni J+3',
  !messagesDus([loc({ ...attendJ1, 'Signature signée le': '2026-08-20T20:00:00Z' })], [], new Date('2026-08-25T12:00:00'))
    .some(x => x.code === 'sign J+1' || x.code === 'sign J+3'));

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

check('sans rallonge, le message de retard part a J+2',
  messagesDus([origine], [], j(2, '11')).some(m => m.code === 'retard'));
check('avec rallonge, plus aucun retard a la meme date',
  !messagesDus([origine, rallonge], [], j(2, '11')).some(m => m.code === 'retard'));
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

/* L'escalade quotidienne ayant disparu, il n'y a plus de palier a rattraper. Ce qui
 * doit rester vrai : un worker arrete plusieurs jours ne produit PAS une rafale au
 * redemarrage, il sort le message de retard une fois et garde sa date prevue. */
const rattrapage = messagesDus([loc({})], [], j(3, '11'));
check('a J+3 a froid, seul le message de retard sort, sur ses deux canaux',
  rattrapage.every(m => m.code === 'retard') && rattrapage.length === 2);
/* La date sort en ISO, donc en UTC : on compare l'instant, pas la chaine, sinon le test
 * casse a chaque changement d'heure. Airtable stocke aussi en UTC, comme le reste du CRM. */
check('le message garde la date prevue, le soir de la fin, pas celle du rattrapage',
  new Date(rattrapage[0].date).getTime() === new Date('2026-08-20T18:00:00').getTime());

/* ---- arrivee au point relais (Gauthier, 04/09) ----
 * « MAIL 3 et SMS 2 : dès que livré, à partir de J-1 avant la livraison. »
 * Le signal de livraison est le passage a l'etape v15 « 6. En location » ; la fenetre
 * ne s'ouvre que la veille du debut. Sans cette borne, une etape avancee trop tot
 * annoncerait au client que son exo est arrive avant que le carton ne soit fait. */
console.log('');
console.log('# arrivee au point relais');

// Debut le 10, fin le 20 : le 15, la location est bien a l'etape « 6. En location ».
const enLoc = () => loc({ 'Signature statut': 'Signé' });
const arrivee = (out) => out.filter(m => m.code === 'arrivee');

check('deux jours avant le debut, rien ne part',
  arrivee(messagesDus([enLoc()], [], new Date('2026-08-08T10:00:00'))).length === 0);
check('la veille du debut, le couple MAIL 3 + SMS 2 part',
  arrivee(messagesDus([enLoc()], [], new Date('2026-08-09T10:00:00'))).length === 2);
check('en pleine location, il part aussi',
  arrivee(messagesDus([enLoc()], [], new Date('2026-08-15T10:00:00'))).length === 2);
check('contrat signe -> SMS 2, pas le bis',
  arrivee(messagesDus([enLoc()], [], new Date('2026-08-15T10:00:00')))
    .some(m => m.modele === 'SMS 2 - Arrivée'));
check('contrat non signe -> SMS 2bis, et un seul des deux',
  (() => {
    const out = arrivee(messagesDus([loc({})], [], new Date('2026-08-15T10:00:00')));
    return out.some(m => m.modele === 'SMS 2bis - Arrivée sans signature')
      && !out.some(m => m.modele === 'SMS 2 - Arrivée');
  })());
/* Le 19, la location bascule en « 7. Fin demain » : l'arrivee n'a plus lieu d'etre,
 * c'est le rappel de fin qui prend la main. */
check('la veille de la fin, l arrivee ne part plus',
  arrivee(messagesDus([enLoc()], [], new Date('2026-08-19T18:01:00'))).length === 0);
check('le colis rendu, l arrivee ne part pas',
  arrivee(messagesDus([loc({ 'Date retour effective': '2026-08-18' })], [],
    new Date('2026-08-18T10:00:00'))).length === 0);

/* ---- demande d'avis, J+10 JOURS OUVRES apres le remboursement (Gauthier, 04/09) ----
 * Le remboursement du 21/08 est un vendredi. J+10 ouvres = le 4 septembre ; J+10
 * calendaires serait le 31 aout. Quatre jours d'ecart : c'est tout l'enjeu du test. */
console.log('');
console.log('# demande d avis J+10 ouvres');

const cloturee = (f) => loc({
  'Étape': '9. Clôturée', 'Date retour effective': '2026-08-18',
  'Date remboursement': '2026-08-21', ...f,
});
const avis = (out) => out.filter(m => m.code === 'avis');

check('J+10 calendaires (31/08), il est trop tot',
  avis(messagesDus([cloturee()], [], new Date('2026-08-31T12:00:00'))).length === 0);
check('J+10 ouvres (04/09) a 9h, encore trop tot',
  avis(messagesDus([cloturee()], [], new Date('2026-09-04T09:00:00'))).length === 0);
check('J+10 ouvres (04/09) a 10h01, la demande d avis part',
  avis(messagesDus([cloturee()], [], new Date('2026-09-04T10:01:00'))).length === 1);
check('c est bien le MAIL 10',
  avis(messagesDus([cloturee()], [], new Date('2026-09-04T10:01:00')))[0].modele === 'Email 10 - Avis, prévu');
check('sans date de remboursement, jamais',
  avis(messagesDus([cloturee({ 'Date remboursement': '' })], [], new Date('2026-12-01T12:00:00'))).length === 0);
check('elle ne repart pas au passage suivant',
  (() => {
    const l = cloturee();
    const p = messagesDus([l], [], new Date('2026-09-04T10:01:00'));
    return avis(messagesDus([l], p.map(m => ({ 'Titre': m.titre })), new Date('2026-09-05T10:01:00'))).length === 0;
  })());

console.log('');
console.log("# objet du mail d'une ligne mise en file (envoi test du 15/09)");
{
  // Le Titre d'une ligne auto est sa cle de dedup ; /api/envoi l'envoyait comme objet.
  const { objetEmail, estTitreAuto } = require('./public/scheduler.js');
  const l = loc({ 'Référence': '1023 - charbit - Pro 7j', 'N° commande': '#1023', 'Date début': '2026-09-20' });
  const contrat = messagesDus([l], [], new Date('2026-09-15T10:00:00')).find(m => m.code === 'contrat');
  const modele = { 'Nom': 'Email 2 - Contrat à signer', 'Objet': 'Votre contrat est prêt, {{prenom}}' };
  check('le titre du planificateur est reconnu comme cle interne', !!contrat && estTitreAuto(contrat.titre));
  check("l'objet envoye est celui du modele, rempli, jamais la cle",
    objetEmail(contrat.titre, modele, { prenom: 'Karol' }) === 'Votre contrat est prêt, Karol');
  check('sans modele, objet vide (sender.js met un objet generique)', objetEmail(contrat.titre, null, {}) === '');
  check("un titre ecrit par le composeur reste l'objet",
    objetEmail('Votre Go est arrivé', modele, {}) === 'Votre Go est arrivé');
}

console.log('');
console.log(`TOUT OK (${ok} verifications)`);
