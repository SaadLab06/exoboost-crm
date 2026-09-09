/* Verifie la facture (facture.js).
 *
 * Deux risques, tres differents :
 *   - un calcul faux : une ligne de TVA fausse est une erreur comptable, pas un arrondi ;
 *   - une facture produite ALORS QUE le regime fiscal n'est pas connu. Le second est le
 *     plus grave, parce qu'il ne se voit pas : le document sort, il a l'air juste, et il
 *     affirme une TVA que personne n'a validee. La moitie de ce fichier verifie donc que
 *     le module REFUSE de produire.
 *
 * Usage : node test-facture.js
 */
'use strict';
const assert = require('assert');
const F = require('./facture.js');
const { pdf } = require('./pdf.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

console.log('# refus de produire tant que le fiscal n\'est pas tranche');
check('configuration vide : le module reclame', F.fiscalManquant({}).length > 0);
check('configuration absente : idem, pas de plantage', F.fiscalManquant(undefined).length > 0);
check('le regime est reclame', F.fiscalManquant({}).some(m => m.cle === 'regime'));
check('le prefixe de numerotation est reclame', F.fiscalManquant({}).some(m => m.cle === 'prefixeNumero'));
check('chaque manque porte une question posable telle quelle',
  F.fiscalManquant({}).every(m => typeof m.question === 'string' && m.question.length > 20));

const enTva = { regime: 'tva', prefixeNumero: 'FA' };
check('regime « tva » sans taux : refuse', F.fiscalManquant(enTva).some(m => m.cle === 'tauxTva'));
check('regime « tva » sans n° intracom : refuse', F.fiscalManquant(enTva).some(m => m.cle === 'numeroTvaIntra'));
const tvaComplet = { regime: 'tva', prefixeNumero: 'FA', tauxTva: 20, numeroTvaIntra: 'FR00898146386' };
check('regime « tva » complet : plus rien ne manque', F.fiscalManquant(tvaComplet).length === 0);

const franchise = { regime: 'franchise', prefixeNumero: 'FA' };
check('franchise en base : ni taux ni n° intracom reclames', F.fiscalManquant(franchise).length === 0);
check('un regime inconnu est refuse, pas interprete',
  F.fiscalManquant({ regime: 'auto-liquidation', prefixeNumero: 'FA' }).some(m => m.cle === 'regime'));

console.log('\n# ventilation : le HT se deduit du TTC, jamais l\'inverse');
// Tous les prix du projet sont TTC (grille art. 3). 210 TTC a 20 % = 175 HT + 35 TVA.
const v = F.ventiler(210, tvaComplet);
check('210 € TTC a 20 % -> 175,00 HT', v.ht === 175);
check('... et 35,00 de TVA', v.tva === 35);
check('... le TTC ne bouge pas d\'un centime', v.ttc === 210);
check('HT + TVA = TTC exactement', F.ventiler(259, tvaComplet).ht + F.ventiler(259, tvaComplet).tva === 259);
// Le cas qui pique : un TTC dont le HT tombe sur une fraction de centime.
const v2 = F.ventiler(159, tvaComplet);
check('un TTC « moche » (159 €) se ventile sans perdre de centime', v2.ht + v2.tva === 159);
check('en franchise, tout le montant est HT et la TVA est nulle',
  F.ventiler(210, franchise).ht === 210 && F.ventiler(210, franchise).tva === 0);

console.log('\n# lignes : elles viennent de loyerFinal(), pas d\'un second calcul');
const loc = {
  'Modèle commandé': 'Hypershell X Pro', 'Date début': '2026-09-01', 'Date fin prévue': '2026-09-08',
  'Durée (jours)': 7, 'Prix location': 259, 'Montant Option Sérénité': 0,
};
const lf = { base: 259, ext: 0, jr: 0, retard: 0, total: 259, tarifConnu: true };
const l1 = F.lignes(loc, lf, []);
check('une location simple = une seule ligne', l1.length === 1);
check('le libelle porte le modele et la periode',
  /Hypershell X Pro/.test(l1[0].libelle) && /2026-09-01/.test(l1[0].libelle));
check('le montant est celui de loyerFinal, pas recalcule', l1[0].ttc === 259);

const lfRetard = { base: 259, ext: 0, jr: 2, retard: 170, total: 429, tarifConnu: true };
const l2 = F.lignes(loc, lfRetard, []);
check('un retard ajoute sa propre ligne', l2.length === 2);
check('la ligne de retard cite le nombre de jours et l\'article', /2 jours/.test(l2[1].libelle) && /art\. 5/.test(l2[1].libelle));
check('le montant du retard vient de loyerFinal', l2[1].ttc === 170);

const l3 = F.lignes({ ...loc, 'Montant Option Sérénité': 25 }, lf, [
  { libelle: 'Retenue sur dépôt de garantie (art. 12)', ttc: 60 },
]);
check('option et extras apparaissent', l3.length === 3);
check('l\'extra passe tel quel, le module ne decide pas de le facturer', l3[2].ttc === 60);

console.log('\n# totaux');
const t = F.totaux(l2, tvaComplet);
check('total TTC = somme des lignes', t.ttc === 429);
check('HT + TVA = TTC sur le total aussi', F.euros(t.ht) && t.ht + t.tva === 429);
check('la ventilation par taux est fournie (une facture a deux taux l\'exige)',
  Array.isArray(t.parTaux) && t.parTaux[0].taux === 20);
const tf = F.totaux(l2, franchise);
check('en franchise : aucune TVA au total', tf.tva === 0 && tf.ht === 429);

console.log('\n# numerotation : chronologique et sans trou');
check('format lisible et trie', F.numero('FA', 2026, 1) === 'FA-2026-0001');
check('le rang est complete a quatre chiffres', F.numero('FA', 2026, 42) === 'FA-2026-0042');
check('l\'ordre alphabetique suit l\'ordre chronologique',
  ['FA-2026-0002', 'FA-2026-0001', 'FA-2026-0010'].sort()[0] === 'FA-2026-0001');

console.log('\n# rendu : les mentions obligatoires sont dans le document');
const facture = {
  numero: F.numero('FA', 2026, 1), date: '09/09/2026', reference: 'LOC-2026-014',
  client: { nom: 'Isabelle Yung Serac', adresse: '25 rue Tronchet, 75008 Paris', email: 'isabelle@exemple.test' },
  lignes: l2,
  reglement: 'Payé à la commande',
};
const b = F.blocs(facture, tvaComplet);
const plat = JSON.stringify(b);
check('le numero de facture est present', plat.includes('FA-2026-0001'));
check('l\'identite de l\'emetteur vient du contrat V13', plat.includes('36BLUE') && plat.includes('89814638600013'));
check('le n° de TVA intracom est affiche des qu\'il y a de la TVA', plat.includes('FR00898146386'));
check('le client est identifie', plat.includes('Isabelle Yung Serac'));
check('le taux de TVA est affiche', plat.includes('20 %'));
check('les totaux HT et TTC sont distincts et presents',
  plat.includes('Total HT') && plat.includes('Total TTC'));

const bf = F.blocs(facture, franchise);
check('en franchise, la mention legale exacte apparait',
  JSON.stringify(bf).includes('TVA non applicable, article 293 B du CGI'));
check('en franchise, aucune colonne de TVA n\'est affichee', !JSON.stringify(bf).includes('Total HT'));

const doc = pdf(b, { titre: 'Facture', marque: F.MARQUE_FACTURE });
check('la facture se rend en PDF', Buffer.isBuffer(doc) && doc.length > 2000);

const fs = require('fs');
const path = require('path');
const tmp = path.join(require('os').tmpdir(), `exo-facture-${process.pid}.pdf`);
fs.writeFileSync(tmp, doc);
try {
  const texte = require('child_process').execFileSync('pdftotext', ['-enc', 'UTF-8', tmp, '-'], { encoding: 'utf8' });
  check('le PDF relu porte le numero', texte.includes('FA-2026-0001'));
  check('le PDF relu porte le total TTC', texte.includes('429,00'));
  check('le PDF relu porte la TVA calculee', texte.includes('71,50'));
} catch (e) {
  if (e.code === 'ENOENT') console.log('  SAUTE : pdftotext indisponible.');
  else throw e;
}
fs.rmSync(tmp, { force: true });

console.log(`\n${ok} verifications OK.`);
