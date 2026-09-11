/* Retour de Gauthier du 11/09 sur SMS 0 - Relance.
 *
 * Il a remarque que SMS 0 embarque {{lien_checkout}} et que ca a de bonnes chances de le
 * faire basculer a 2 segments plutot qu'1 (voir [[project-crm-sms-gsm-variables]] :
 * mesure le 08/09 a 158/160 caracteres UNE FOIS {{lien_checkout}} rempli, deja au bord
 * avant meme un lien plus long que le test). Il demande de retirer le lien et de garder
 * exactement : « Finalisez votre commande pour tester votre {{modele}} - L'equipe
 * Exoboost ».
 *
 * Meme discipline que patch-modeles-20260908.js : une transformation chirurgicale sur le
 * texte existant, pas un texte retape a la main (risque d'apostrophe/accent hors GSM-7),
 * verifiee AVANT ecriture, ecrite dans Airtable ET dans docs/sources/modeles-v15.json.
 *
 * Usage :
 *   node patch-modeles-20260911.js            simulation, n'ecrit rien
 *   node patch-modeles-20260911.js --apply    ecrit dans Airtable et dans le json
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
    id: 'recBxGRTiQfDBbQwx',
    nom: 'SMS 0 - Relance',
    cle: { etape: '0. Relance abandon', canal: 'SMS', numero: '0' },
    attendu: " : {{lien_checkout}} - L'equipe Exoboost",
    transforme: (t) => t.replace(" : {{lien_checkout}} - L'equipe Exoboost", " - L'equipe Exoboost"),
  },
];

const NOTES_PATCH = [
  "SMS 0 : {{lien_checkout}} retire, deja au bord du segment (158/160) et un risque de "
  + 'partir a 2 SMS (Gauthier 11/09)',
];

async function patchAirtable(id, champs) {
  const r = await fetch(`https://api.airtable.com/v0/${BASE}/${TABLE}/${id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${CLE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: champs }),
  });
  if (!r.ok) throw new Error(`Airtable ${r.status} sur ${id} : ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

(async () => {
  if (!BASE || !CLE) throw new Error('AIRTABLE_BASE_ID / AIRTABLE_API_KEY manquants dans .env');

  const rep = await fetch(`https://api.airtable.com/v0/${BASE}/${TABLE}`, {
    headers: { Authorization: `Bearer ${CLE}` },
  });
  const distant = await rep.json();
  if (!distant.records) throw new Error('Lecture MODELES MESSAGES : ' + JSON.stringify(distant).slice(0, 300));
  const parId = Object.fromEntries(distant.records.map((r) => [r.id, r.fields]));

  const source = JSON.parse(fs.readFileSync(JSON_SOURCE, 'utf8'));
  const aEcrire = [];

  for (const c of CORRECTIONS) {
    const champs = parId[c.id];
    if (!champs) throw new Error(`${c.nom} : id ${c.id} absent de MODELES MESSAGES`);
    const avant = String(champs['Texte'] || '');

    if (!avant.includes(c.attendu)) {
      const deja = c.transforme(avant) === avant;
      console.log(`  = ${c.nom} : ${deja ? 'deja corrige, rien a faire' : 'TEXTE INATTENDU, on ne touche pas'}`);
      if (!deja) process.exitCode = 1;
      continue;
    }

    const apres = c.transforme(avant);
    const dansJson = source.messages.find((m) => m.etape === c.cle.etape && m.canal === c.cle.canal && m.numero === c.cle.numero);
    if (!dansJson) throw new Error(`${c.nom} : introuvable dans ${path.basename(JSON_SOURCE)}`);
    if (dansJson.texte !== avant) {
      throw new Error(`${c.nom} : le json et Airtable divergent deja, corriger a la main avant de relancer`);
    }

    console.log('\n--- ' + c.nom);
    console.log('  avant : ' + JSON.stringify(avant));
    console.log('  apres : ' + JSON.stringify(apres));
    aEcrire.push({ c, apres, dansJson });
  }

  if (!aEcrire.length) { console.log('\nRien a ecrire.'); return; }

  if (!APPLY) {
    console.log(`\n${aEcrire.length} modele(s) a corriger. Relancer avec --apply pour ecrire.`);
    return;
  }

  for (const { c, apres, dansJson } of aEcrire) {
    await patchAirtable(c.id, { Texte: apres });
    dansJson.texte = apres;
    console.log('  ecrit ' + c.nom);
  }

  source.patchesManuelles = [...(source.patchesManuelles || []), ...NOTES_PATCH];
  fs.writeFileSync(JSON_SOURCE, JSON.stringify(source, null, 2) + '\n');
  console.log(`\n${aEcrire.length} modele(s) corrige(s) dans Airtable et dans ${path.basename(JSON_SOURCE)}.`);
})().catch((e) => { console.error('ECHEC : ' + e.message); process.exit(1); });
