/* Ce qu'un client doit encore, et l'ordre dans lequel on le recupere.
 *
 * C'est un chemin qui touche a l'argent, donc chaque cas limite compte.
 *
 * LES CHIFFRES CI-DESSOUS SONT DE VRAIES LOCATIONS, releves le 24/08. C'est deliberé :
 * la premiere version de ce test utilisait une location fictive avec
 * Prix total = Prix location, ce qui n'arrive jamais. Le vrai Prix total contient la
 * caution. Le test passait au vert pendant que le calcul annoncait un trop-percu de
 * 600 euros sur chacune des onze locations. Ne pas revenir a des chiffres inventes.
 *
 * Usage : node test-regularisation.js
 */
'use strict';
const assert = require('assert');
const { montantDu, plafond, planRecuperation } = require('./public/rental.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

// #1011 - Tazibt - Pro 7j, valeurs reelles. Pro = 85 €/jour dans la grille v15 du 30/08.
const LOC = {
  id: 'recA',
  'Référence': '1011 - Tazibt - Pro 7j',
  'Modèle commandé': 'Hypershell X Pro',
  'Prix location': 260,
  'Caution': 600,
  'Prix total': 860,          // = 260 + 600. La caution est dedans.
  'Statut paiement': 'PAID',
  'Date fin prévue': '2026-08-23',
};

console.log('# ce qui reste du');

// LE test qui manquait. Une location payee et rendue a temps ne doit RIEN, et surtout
// pas afficher un trop-percu de 600 euros parce que la caution traine dans Prix total.
let m = montantDu({ ...LOC, 'Date retour effective': '2026-08-23' }, []);
check('payee et rendue a temps : rien du', m.du === 0);
check('la caution dans Prix total ne cree pas de trop-percu', m.lignesImpayees === 0 && m.retard === 0);

// 2 jours de retard a 85 €/jour (grille v15). Le loyer etait paye, la penalite ne l'est nulle part.
m = montantDu({ ...LOC, 'Date retour effective': '2026-08-25' }, []);
check('deux jours de retard font 170 euros', m.du === 170);
check('et cela vient du retard, pas d une ligne impayee',
  m.retard === 170 && m.lignesImpayees === 0);
check('le calcul est fiable, le tarif du modele est connu', m.fiable === true);

// Une commande non payee est une ligne due, meme sans aucun retard.
m = montantDu({ ...LOC, 'Statut paiement': 'PENDING', 'Date retour effective': '2026-08-23' }, []);
check('une location non payee doit son loyer', m.du === 260 && m.lignesImpayees === 260);
check('un paiement partiel compte comme paye',
  montantDu({ ...LOC, 'Statut paiement': 'PARTIALLY_PAID', 'Date retour effective': '2026-08-23' }, []).du === 0);
// #1009 est dans cet etat et sa location a bien eu lieu.
check('un remboursement partiel compte comme paye',
  montantDu({ ...LOC, 'Statut paiement': 'PARTIALLY_REFUNDED', 'Date retour effective': '2026-08-23' }, []).du === 0);

// Sans tarif connu, la part retard vaut zero : le montant est sous-evalue, pas juste.
m = montantDu({ ...LOC, 'Modèle commandé': 'Modele Inconnu', 'Date retour effective': '2026-08-25' }, []);
check('un modele hors grille est signale comme non fiable', m.fiable === false);

console.log('');
console.log('# les rallonges');

// Cas reel #1011, rallonge de #1007. Chaque rallonge est une commande a part, payee a part.
const rallongePayee = { id: 'recB', 'Prolongation de': ['recA'], 'Prix location': 150,
  'Statut paiement': 'PAID', 'Date fin prévue': '2026-08-30' };
m = montantDu({ ...LOC, 'Date retour effective': '2026-08-30' }, [LOC, rallongePayee]);
check('une rallonge payee ne doit rien', m.du === 0);
check('et elle repousse l echeance, donc pas de faux retard', m.detail.jr === 0);

const rallongeImpayee = { ...rallongePayee, 'Statut paiement': 'PENDING' };
m = montantDu({ ...LOC, 'Date retour effective': '2026-08-30' }, [LOC, rallongeImpayee]);
check('une rallonge impayee est due', m.du === 150 && m.lignesImpayees === 150);

// Rallonge impayee ET retard au-dela de la rallonge : les deux s'additionnent.
m = montantDu({ ...LOC, 'Date retour effective': '2026-09-01' }, [LOC, rallongeImpayee]);
check('rallonge impayee plus retard s additionnent', m.du === 320 && m.retard === 170);

console.log('');
console.log('# le plafond');

check('la caution borne ce qui est recuperable', plafond(LOC) === 600);
check('une caution deja partiellement rendue reduit le plafond',
  plafond({ ...LOC, 'Montant remboursé': 120 }) === 480);
check('une caution entierement rendue ne laisse aucun plafond',
  plafond({ ...LOC, 'Montant remboursé': 600 }) === 0);
check('un plafond ne devient jamais negatif',
  plafond({ ...LOC, 'Montant remboursé': 900 }) === 0);

console.log('');
console.log("# l'ordre de Lukas : lien d'abord, caution ensuite");

let p = planRecuperation({ ...LOC, 'Date retour effective': '2026-08-25' }, []);
check('deux etapes', p.etapes.length === 2);
// Inverser cet ordre viderait la caution de gens qui auraient simplement paye le lien.
check('etape 1 = lien de paiement', p.etapes[0].action === 'lien-paiement' && p.etapes[0].ordre === 1);
check('etape 2 = retenue sur caution', p.etapes[1].action === 'retenue-caution');
check('la retenue est conditionnelle, pas automatique', p.etapes[1].conditionnel === true);
check('le lien porte le montant entier', p.etapes[0].montant === 170);

console.log('');
console.log('# au-dessus de la caution');

// Caution reduite a 250 (Option Sérénité, cas de #1012) et 4 jours de retard = 340 € (85/j, grille v15).
p = planRecuperation({ ...LOC, 'Caution': 250, 'Date retour effective': '2026-08-27' }, []);
check('le du depasse la caution', p.montant === 340 && p.plafond === 250);
check('la retenue est plafonnee a la caution', p.etapes[1].montant === 250);
check('le decouvert est calcule', p.decouvert === 90);
check('et il est dit explicitement', /aucun recours automatique/.test(p.note));

p = planRecuperation({ ...LOC, 'Date retour effective': '2026-08-25' }, []);
check('sous le plafond, la note rassure au lieu d alerter',
  p.decouvert === 0 && /Couvert par la caution/.test(p.note));

p = planRecuperation({ ...LOC, 'Caution': 0, 'Date retour effective': '2026-08-25' }, []);
check('sans caution, la retenue est annoncee impossible',
  /Aucune caution disponible/.test(p.etapes[1].libelle));

console.log('');
console.log('# les cas ou il n y a rien a faire');

p = planRecuperation({ ...LOC, 'Date retour effective': '2026-08-23' }, []);
check('rien du : aucune etape', p.etapes.length === 0 && /Rien à régulariser/.test(p.note));

// Pas encore rendu : joursRetard rend null, donc zero retard facture. On ne reclame pas
// a quelqu'un dont on ignore encore la date de retour.
check('une location en cours et payee ne reclame rien', planRecuperation(LOC, []).montant === 0);

console.log('');
console.log('# les centimes');

// Grille v15 du 30/08 : plus aucun tarif fractionnaire (Ultra est passe de 182,5 a 170).
// Le cas centimes n a plus de tarif pour l exercer, on epingle le taux Ultra du jour.
p = planRecuperation({ ...LOC, 'Modèle commandé': 'Hypershell X Ultra',
  'Date retour effective': '2026-08-24' }, []);
check('un jour de retard Ultra = 170, le tarif v15', p.montant === 170);

console.log('');
console.log(ok + ' verifications OK.');
