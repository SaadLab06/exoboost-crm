/* La regle d'attribution d'une machine (rental.js machineProposee) :
 * modele facture, ni vendue ni SAV, libre sur la fenetre J-3 -> J+2, la moins utilisee.
 * Usage : node test-attribution.js */
'use strict';
const assert = require('assert');
const { machineProposee, machineOccupee } = require('./public/rental');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

const FLOTTE = [
  { id: 'mGo1', Nom: 'Go 1', Type: 'Exosquelette', 'Modèle': 'Hypershell X Go', Statut: 'Disponible' },
  { id: 'mGo2', Nom: 'Go 2', Type: 'Exosquelette', 'Modèle': 'Hypershell X Go', Statut: 'Disponible' },
  { id: 'mPro1', Nom: 'Pro 1', Type: 'Exosquelette', 'Modèle': 'Hypershell X Pro', Statut: 'Disponible' },
  { id: 'mBat', Nom: 'Batterie', Type: 'Batterie', 'Modèle': 'Autre', Statut: 'Disponible' },
];
const loc = f => ({ id: 'l' + Math.random(), 'Étape': '1. Commande', ...f });

// choix de base : bon modele uniquement
const l1 = loc({ 'Modèle commandé': 'Hypershell X Go', 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' });
check('propose une unite du modele facture', machineProposee(l1, FLOTTE, []).Nom === 'Go 1');
check('jamais un autre type de materiel', machineProposee(loc({ 'Modèle commandé': 'Hypershell X Carbon', 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }), FLOTTE, []) === null);
check('sans modele commande, aucune proposition', machineProposee(loc({ 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }), FLOTTE, []) === null);

// fenetre logistique J-3 -> J+2
const occupant = loc({ id: 'lOcc', 'Machine envoyée': ['mGo1'], 'Date début': '2026-09-05', 'Date fin prévue': '2026-09-10' });
check('la fenetre bloque des J-3 : une location qui finit le 3 touche l envoi du 5',
  machineOccupee('mGo1', l1, [occupant]) === true);
check('la machine occupee est ecartee, l autre prend',
  machineProposee(l1, FLOTTE, [occupant]).Nom === 'Go 2');
const lLoin = loc({ 'Modèle commandé': 'Hypershell X Go', 'Date début': '2026-09-20', 'Date fin prévue': '2026-09-22' });
check('hors fenetre, la machine redevient libre', machineOccupee('mGo1', lLoin, [occupant]) === false);

// une location close ne bloque plus le calendrier
const close = { ...occupant, 'Étape': '9. Clôturée' };
check('une location cloturee ne bloque pas', machineOccupee('mGo1', l1, [close]) === false);

// vendue / SAV ecartees par defaut
const flotteSAV = FLOTTE.map(m => m.id === 'mGo1' ? { ...m, Statut: 'SAV / Réparation' } : m);
check('une machine au SAV n est jamais proposee', machineProposee(l1, flotteSAV, []).Nom === 'Go 2');

// repartition : la moins utilisee d abord
const histo = [loc({ 'Étape': '9. Clôturée', 'Machine envoyée': ['mGo1'] })];
check('a egalite de liberte, la moins utilisee passe devant',
  machineProposee(l1, FLOTTE, histo).Nom === 'Go 2');

// aucun candidat -> null, jamais une machine d un autre modele
const tousPris = [
  loc({ id: 'a', 'Machine envoyée': ['mGo1'], 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }),
  loc({ id: 'b', 'Machine envoyée': ['mGo2'], 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-03' }),
];
check('tout est pris -> null', machineProposee(l1, FLOTTE, tousPris) === null);

console.log('\nTOUT OK (' + ok + ' verifications)');
