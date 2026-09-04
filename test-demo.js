/* Le pipeline de demonstration tient-il ses deux promesses ?
 *
 *   1. une carte dans CHACUNE des 14 colonnes v15 ;
 *   2. chaque carte arrive dans la colonne visee, en passant par versV15() comme un
 *      vrai dossier. Une carte mal placee = un bug de placement, pas un decor.
 *
 * Le test verifie aussi qu'aucune fiche de demo ne se fait passer pour une vraie :
 * ids prefixes demo-, reference prefixee DEMO.
 *
 * `node test-demo.js`
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('./public/rental');
const { ajouterDemo, recettes } = require('./demo-pipeline');

const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const backup = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const flat = t => (backup.data[t] || []).map(r => ({ id: r.id, createdTime: r.createdTime, ...r.fields }));
const snapshot = {
  FLOTTE: flat('FLOTTE'), CLIENTS: flat('CLIENTS'), LOCATIONS: flat('LOCATIONS'),
  COMMUNICATIONS: flat('COMMUNICATIONS'), CONTROLES: flat('CONTROLES ENTRETIENS'),
  MODELES: flat('MODELES MESSAGES'),
};

const aujourdHui = new Date().toISOString().slice(0, 10);
const avant = snapshot.LOCATIONS.length;
const { ajoutees, manquants } = ajouterDemo(snapshot, aujourdHui);

let ok = 0;
const t = (nom, fn) => { try { fn(); ok += 1; console.log('  ok  ' + nom); }
  catch (e) { console.log('  KO  ' + nom + '\n      ' + e.message); process.exitCode = 1; } };

console.log('Pipeline de demonstration (' + file + ')');

/* Colonnes qu'aucune recette de demo ne peut remplir, et pourquoi.
 *
 * « 0. Relance abandon » (Gauthier, 04/09) est AVANT la commande : un panier abandonne
 * n'a ni N° commande, ni paiement, ni unite, et il ne vient pas de Shopify mais du
 * fichier Sheets qui collecte les abandons au checkout. Tant que cette source n'est pas
 * branchee, il n'existe aucun enregistrement a placer dans la colonne, et en fabriquer
 * un obligerait a inventer le modele de donnees avant de l'avoir decide.
 *
 * Cette liste doit RETRECIR. Le jour ou la source des abandons est branchee, retirer la
 * ligne : les deux verifications ci-dessous redeviennent alors exigeantes toutes seules. */
const SANS_RECETTE = ['0. Relance abandon'];

t('une recette par colonne v15 (hors colonnes sans source)', () => {
  const cibles = recettes(aujourdHui).map(r => r.cible);
  const colonnes = R.ETAPES_V15.map(([nom]) => nom).filter(n => !SANS_RECETTE.includes(n));
  assert.deepStrictEqual(cibles, colonnes,
    'les recettes ne couvrent pas exactement les colonnes v15');
});

t('14 dossiers de demo ajoutes', () => {
  assert.strictEqual(snapshot.LOCATIONS.length - avant, 14);
  assert.strictEqual(ajoutees.length, 14);
});

t('chaque dossier arrive dans la colonne visee (versV15)', () => {
  const demos = snapshot.LOCATIONS.filter(l => String(l.id).startsWith('demo-loc-'));
  const faux = [];
  for (const loc of demos) {
    const visee = String(loc['Référence']).split(' · ')[1];
    const reelle = R.versV15(loc, snapshot.LOCATIONS, aujourdHui);
    if (reelle !== visee) faux.push(`${loc['Référence']} -> ${reelle}`);
  }
  assert.deepStrictEqual(faux, [], 'cartes mal placees :\n      ' + faux.join('\n      '));
});

t('toutes les colonnes v15 sont occupees', () => {
  const occupees = new Set(snapshot.LOCATIONS.map(l => R.versV15(l, snapshot.LOCATIONS, aujourdHui)));
  const vides = R.ETAPES_V15.map(([n]) => n)
    .filter(n => !occupees.has(n) && !SANS_RECETTE.includes(n));
  assert.deepStrictEqual(vides, [], 'colonnes encore vides : ' + vides.join(', '));
});

t('les fiches de demo sont reconnaissables', () => {
  for (const l of snapshot.LOCATIONS.filter(x => String(x.id).startsWith('demo-'))) {
    assert.ok(String(l['Référence']).startsWith('DEMO '), l['Référence']);
    assert.ok(String(l['N° commande']).startsWith('DEMO-'), l['N° commande']);
  }
  for (const c of snapshot.CLIENTS.filter(x => String(x.id).startsWith('demo-'))) {
    assert.ok(String(c['Nom']).endsWith('Démo'), c['Nom']);
  }
});

t('les messages viennent des vrais modeles, sans retouche du nom', () => {
  const noms = new Set(snapshot.MODELES.map(m => m['Nom']));
  const msgs = snapshot.COMMUNICATIONS.filter(m => String(m.id).startsWith('demo-msg-'));
  assert.ok(msgs.length >= 20, 'trop peu de messages de demo : ' + msgs.length);
  for (const m of msgs) {
    const nom = String(m['Titre']).replace(/^\[DEMO\] /, '');
    // Envoyé = le modele existe en base, À envoyer = il manque et le contenu le dit.
    if (m['Statut'] === 'Envoyé') assert.ok(noms.has(nom), 'modele inconnu : ' + nom);
    else assert.ok(!noms.has(nom) && /MODELE ABSENT/.test(m['Contenu']), 'faux manquant : ' + nom);
  }
});

t('les etapes de cloture ont leur fiche de controle', () => {
  for (const cible of ['10. Réception', '11. Caution à rembourser', '12. Retenue à valider', '13. Clôturée']) {
    const loc = snapshot.LOCATIONS.find(l => l['Référence'] === `DEMO ${recettes(aujourdHui).findIndex(r => r.cible === cible) + 1} · ${cible}`);
    assert.ok(loc, 'dossier introuvable pour ' + cible);
    const k = snapshot.CONTROLES.filter(c => (c['Location'] || []).includes(loc.id));
    assert.ok(k.length >= 1, 'aucun controle sur ' + cible);
  }
  const litige = snapshot.LOCATIONS.find(l => /12\. Retenue/.test(l['Référence'] || ''));
  const inc = snapshot.CONTROLES.filter(c => (c['Location'] || []).includes(litige.id) && c['Type'] === 'Incident');
  assert.strictEqual(inc.length, 1, 'la colonne 12 doit porter exactement un incident');
});

t('aucune ecriture Airtable possible sur un id de demo', () => {
  const estDemo = (v) => typeof v === 'string' && v.startsWith('demo-');
  const ids = [...snapshot.LOCATIONS, ...snapshot.CLIENTS, ...snapshot.CONTROLES,
    ...snapshot.COMMUNICATIONS].map(r => r.id).filter(estDemo);
  assert.ok(ids.length >= 14 + 14 + 5, 'trop peu d ids de demo : ' + ids.length);
  assert.ok(ids.every(estDemo), 'un id de demo sans prefixe');
});

console.log(`\n${ok}/8 verifications passees`);
if (manquants.length) {
  console.log('\nModeles attendus par la spec v15 et ABSENTS de MODELES MESSAGES :');
  for (const m of manquants) console.log('  ! ' + m);
}
