/* jalons() : le parcours V11 d'une carte pipeline, fonction pure de rental.js.
 * Etats attendus : ok / file / absent / futur — voir le commentaire de la fonction. */
'use strict';
const assert = require('assert');
const R = require('./public/rental');

let n = 0;
const check = (msg, ok) => { assert(ok, 'ECHEC : ' + msg); console.log('  OK ' + msg); n++; };
const get = (jl, t) => jl.find(x => x.t.startsWith(t));

const ctx = { locs: [], comms: [], controles: [], aujourdHui: '2026-08-26' };

// Commande neuve : confirmation en file, contrat absent, le reste a venir.
const neuve = { id: 'a', 'Étape': '1. Commande', createdTime: '2026-08-19T10:00:00.000Z' };
let jl = R.jalons(neuve, { ...ctx, comms: [{ 'Titre': 'Email 1 - Confirmation de commande - X', 'Statut': 'À envoyer', 'Location': ['a'] }] });
check('commande creee et datee', get(jl, 'Commande créée').s === 'ok' && get(jl, 'Commande créée').d === '19/08');
check('confirmation en file -> orange', get(jl, 'Confirmation').s === 'file');
check('contrat -> systeme absent', get(jl, 'Contrat').s === 'absent');
check('expedition -> futur', get(jl, 'Expédition').s === 'futur');

// Dehors, echeance depassee : le retard se calcule sur l echeance REELLE (rallonge).
const dehors = { id: 'b', 'Étape': '5. En location', 'Date début': '2026-08-10', 'Date fin prévue': '2026-08-18', 'N° suivi aller': 'XS1' };
const ral = { id: 'c', 'Prolongation de': ['b'], 'Date fin prévue': '2026-08-20' };
jl = R.jalons(dehors, { ...ctx, locs: [dehors, ral] });
check('etiquette ok via n° de suivi', get(jl, 'Étiquette').s === 'ok');
check('retour depasse J+6 sur l echeance reelle, pas J+8 sur la date d origine',
  get(jl, 'Retour').s === 'file' && /J\+6/.test(get(jl, 'Retour').d));
check('rallonge visible', get(jl, 'Prolongation').s === 'ok');
check('livraison relais -> aucun signal (Chronopost absent)', get(jl, 'Livraison au relais').s === 'absent');

// Cloturee sans date de retour tracee : pas de retard fantome, facture a construire.
const close = { id: 'd', 'Étape': '9. Clôturée', 'Date fin prévue': '2026-08-15', 'Caution remboursée': 'Oui' };
jl = R.jalons(close, ctx);
check('cloturee sans date de retour -> retour ok, pas de retard fantome', get(jl, 'Retour').s === 'ok');
check('caution remboursee -> ok', get(jl, 'Caution').s === 'ok');
check('facture -> a construire', get(jl, 'Facture').s === 'absent');

// Un controle date AVANT l echeance est une inspection de depart, pas le controle retour
// (cas reel 1013 : inspection le jour de l expedition).
const rendue = { id: 'e', 'Étape': '8. Retour reçu / contrôle', 'Date fin prévue': '2026-08-20', 'Date retour effective': '2026-08-21' };
jl = R.jalons(rendue, { ...ctx, locs: [rendue], controles: [{ 'Location': ['e'], 'Date': '2026-08-21' }] });
check('controle date apres l echeance -> controle retour fait', get(jl, 'Contrôle retour').s === 'ok');
jl = R.jalons({ ...rendue, id: 'f', 'Date retour effective': undefined }, { ...ctx, controles: [{ 'Location': ['f'], 'Date': '2026-08-10' }] });
check('controle date avant l echeance -> controle retour encore a saisir', get(jl, 'Contrôle retour').s === 'file');

// Un colis depose n'est plus en retard, meme pas encore arrive a Lumecav.
const deposee = { id: 'g', 'Étape': '7. Retour déposé', 'Date fin prévue': '2026-08-20' };
jl = R.jalons(deposee, { ...ctx, locs: [deposee] });
check('depot -> jalon ok meme sans date tracee', get(jl, 'Dépôt retour').s === 'ok');
check('depose = plus de retard, retour recu en transit', get(jl, 'Retour reçu').s === 'futur');
check('aucune ligne de retard apres depot', !jl.some(x => /dépassé/.test(x.d)));

console.log('\nTOUT OK (' + n + ' verifications)');
