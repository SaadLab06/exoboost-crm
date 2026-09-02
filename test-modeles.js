/* Le volet client presente-t-il les bons modeles, dans le bon ordre ?
 *
 * Deux demandes de Gauthier du 02/09 :
 *   1. « mettre les Mail et sms dans l'ordre des numero »
 *   2. « toujours auto selectionne en fonction de l'etape ou en est le client »
 *
 * Les deux fonctions vivent dans public/app.js, qui est du code navigateur. Elles sont
 * recopiees ici a l'identique : si l'une des deux change dans app.js sans etre reportee,
 * ce test ne le verra pas. Il verrouille la REGLE, pas le cablage. Le cablage, lui, se
 * verifie a l'oeil dans le volet, une fois par changement.
 *
 * `node test-modeles.js`
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const R = require('./public/rental');
const { ajouterDemo } = require('./demo-pipeline');

/* --- copie conforme de app.js --- */
function ordreModele(nom) {
  const m = String(nom || '').match(/(\d+)(?:\.(\d+))?\s*(bis|ter)?/i);
  if (!m) return [9999, 0];
  const suffixe = (m[3] || '').toLowerCase();
  const sous = m[2] ? Number(m[2]) : suffixe === 'bis' ? 100 : suffixe === 'ter' ? 200 : 0;
  return [Number(m[1]), sous];
}
function cmpOrdreModele(a, b) {
  const x = ordreModele(a), y = ordreModele(b);
  return (x[0] - y[0]) || (x[1] - y[1]) || String(a).localeCompare(String(b));
}
const MODELE_PAR_ETAPE = {
  '1. Payée': { Email: /^Email 1 /i, SMS: /^SMS 1 /i },
  '2. Contrat': { Email: /^Email 2 /i },
  '6. En location': { Email: /^Email 3 /i, SMS: /^SMS 2 /i },
  '7. Fin demain': { Email: /^Email 4 /i, SMS: /^SMS 3 /i },
  '8. En retard': { Email: /^Email 5 /i, SMS: /^SMS 4 /i },
  '9. Retour en transit': { Email: /^Email 6 /i },
  '11. Caution à rembourser': { Email: /^Email 7 /i },
  '12. Retenue à valider': { Email: /^Email 9 /i },
  '13. Clôturée': { Email: /^Email 10 /i },
};
/* --- fin de la copie --- */

/* Etapes de MODELE_PAR_ETAPE dont le modele manque au document. Vide : le document
 * V15 couvre tout ce que le volet preselectionne. Une entree qui apparait ici signale
 * un modele attendu par le code et absent du document. */
const TROUS_CONNUS = [];

const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const backup = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const flat = t => (backup.data[t] || []).map(r => ({ id: r.id, createdTime: r.createdTime, ...r.fields }));
const snapshot = {
  FLOTTE: flat('FLOTTE'), CLIENTS: flat('CLIENTS'), LOCATIONS: flat('LOCATIONS'),
  COMMUNICATIONS: flat('COMMUNICATIONS'), CONTROLES: flat('CONTROLES ENTRETIENS'),
  MODELES: flat('MODELES MESSAGES'),
};

/* Les modeles ATTENDUS sont ceux du document V15, pas ceux encore en base : le code
 * vise les nouveaux noms, et seed-modeles-v15.js alignera Airtable dessus. Tant que
 * le seed n'a pas tourne, ce test decrit la cible, ce qui est le but. */
const v15 = JSON.parse(fs.readFileSync(path.join(__dirname, 'docs', 'sources', 'modeles-v15.json'), 'utf8'));
const nomModele = m => `${m.canal} ${m.numero} - ${(l => l ? l.charAt(0).toUpperCase() + l.slice(1) : '')(m.libelle.replace(/[·.\s]+$/, '').trim())}`;
const ATTENDUS = v15.messages.filter(m => !m.supprimer).map(m => ({ Nom: nomModele(m), Canal: m.canal }));

const aujourdHui = new Date().toISOString().slice(0, 10);
ajouterDemo(snapshot, aujourdHui);

