/* Retours de Gauthier du 09/09 sur les modeles de messages.
 *
 * MAIL 8 devient le mail de CLOTURE dans tous les cas, pas seulement quand la caution
 * est rendue en entier. Sa boucle, telle qu'il l'a ecrite :
 *   retour OK       -> MAIL 7 -> remboursement integral -> MAIL 8 + facture
 *   retour + retenue-> MAIL 9 (detail/recalcul) -> reglement -> solde -> MAIL 8 + facture
 * D'ou un objet qui ne parle plus de facture mais de dossier finalise, et un corps qui
 * porte les deux montants au lieu du seul montant restitue.
 *
 * MAIL 9 recoit l'etat des lieux en piece jointe (message du 09/09 : le fichier part
 * « au mail 7 dans le cas d'un etat des lieux ok ou au mail 9 dans le cas de dommages
 * constates »). Seul le champ Declencheur est ecrit ici, qui est l'endroit ou ce projet
 * note ce genre de consigne : le fichier lui-meme n'existe pas encore, la vraie mecanique
 * est PIECES_JOINTES dans sender.js et elle attend le generateur d'etat des lieux.
 *
 * Deux ecarts assumes avec son message, tous deux signales :
 *   - saut de ligne apres « Bonjour {{prenom}}, ». Son copier-coller n'en a pas, mais
 *     tous les autres mails en ont un et c'est LUI qui a fait corriger ce defaut le 08/09
 *     sur Email 5, 0, 2bis et 2ter. Un collage qui perd une ligne vide est plus probable
 *     qu'un revirement de mise en page.
 *   - apostrophes droites, comme le reste de la base. Son texte porte une apostrophe
 *     typographique dans « L'equipe » ; la recopier melangerait deux styles dans un
 *     meme corpus pour rien.
 *
 * Meme discipline que patch-modeles-20260908.js : chaque correction verifie qu'elle
 * reconnait l'etat de depart et s'arrete sinon, et l'ecriture va dans les DEUX endroits,
 * Airtable et docs/sources/modeles-v15.json, sans quoi un futur seed-modeles-v15.js
 * --apply reecraserait tout.
 *
 * Usage :
 *   node patch-modeles-20260909.js            simulation, n'ecrit rien
 *   node patch-modeles-20260909.js --apply    ecrit dans Airtable et dans le json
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
const AP = String.fromCharCode(39); // apostrophe droite, celle de toute la base

const TEXTE_MAIL_8 = [
  'Bonjour {{prenom}},',
  '',
  'Votre dossier de location est maintenant finalisé.',
  '',
  'Montant retenu sur votre caution : {{montant_retenu}} €',
  'Montant restitué : {{montant_restant}} €',
  '',
  'Votre facture finale est jointe à cet email.',
  '',
  'Merci encore pour votre confiance,',
  '',
  'L' + AP + 'équipe Exoboost',
].join(NL);

/* `attendu` est le garde-fou : le fragment qui doit exister AVANT. S'il a disparu, la
 * base a bouge depuis, et ce script refuse plutot que d'ecrire par-dessus. `champs` dit
 * quoi ecrire cote Airtable, `json` la meme chose cote fichier source. */
const CORRECTIONS = [
  {
    id: 'rec2dGajvbUghSn0m',
    nom: 'Email 8 - Caution remboursée',
    cle: { etape: '11. Caution à rembourser', canal: 'Email', numero: '8' },
    attendu: { Texte: 'Votre caution de {{montant_restant}} € vient d' + AP + 'être restituée' },
    champs: { Objet: 'Votre location Hypershell est finalisée', Texte: TEXTE_MAIL_8 },
    json: { objet: 'Votre location Hypershell est finalisée', texte: TEXTE_MAIL_8 },
    // Le Nom ne bouge pas, meme s'il dit encore « Caution remboursée » alors que le mail
    // sert maintenant aux deux branches. C'est la CLE de PIECES_JOINTES (sender.js) et
    // du champ Modèle des COMMUNICATIONS deja en file : le renommer les delierait.
  },
  {
    id: 'reciShCCjR6MpO4Jk',
    nom: 'Email 9 - Retenu sur caution',
    cle: { etape: '12. Retenue à valider', canal: 'Email', numero: '9' },
    attendu: { 'Déclencheur': '' },
    champs: { 'Déclencheur': 'Pièces jointes : état des lieux retour' },
    json: { pieces: 'état des lieux retour' },
  },
];

const NOTES_PATCH = [
  'Email 8 : objet et texte remplaces, devient le mail de cloture des deux branches, '
    + 'porte {{montant_retenu}} et {{montant_restant}} (Gauthier 09/09)',
  'Email 9 : Declencheur « Pieces jointes : etat des lieux retour » ajoute (Gauthier 09/09)',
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

    // Deja fait ? On le dit et on passe, sans compter ca comme une erreur : relancer le
    // script doit etre sans effet, pas bruyant.
    const deja = Object.entries(c.champs).every(([k, v]) => String(champs[k] || '') === v);
    if (deja) { console.log(`  = ${c.nom} : deja a jour, rien a faire`); continue; }

    const reconnu = Object.entries(c.attendu)
      .every(([k, frag]) => frag === '' ? !String(champs[k] || '').trim() : String(champs[k] || '').includes(frag));
    if (!reconnu) {
      console.log(`  ! ${c.nom} : ETAT DE DEPART INATTENDU, on ne touche pas`);
      for (const [k, frag] of Object.entries(c.attendu)) {
        console.log(`      ${k} attendait ${JSON.stringify(frag)}, trouve ${JSON.stringify(String(champs[k] || '').slice(0, 90))}`);
      }
      process.exitCode = 1;
      continue;
    }

    const dansJson = source.messages.find(
      (m) => m.etape === c.cle.etape && m.canal === c.cle.canal && m.numero === c.cle.numero);
    if (!dansJson) throw new Error(`${c.nom} : introuvable dans ${path.basename(JSON_SOURCE)}`);

    console.log(NL + '--- ' + c.nom);
    for (const [k, v] of Object.entries(c.champs)) {
      console.log(`  ${k}`);
      console.log('    avant : ' + JSON.stringify(String(champs[k] || '')));
      console.log('    apres : ' + JSON.stringify(v));
    }
    aEcrire.push({ c, dansJson });
  }

  if (!aEcrire.length) { console.log(NL + 'Rien a ecrire.'); return; }
  if (!APPLY) {
    console.log(NL + aEcrire.length + ' modele(s) a corriger. Relancer avec --apply pour ecrire.');
    return;
  }

  for (const { c, dansJson } of aEcrire) {
    await patchAirtable(c.id, c.champs);
    Object.assign(dansJson, c.json);
    console.log('  ecrit ' + c.nom);
  }

  source.patchesManuelles = [...(source.patchesManuelles || []), ...NOTES_PATCH];
  fs.writeFileSync(JSON_SOURCE, JSON.stringify(source, null, 2) + NL);
  console.log(NL + aEcrire.length + ' modele(s) corrige(s) dans Airtable et dans ' + path.basename(JSON_SOURCE) + '.');
})().catch((e) => { console.error('ECHEC : ' + e.message); process.exit(1); });
