/* Remplace les modeles Email et SMS de MODELES MESSAGES par ceux du document V15.
 *
 * Gauthier, 02/09 : « voici la liste des mails et des SMS a injecter au propre, en
 * remplacement de ceux qui actuellement, qui ne correspondent plus. »
 *
 * REMPLACEMENT, pas ajout. Les numeros changent (« numero a changer dans le CRM »,
 * ecrit trois fois dans le document) et plusieurs numeros sont reattribues a un autre
 * message : l'ancien SMS 3 etait « Carton en preparation » a l'etape 4, le nouveau
 * SMS 3 est « rappel » a l'etape 7. Garder les deux donnerait deux SMS 3 dans la
 * liste deroulante. Les anciens Email et SMS sont donc supprimes, puis les 18 nouveaux
 * crees. WhatsApp n'est PAS touche : le document ne parle que d'Email et de SMS.
 *
 * Source : docs/sources/modeles-v15.json, produit par extract-modeles-v15.js a partir
 * du .docx. Aucun texte n'est retape ici, c'est la seule facon de ne pas introduire de
 * faute dans un message qui part chez un client.
 *
 * Usage :
 *   node seed-modeles-v15.js            simulation, n'ecrit rien
 *   node seed-modeles-v15.js --apply    ecrit dans Airtable
 *
 * FAIRE TOURNER `node backup-airtable.js` AVANT --apply. La suppression est definitive.
 */
'use strict';
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const APPLY = process.argv.includes('--apply');
const h = { Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };
const TABLE = 'MODELES MESSAGES';
const BASE_URL = `https://api.airtable.com/v0/${B}/${encodeURIComponent(TABLE)}`;

/* Les fiches et la regle de nommage vivent dans modeles-v15.js : build-review.js --v15
 * injecte exactement les memes dans l'apercu html, et deux copies de la meme regle
 * finissent toujours par diverger. */
const modeles = require('./modeles-v15');
const src = modeles.src;
const nouveaux = modeles.records;

async function at(url, options = {}) {
  const r = await fetch(url, { ...options, headers: h });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
}

async function listAll() {
  const out = [];
  let offset;
  do {
    const u = new URL(BASE_URL);
    u.searchParams.set('pageSize', '100');
    if (offset) u.searchParams.set('offset', offset);
    const p = await at(u.toString());
    out.push(...p.records.map(r => ({ id: r.id, ...r.fields })));
    offset = p.offset;
  } while (offset);
  return out;
}

(async () => {
  if (!K || !B) { console.error('AIRTABLE_API_KEY et AIRTABLE_BASE_ID manquants dans .env'); process.exit(1); }

  const actuels = await listAll();
  const aSupprimer = actuels.filter(r => r['Canal'] === 'Email' || r['Canal'] === 'SMS');
  const intacts = actuels.filter(r => r['Canal'] !== 'Email' && r['Canal'] !== 'SMS');

  console.log(`Table ${TABLE} : ${actuels.length} fiche(s)`);
  console.log(`  a supprimer (Email + SMS) : ${aSupprimer.length}`);
  console.log(`  intactes (autres canaux)  : ${intacts.length}`);
  console.log(`  a creer (document V15)    : ${nouveaux.length}\n`);

  console.log('--- SUPPRESSION ---');
  for (const r of aSupprimer.sort((a, b) => String(a['Nom']).localeCompare(String(b['Nom'])))) {
    console.log('  - ' + r['Nom']);
  }
  console.log('\n--- CREATION ---');
  for (const r of nouveaux) {
    console.log(`  + ${r.Nom.padEnd(42)} ${r['Étape process']}`);
    if (!r.Objet && r.Canal === 'Email') console.log('      ! aucun objet dans le document');
  }

  if (src.variablesSansSource.length) {
    console.log('\n--- VARIABLES SANS SOURCE (restent visibles entre accolades) ---');
    for (const v of src.variablesSansSource) console.log('  ! {{' + v + '}}');
  }

  /* Les noms cites en dur ailleurs dans le code. Si l'un d'eux disparait de la table,
   * le code qui l'appelle ne trouve plus rien et se tait : le planificateur saute le
   * modele inconnu avec un simple avertissement console. Il faut le voir AVANT. */
  const REFERENCES = [
    ['public/scheduler.js', 'Email 4 - Rappel'],
    ['public/scheduler.js', 'SMS 3 - Rappel'],
    ['public/scheduler.js', 'WhatsApp 5 - Rappel fin de location'],
    ['public/scheduler.js', 'SMS 4 - Retard'],
    ['public/scheduler.js', 'Email 5 - Retard'],
    ['public/scheduler.js', 'SMS 1 - Confirmation'],
    ['public/scheduler.js', 'Email 1 - Confirmation'],
    ['public/scheduler.js', 'Email 2ter - Relance J+3'],
    /* Ajoutes le 04/09 avec les deux nouvelles regles de Gauthier : l'arrivee au point
     * relais (etape 6) et la demande d'avis a J+10 ouvres apres le remboursement. */
    ['public/scheduler.js', 'Email 3 - Exo arrivé + guides'],
    ['public/scheduler.js', 'SMS 2 - Arrivée'],
    ['public/scheduler.js', 'SMS 2bis - Arrivée sans signature'],
    ['public/scheduler.js', 'Email 10 - Avis, prévu'],
    ['public/app.js', 'Email 7 - OK + retour caution 7j'],
    ['public/app.js', 'Email 10 - Avis, prévu'],
  ];
  const apres = new Set([...intacts.map(r => r['Nom']), ...nouveaux.map(r => r.Nom)]);
  const casses = REFERENCES.filter(([, nom]) => !apres.has(nom));
  if (casses.length) {
    console.log('\n--- REFERENCES CASSEES PAR CE REMPLACEMENT ---');
    for (const [f, nom] of casses) console.log(`  ! ${f} appelle « ${nom} », qui n'existera plus`);
    console.log('  Ces fichiers doivent etre corriges DANS LE MEME PASSAGE, sinon le');
    console.log('  moteur de relances saute le modele introuvable sans rien dire.');
  }

  if (!APPLY) {
    console.log('\nSimulation. Rien n\'a ete ecrit. Relancer avec --apply, apres backup-airtable.js.');
    return;
  }
  if (casses.length) {
    console.error('\nRefus : ' + casses.length + ' reference(s) cassee(s). Corriger le code d\'abord.');
    process.exit(1);
  }

  for (let i = 0; i < aSupprimer.length; i += 10) {
    const lot = aSupprimer.slice(i, i + 10);
    const u = new URL(BASE_URL);
    for (const r of lot) u.searchParams.append('records[]', r.id);
    await at(u.toString(), { method: 'DELETE' });
  }
  console.log(`${aSupprimer.length} fiche(s) supprimee(s).`);

  for (let i = 0; i < nouveaux.length; i += 10) {
    await at(BASE_URL, {
      method: 'POST',
      body: JSON.stringify({ records: nouveaux.slice(i, i + 10).map(fields => ({ fields })), typecast: true }),
    });
  }
  console.log(`${nouveaux.length} fiche(s) creee(s).`);
})().catch(e => { console.error(e.message); process.exit(1); });
