/* Ajoute le champ « Modèle » a COMMUNICATIONS.
 *
 * Pourquoi : rien ne relie un message en file au modele dont il sort. scheduler.js le
 * dit deja en clair ligne 78, « COMMUNICATIONS n'a pas de champ dedie », et contourne en
 * fourrant la cle de deduplication dans le Titre. Mais le Titre n'est PAS fiable comme
 * cle de modele, il est ecrit a trois endroits et vaut trois choses differentes :
 *
 *   server.js (planificateur)  « [auto arrivee] Email 3 - Exo arrivé + guides - 1012 »
 *   app.js (cloture)           l'OBJET du mail, champs de fusion deja remplis
 *   app.js (composeur)         l'objet saisi, ou a defaut « <Nom du modele> - <ref> »
 *
 * Deux cas sur trois ne portent donc pas le nom du modele, et le premier ne le porte
 * qu'en sous-chaine. Impossible d'en deduire quelles pieces jointes accompagnent un
 * message. D'ou ce champ, ecrit a la creation par les trois chemins.
 *
 * singleLineText et pas un lien vers MODELES MESSAGES : un lien casserait si un modele
 * est supprime puis recree (ce que fait seed-modeles-v15.js), et on perdrait l'info sur
 * les messages deja partis. Le nom en texte survit a tout, et c'est une trace, pas une
 * relation a maintenir.
 *
 * Usage :
 *   node add-champ-modele.js            simulation
 *   node add-champ-modele.js --apply    cree le champ
 */
'use strict';
require('dotenv').config({ quiet: true });

const APPLY = process.argv.includes('--apply');
const BASE = process.env.AIRTABLE_BASE_ID;
const CLE = process.env.AIRTABLE_API_KEY;
const CHAMP = {
  name: 'Modèle',
  type: 'singleLineText',
  description: 'Nom du modele de MODELES MESSAGES dont ce message est issu. Sert a savoir quelles pieces jointes l\'accompagnent. Vide pour un message ecrit a la main.',
};

(async () => {
  if (!BASE || !CLE) throw new Error('AIRTABLE_BASE_ID / AIRTABLE_API_KEY manquants dans .env');
  const entetes = { Authorization: `Bearer ${CLE}`, 'Content-Type': 'application/json' };

  const meta = await (await fetch(`https://api.airtable.com/v0/meta/bases/${BASE}/tables`, { headers: entetes })).json();
  if (!meta.tables) throw new Error('Lecture du schema : ' + JSON.stringify(meta).slice(0, 300));
  const table = meta.tables.find((t) => t.name === 'COMMUNICATIONS');
  if (!table) throw new Error('Table COMMUNICATIONS introuvable');

  if (table.fields.some((f) => f.name === CHAMP.name)) {
    console.log(`Le champ « ${CHAMP.name} » existe deja, rien a faire.`);
    return;
  }

  console.log(`Table ${table.name} (${table.id})`);
  console.log(`  a creer : « ${CHAMP.name} » (${CHAMP.type})`);

  if (!APPLY) { console.log('\nRelancer avec --apply pour creer le champ.'); return; }

  const r = await fetch(`https://api.airtable.com/v0/meta/bases/${BASE}/tables/${table.id}/fields`, {
    method: 'POST', headers: entetes, body: JSON.stringify(CHAMP),
  });
  if (!r.ok) throw new Error(`Airtable ${r.status} : ${(await r.text()).slice(0, 300)}`);
  console.log(`\nChamp « ${CHAMP.name} » cree.`);
})().catch((e) => { console.error('ECHEC : ' + e.message); process.exit(1); });
