/* La chronologie : ce qui apparait, dans quel ordre, et ce qui doit rester muet.
 *
 * Comme le planificateur, tout est pilote par une horloge passee en argument. « La
 * derniere action au 24 aout » se teste sans etre le 24 aout.
 *
 * Usage : node test-timeline.js
 */
'use strict';
const assert = require('assert');
const R = require('./public/rental.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

const LOC = {
  id: 'recA',
  'Référence': '#1001',
  'Étape': '5. En location',
  'Modèle commandé': 'Hypershell X Pro',
  'Date début': '2026-08-10',
  'Date fin prévue': '2026-08-20',
  'Date envoi colis': '2026-08-08',
  'N° suivi aller': 'XY123',
  'Machine envoyée': ['recM'],
  'Signature statut': 'Signé',
};
const labels = (ev) => ev.map(e => e.label);

console.log('# ordre chronologique');

let ev = R.chronologie(LOC, {});
check('les jalons sortent tries par date',
  JSON.stringify(labels(ev)) === JSON.stringify(['Colis expédié', 'Début de location', 'Fin prévue']));
check('un champ de date vide ne produit aucun evenement',
  ev.every(e => e.iso));
check('le detail du colis porte le numero de suivi',
  ev[0].detail === 'suivi XY123');

console.log('');
console.log('# ce qui vient des autres tables');

const comms = [
  { id: 'c1', 'Location': ['recA'], 'Date': '2026-08-19T18:00:00.000Z', 'Titre': 'Rappel J-24h', 'Canal': 'SMS', 'Statut': 'Envoyé' },
  { id: 'c2', 'Location': ['recAUTRE'], 'Date': '2026-08-19T18:00:00.000Z', 'Titre': 'Pas la bonne location', 'Canal': 'SMS' },
];
const ctrls = [
  { id: 'k1', 'Location': ['recA'], 'Date': '2026-08-21', 'Type': 'Incident', 'Statut global': 'Ouvert' },
];

ev = R.chronologie(LOC, { communications: comms, controles: ctrls });
check('le message de la location apparait', labels(ev).includes('Rappel J-24h'));
check('le message d une AUTRE location n apparait pas', !labels(ev).includes('Pas la bonne location'));
check('un incident apparait et porte son type', ev.some(e => e.type === 'incident' && e.label === 'Incident'));
check('le message porte son canal et son statut',
  ev.find(e => e.label === 'Rappel J-24h').detail === 'SMS · Envoyé');

// Une date seule (YYYY-MM-DD) doit passer AVANT un dateTime du meme jour, pas apres.
const memeJour = R.chronologie(
  { id: 'recA', 'Date fin prévue': '2026-08-19' },
  { communications: [{ id: 'c1', 'Location': ['recA'], 'Date': '2026-08-19T18:00:00.000Z', 'Titre': 'Message du soir' }] });
check('le meme jour, la date nue passe avant l heure precise',
  JSON.stringify(labels(memeJour)) === JSON.stringify(['Fin prévue', 'Message du soir']));

console.log('');
console.log('# rallonges');

const rallonge = { id: 'recB', 'Référence': '#1002', 'Prolongation de': ['recA'], 'Date début': '2026-08-21', 'Date fin prévue': '2026-08-25' };
ev = R.chronologie(LOC, { locations: [LOC, rallonge] });
check('la rallonge apparait dans la chronologie de la location d origine',
  labels(ev).includes('Rallonge #1002'));
check('elle annonce la date de fin reelle',
  ev.find(e => e.type === 'rallonge').detail === "jusqu'au 25/08/2026");

console.log('');
console.log('# derniere action');

const db = { communications: comms, controles: ctrls };
check('au 15/08, la derniere action est le debut de location',
  R.derniereAction(LOC, db, new Date('2026-08-15T12:00:00')).label === 'Début de location');
check('au 24/08, la derniere action est l incident du 21',
  R.derniereAction(LOC, db, new Date('2026-08-24T12:00:00')).label === 'Incident');
// Le piege : « Fin prévue » est un jalon FUTUR le 15. Le compter comme derniere action
// ferait croire que la location est terminee alors qu'elle court encore.
check('un jalon dans le futur n est jamais la derniere action',
  R.derniereAction(LOC, db, new Date('2026-08-15T12:00:00')).label !== 'Fin prévue');
check('sans aucun evenement passe, il n y a pas de derniere action',
  R.derniereAction(LOC, db, new Date('2026-08-01T12:00:00')) === null);

console.log('');
console.log('# ce qui attend quelqu un');

const enAttente = (loc, d, quand) => R.enAttente(loc, d || {}, quand || new Date('2026-08-24T12:00:00'));

check('une location en cours et en regle n attend rien',
  enAttente({ ...LOC, 'Date fin prévue': '2026-09-30' }).length === 0);
check('une echeance depassee sans retour est signalee',
  enAttente(LOC).some(s => s.startsWith('Échéance dépassée')));
check('rendue, l echeance depassee ne compte plus',
  !enAttente({ ...LOC, 'Date retour effective': '2026-08-19' }).some(s => s.startsWith('Échéance dépassée')));

// Le piege vu sur les vraies donnees le 24/08 : #1017 finissait le jour meme et sortait
// deja « Échéance dépassée ». Le planificateur, lui, ne relance qu a partir de J+1.
check('le jour meme de la fin, rien : le client a sa journee',
  !enAttente({ ...LOC, 'Date fin prévue': '2026-08-24' }, {}, new Date('2026-08-24T23:00:00'))
    .some(s => s.startsWith('Échéance dépassée')));
check('le lendemain matin, l echeance est depassee',
  enAttente({ ...LOC, 'Date fin prévue': '2026-08-24' }, {}, new Date('2026-08-25T08:00:00'))
    .some(s => s.startsWith('Échéance dépassée')));
check('une rallonge repousse l echeance, donc plus d alerte',
  !enAttente(LOC, { locations: [LOC, { ...rallonge, 'Date fin prévue': '2026-09-30' }] })
    .some(s => s.startsWith('Échéance dépassée')));

check('un contrat non signe est signale',
  enAttente({ ...LOC, 'Signature statut': 'Non envoyé' }).includes('Contrat non signé'));
check('l ancienne case cochee vaut signature',
  !enAttente({ ...LOC, 'Signature statut': null, 'Contrat signé': true }).includes('Contrat non signé'));
// Une fois l appareil rendu, personne ne fera signer le contrat retroactivement. Le
// reclamer eternellement sur #1005, rendue le 18/08, n aurait fait que noyer le reste.
check('appareil rendu, on ne reclame plus la signature',
  !enAttente({ ...LOC, 'Étape': '8. Retour reçu / contrôle', 'Signature statut': 'Non envoyé' })
    .includes('Contrat non signé'));
check('deposee au point relais, on ne la reclame plus non plus',
  !enAttente({ ...LOC, 'Étape': '7. Retour déposé', 'Signature statut': 'Non envoyé' })
    .includes('Contrat non signé'));
check('mais des l expedition, tant qu il est dehors, oui',
  enAttente({ ...LOC, 'Étape': '4. Expédié', 'Signature statut': 'Non envoyé' })
    .includes('Contrat non signé'));
check('une machine non attribuee est signalee',
  enAttente({ ...LOC, 'Machine envoyée': [] }).includes('Machine non attribuée'));

check('un message en file est signale',
  enAttente(LOC, { communications: [{ id: 'c9', 'Location': ['recA'], 'Statut': 'À envoyer' }] })
    .includes('1 message en attente'));
check('deux messages en file se comptent au pluriel',
  enAttente(LOC, { communications: [
    { id: 'c9', 'Location': ['recA'], 'Statut': 'À envoyer' },
    { id: 'c8', 'Location': ['recA'], 'Statut': 'À envoyer' }] })
    .includes('2 messages en attente'));
check('un message deja envoye n attend rien',
  !enAttente(LOC, { communications: [{ id: 'c9', 'Location': ['recA'], 'Statut': 'Envoyé' }] })
    .some(s => s.indexOf('en attente') >= 0));

// Une location close ne doit plus rien reclamer, sinon les alertes qui comptent se noient.
const close = { ...LOC, 'Étape': '9. Clôturée', 'Signature statut': 'Non envoyé', 'Machine envoyée': [], 'Caution remboursée': 'Oui' };
check('une location close ne reclame ni signature ni machine',
  enAttente(close).length === 0);
check('mais une caution non remboursee sur une close est signalee',
  enAttente({ ...close, 'Caution remboursée': null }).includes('Caution non remboursée'));
check('une annulee est muette elle aussi',
  enAttente({ ...LOC, 'Étape': 'Annulée', 'Signature statut': 'Non envoyé', 'Machine envoyée': [] }).length === 0);

console.log('');
console.log('# une location vide ne casse rien');
check('aucun champ de date, aucun evenement', R.chronologie({ id: 'recVide' }, {}).length === 0);
check('aucune base fournie, aucun plantage', R.chronologie(LOC).length === 3);

console.log('');
console.log(ok + ' verifications OK.');