let ok = 0;
const t = (nom, fn) => { try { fn(); ok += 1; console.log('  ok  ' + nom); }
  catch (e) { console.log('  KO  ' + nom + '\n      ' + e.message); process.exitCode = 1; } };

console.log('Modeles du volet client (' + file + ')');

t('le tri suit le numero, pas l alphabet', () => {
  const noms = ['Email 10 - Avis', 'Email 2ter - Relance', 'Email 2 - Envoi du contrat',
    'Email 1 - Confirmation', 'Email 2.1 - Signature', 'Email 2bis - Relance', 'WhatsApp - Menu SAV'];
  assert.deepStrictEqual(noms.slice().sort(cmpOrdreModele), [
    'Email 1 - Confirmation', 'Email 2 - Envoi du contrat', 'Email 2.1 - Signature',
    'Email 2bis - Relance', 'Email 2ter - Relance', 'Email 10 - Avis', 'WhatsApp - Menu SAV',
  ]);
});

t('le tri est stable sur les vrais modeles de la base', () => {
  for (const canal of ['Email', 'SMS']) {
    const list = ATTENDUS.filter(m => m.Canal === canal).map(m => m.Nom);
    const trie = list.slice().sort(cmpOrdreModele);
    // deux passages doivent donner le meme resultat : un comparateur incoherent
    // rendrait la liste dependante de l'ordre d'arrivee d'Airtable.
    assert.deepStrictEqual(trie.slice().sort(cmpOrdreModele), trie, canal);
    const nums = trie.map(n => ordreModele(n)[0]);
    assert.deepStrictEqual(nums.slice().sort((a, b) => a - b), nums, canal + ' : numeros non croissants');
  }
});

t('chaque etape trouve son modele dans le document V15', () => {
  const absents = [];
  for (const [etape, parCanal] of Object.entries(MODELE_PAR_ETAPE)) {
    for (const [canal, re] of Object.entries(parCanal)) {
      const list = ATTENDUS.filter(m => m.Canal === canal);
      if (!list.some(m => re.test(m.Nom))) absents.push(`${etape} / ${canal}`);
    }
  }
  assert.deepStrictEqual(absents.sort(), TROUS_CONNUS.slice().sort(),
    'la liste des modeles manquants a change');
});

t('un motif d etape ne designe qu un seul modele', () => {
  const flous = [];
  for (const [etape, parCanal] of Object.entries(MODELE_PAR_ETAPE)) {
    for (const [canal, re] of Object.entries(parCanal)) {
      const hits = ATTENDUS.filter(m => m.Canal === canal && re.test(m.Nom));
      if (hits.length > 1) flous.push(`${etape} / ${canal} -> ${hits.map(h => h.Nom).join(' + ')}`);
    }
  }
  assert.deepStrictEqual(flous, [], 'motifs ambigus :\n      ' + flous.join('\n      '));
});

t('les dossiers de demo tombent sur une etape connue', () => {
  const demos = snapshot.LOCATIONS.filter(l => String(l.id).startsWith('demo-loc-'));
  const sans = demos.map(l => R.versV15(l, snapshot.LOCATIONS, aujourdHui))
    .filter(e => !MODELE_PAR_ETAPE[e]);
  /* Etapes sans message client, donc volontairement hors table. Trois sont internes
   * depuis toujours : etiquette (Jay), livraison (scan transporteur), reception
   * (Lumecav), plus l'etat de sortie Annulee.
   *
   * « 4. Carton a preparer » les a REJOINTES avec le document V15 : l'ancien
   * « Email 4 - Carton en preparation » et son SMS n'y figurent plus, leurs numeros
   * sont repris par le rappel de fin de location. Le client n'est donc plus prevenu
   * pendant la preparation. A confirmer avec Gauthier : voulu, ou oubli ? */
  assert.deepStrictEqual(sans.sort(), ['10. Réception', '3. Étiquette à créer',
    '4. Carton à préparer', '5. Livraison', 'Annulée'].sort());
});

console.log(`\n${ok}/5 verifications passees`);
