/* Email 0 - Relance, objet du mail (envoi test du 15/09).
 *
 * L'objet disait « Finalisez votre commande pour tester l'hypershell {{modele}} ». La
 * colonne Modèle d'ABANDONS vaut « Hypershell X Go » (verifie sur la seule ligne reelle,
 * source eligibility-check), le client aurait donc lu « tester l'hypershell Hypershell X
 * Go ». Nouvelle formulation : celle que Gauthier a validee pour SMS 0 le 11/09, « tester
 * votre {{modele}} ».
 *
 * Meme discipline que patch-modeles-20260911.js, sur le champ Objet au lieu de Texte :
 * transformation chirurgicale verifiee AVANT ecriture, dans Airtable ET dans
 * docs/sources/modeles-v15.json.
 *
 * Usage :
 *   node patch-modeles-20260915.js            simulation, n'ecrit rien
 *   node patch-modeles-20260915.js --apply    ecrit dans Airtable et dans le json
 */
'use strict';
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const BASE = process.env.AIRTABLE_BASE_ID;
const CLE = process.env.AIRTABLE_API_KEY;
const JSON_SOURCE = path.join(__dirname, 'docs', 'sources', 'modeles-v15.json');
const TABLE = encodeURIComponent('MODELES MESSAGES');

const CORRECTIONS = [
  {
    id: 'recod2SKcQukfpjil',
    nom: 'Email 0 - Relance',
    cle: { etape: '0. Relance abandon', canal: 'Email', numero: '0' },
    attendu: "tester l'hypershell {{modele}}",
    transforme: (t) => t.replace("tester l'hypershell {{modele}}", 'tester votre {{modele}}'),
  },
];

const NOTES_PATCH = [
  "Email 0 : objet « tester l'hypershell {{modele}} » -> « tester votre {{modele}} », "
  + "ABANDONS.Modèle vaut deja « Hypershell X Go » (envoi test 15/09)",
];

(async () => {
  if (!BASE || !CLE) throw new Error('AIRTABLE_BASE_ID / AIRTABLE_API_KEY manquants dans .env');

  const distant = await (await fetch(`https://api.airtable.com/v0/${BASE}/${TABLE}`, {
    headers: { Authorization: `Bearer ${CLE}` },
  })).json();
  if (!distant.records) throw new Error('Lecture MODELES MESSAGES : ' + JSON.stringify(distant).slice(0, 300));
  const parId = Object.fromEntries(distant.records.map((r) => [r.id, r.fields]));

  const source = JSON.parse(fs.readFileSync(JSON_SOURCE, 'utf8'));
  const aEcrire = [];

  for (const c of CORRECTIONS) {
    const champs = parId[c.id];
    if (!champs) throw new Error(`${c.nom} : id ${c.id} absent de MODELES MESSAGES`);
    const avant = String(champs['Objet'] || '');

    if (!avant.includes(c.attendu)) {
      const deja = c.transforme(avant) === avant;
      console.log(`  = ${c.nom} : ${deja ? 'deja corrige, rien a faire' : 'OBJET INATTENDU, on ne touche pas'}`);
      if (!deja) process.exitCode = 1;
      continue;
    }

    const apres = c.transforme(avant);
    const dansJson = source.messages.find((m) => m.etape === c.cle.etape && m.canal === c.cle.canal && m.numero === c.cle.numero);
    if (!dansJson) throw new Error(`${c.nom} : introuvable dans ${path.basename(JSON_SOURCE)}`);
    if (dansJson.objet !== avant) {
      throw new Error(`${c.nom} : le json et Airtable divergent deja, corriger a la main avant de relancer`);
    }

    console.log('\n--- ' + c.nom);
    console.log('  avant : ' + JSON.stringify(avant));
    console.log('  apres : ' + JSON.stringify(apres));
    aEcrire.push({ c, apres, dansJson });
  }

  if (!aEcrire.length) { console.log('\nRien a ecrire.'); return; }
  if (!APPLY) { console.log(`\n${aEcrire.length} objet(s) a corriger. Relancer avec --apply pour ecrire.`); return; }

  for (const { c, apres, dansJson } of aEcrire) {
    const r = await fetch(`https://api.airtable.com/v0/${BASE}/${TABLE}/${c.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${CLE}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { Objet: apres } }),
    });
    if (!r.ok) throw new Error(`Airtable ${r.status} sur ${c.id} : ${(await r.text()).slice(0, 300)}`);
    dansJson.objet = apres;
    console.log('  ecrit ' + c.nom);
  }

  source.patchesManuelles = [...(source.patchesManuelles || []), ...NOTES_PATCH];
  fs.writeFileSync(JSON_SOURCE, JSON.stringify(source, null, 2) + '\n');
  console.log(`\n${aEcrire.length} objet(s) corrige(s) dans Airtable et dans ${path.basename(JSON_SOURCE)}.`);
})().catch((e) => { console.error('ECHEC : ' + e.message); process.exit(1); });
