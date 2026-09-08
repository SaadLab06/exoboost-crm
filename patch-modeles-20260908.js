/* Retours de Gauthier du 08/09 sur les modeles de messages.
 *
 * Quatre corrections demandees mot pour mot dans son message, plus trois de suite
 * (08/09, deuxieme passage) : Email 0, Email 2bis et Email 2ter portent le MEME defaut
 * que Email 5 (un seul saut de ligne entre les paragraphes), repere en relisant tous les
 * modeles apres son retour sur Email 5. Il a dit oui a leur ajout.
 *   SMS 1     : couper « A tres vite, l'equipe Exoboost » a la fin.
 *   SMS 2bis  : retirer le lien de signature, « c'est trop long ».
 *   Email 7   : retirer « PJ : etat des lieux » (« c'est ma faute ») et aerer la
 *               signature, d'apres le texte cible qu'il a colle.
 *   Email 5, Email 0, Email 2bis, Email 2ter : sauts de ligne entre paragraphes,
 *               meme transformation, factorisee dans `aererParagraphes`.
 *
 * Pourquoi des transformations chirurgicales et pas du texte retape : les modeles
 * melangent apostrophes droites et typographiques et des accents hors GSM-7. Retaper
 * une phrase, c'est risquer de changer un caractere invisible qui fait basculer un SMS
 * en UCS-2 (donc doubler la facture) ou casser un mot dans un mail client. Chaque
 * transformation verifie d'abord qu'elle reconnait le texte de depart et s'arrete
 * sinon : si la base a deja bouge, ce script refuse plutot que d'ecrire a l'aveugle.
 *
 * Ecrit DEUX endroits, volontairement :
 *   - Airtable MODELES MESSAGES, par id d'enregistrement (pas de suppression, les
 *     COMMUNICATIONS deja en file gardent leur lien) ;
 *   - docs/sources/modeles-v15.json, la source des re-seeds, + patchesManuelles.
 *     Sans ca, un futur `node seed-modeles-v15.js --apply` reecraserait les 4 textes.
 *
 * Usage :
 *   node patch-modeles-20260908.js            simulation, n'ecrit rien
 *   node patch-modeles-20260908.js --apply    ecrit dans Airtable et dans le json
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

const NL = String.fromCharCode(10);

/* Un saut ISOLE devient un paragraphe. Un double saut deja present ne doit pas doubler
 * encore : d'ou les deux gardes, rien avant et rien apres. Partagee par Email 5, Email 0,
 * Email 2bis et Email 2ter : meme defaut, meme correction. */
const aererParagraphes = (t) => t.replace(/(?<!\n)\n(?!\n)/g, NL + NL);

/* Chaque correction : ou la trouver dans le json (etape + canal + numero), son id
 * Airtable, et la transformation. `attendu` est le fragment qui doit exister avant :
 * c'est le garde-fou. */
const CORRECTIONS = [
  {
    id: 'recP4xhdlEFGb4itX',
    nom: 'SMS 1 - Confirmation',
    cle: { etape: '1. Payée', canal: 'SMS', numero: '1' },
    attendu: " mail. A très vite, l'équipe Exoboost",
    transforme: (t) => t.replace(" mail. A très vite, l'équipe Exoboost", ' mail !'),
  },
  {
    id: 'receULQdzomWVPgiT',
    nom: 'SMS 2bis - Arrivée sans signature',
    cle: { etape: '6. En location', canal: 'SMS', numero: '2bis' },
    attendu: ' : {{lien_signature}}',
    transforme: (t) => t.replace(' : {{lien_signature}}', ''),
  },
  {
    id: 'recbokw2Lld8lgPpY',
    nom: 'Email 7 - OK + retour caution 7j',
    cle: { etape: '11. Caution à rembourser', canal: 'Email', numero: '7' },
    attendu: NL + NL + 'PJ : état des lieux',
    transforme: (t) => t
      .replace(NL + NL + 'PJ : état des lieux', '')
      .replace(',' + NL + "L'équipe Exoboost", ',' + NL + NL + "L'équipe Exoboost"),
  },
  {
    id: 'recv2b3oiW2fucmKA',
    nom: 'Email 5 - Retard',
    cle: { etape: '8. En retard', canal: 'Email', numero: '5' },
    attendu: 'son retour.' + NL + 'Si vous',
    transforme: aererParagraphes,
  },
  {
    id: 'recod2SKcQukfpjil',
    nom: 'Email 0 - Relance',
    cle: { etape: '0. Relance abandon', canal: 'Email', numero: '0' },
    attendu: 'finalisée.' + NL + 'Si vous',
    transforme: aererParagraphes,
  },
  {
    id: 'recwGgvd5CTSE9BuW',
    nom: 'Email 2bis - Relance J+1',
    cle: { etape: '2. Contrat', canal: 'Email', numero: '2bis' },
    attendu: 'signé.' + NL + "Pas d'inquiétude",
    transforme: aererParagraphes,
  },
  {
    id: 'recXv1OYP1HNtAeNF',
    nom: 'Email 2ter - Relance J+3',
    cle: { etape: '2. Contrat', canal: 'Email', numero: '2ter' },
    attendu: '{{prenom}},' + NL + 'Votre contrat attend',
    transforme: aererParagraphes,
  },
];

const NOTES_PATCH = [
  "SMS 1 : fin « A tres vite, l'equipe Exoboost » coupee (Gauthier 08/09)",
  'SMS 2bis : {{lien_signature}} retire, message trop long (Gauthier 08/09)',
  'Email 7 : « PJ : etat des lieux » retire + signature aeree (Gauthier 08/09)',
  'Email 5 : sauts de ligne entre paragraphes (Gauthier 08/09)',
  'Email 0, Email 2bis, Email 2ter : meme correction que Email 5, sauts de ligne (Gauthier 08/09, deuxieme passage)',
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

  // Lire l'etat reel d'Airtable, pas une copie locale.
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

    console.log(NL + '--- ' + c.nom);
    console.log('  avant : ' + JSON.stringify(avant));
    console.log('  apres : ' + JSON.stringify(apres));
    aEcrire.push({ c, apres, dansJson });
  }

  if (!aEcrire.length) { console.log(NL + 'Rien a ecrire.'); return; }

  if (!APPLY) {
    console.log(NL + aEcrire.length + ' modele(s) a corriger. Relancer avec --apply pour ecrire.');
    return;
  }

  for (const { c, apres, dansJson } of aEcrire) {
    await patchAirtable(c.id, { Texte: apres });
    dansJson.texte = apres;
    console.log('  ecrit ' + c.nom);
  }

  source.patchesManuelles = [...(source.patchesManuelles || []), ...NOTES_PATCH];
  fs.writeFileSync(JSON_SOURCE, JSON.stringify(source, null, 2) + NL);
  console.log(NL + aEcrire.length + ' modele(s) corrige(s) dans Airtable et dans ' + path.basename(JSON_SOURCE) + '.');
})().catch((e) => { console.error('ECHEC : ' + e.message); process.exit(1); });
