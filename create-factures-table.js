/* Cree la table FACTURES : le registre des factures emises.
 *
 * Une table et pas un champ sur LOCATIONS, pour une raison legale : la numerotation des
 * factures doit etre CHRONOLOGIQUE et SANS TROU. Cela suppose un registre ou chaque
 * numero emis existe en propre, y compris pour une facture annulee (qui reste dans la
 * suite et se corrige par un avoir, jamais par une suppression). Un champ sur la location
 * ne saurait pas repondre a « quel est le dernier rang de 2026 ».
 *
 * `Rang` est stocke a part du `Numéro` bien qu'il en fasse partie : c'est sur lui que se
 * calcule le suivant, et le lire depuis une chaine formatee (« FA-2026-0007 ») casserait
 * le jour ou le prefixe change.
 *
 * RIEN N'EST FACTURABLE tant que le regime de TVA d'Exoboost n'est pas tranche (voir le
 * long commentaire en tete de facture.js et les variables FACTURE_* du .env). Ce script
 * prepare le registre, il ne rend pas la facturation active.
 *
 * Usage : node create-factures-table.js [--apply]   (sans --apply : affiche le plan)
 */
'use strict';
require('dotenv').config({ quiet: true });

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const APPLY = process.argv.includes('--apply');
const h = { Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };

const dateHeure = {
  type: 'dateTime',
  options: { dateFormat: { name: 'european' }, timeFormat: { name: '24hour' }, timeZone: 'Europe/Paris' },
};

const TABLE = {
  name: 'FACTURES',
  description: "Registre des factures emises. Numerotation chronologique et sans trou : "
    + "une facture annulee reste dans la suite et se corrige par un avoir. Le rendu du "
    + "document vit dans facture.js, les parametres fiscaux dans les variables FACTURE_* .",
  fields: [
    { name: 'Numéro', type: 'singleLineText',
      description: 'Numero complet, ex. FA-2026-0007. Champ principal.' },
    { name: 'Année', type: 'number', options: { precision: 0 },
      description: 'Millesime de la suite. Le rang repart a 1 chaque annee.' },
    { name: 'Rang', type: 'number', options: { precision: 0 },
      description: 'Position dans la suite de l annee. Sert au calcul du numero suivant.' },
    { name: 'Date', ...dateHeure },
    { name: 'Total TTC', type: 'number', options: { precision: 2 } },
    { name: 'Statut', type: 'singleSelect',
      options: { choices: [{ name: 'Émise' }, { name: 'Annulée par avoir' }] },
      description: 'Une facture ne se supprime pas : elle s annule par un avoir.' },
    { name: 'PDF', type: 'multipleAttachments', description: 'Le document tel qu il a ete remis au client.' },
  ],
};

const LIENS = [
  { name: 'Location', cible: 'LOCATIONS', description: 'Le dossier facture.' },
];

(async () => {
  const r = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, { headers: h });
  const schema = await r.json();
  if (!r.ok) throw new Error(`schema ${r.status}: ${JSON.stringify(schema)}`);

  const existante = schema.tables.find(t => t.name === TABLE.name);
  const manquants = LIENS.filter(l => !schema.tables.some(t => t.name === l.cible));
  if (manquants.length) throw new Error(`tables cibles absentes : ${manquants.map(l => l.cible).join(', ')}`);

  if (existante) {
    const presents = new Set(existante.fields.map(f => f.name));
    const aAjouter = [...TABLE.fields, ...LIENS].filter(f => !presents.has(f.name));
    console.log(`= ${TABLE.name} existe deja (${existante.fields.length} champs).`);
    if (!aAjouter.length) { console.log('  Rien a ajouter.'); return; }
    console.log(`  Champs manquants : ${aAjouter.map(f => f.name).join(', ')}`);
    console.log('  Ce script ne modifie pas une table existante : ajouter a la main ou ecrire un patch dedie.');
    return;
  }

  const plan = [...TABLE.fields, ...LIENS.map(l => ({ ...l, type: `multipleRecordLinks -> ${l.cible}` }))];
  if (!APPLY) {
    console.log(`+ ${TABLE.name} [${plan.length} champs] (simulation, rien n'est ecrit)`);
    plan.forEach(f => console.log(`    ${f.name.padEnd(20)} [${f.type}]`));
    console.log('\nRelancer avec --apply pour creer.');
    return;
  }

  const res = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, {
    method: 'POST', headers: h, body: JSON.stringify(TABLE),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`creation ${res.status}: ${JSON.stringify(body)}`);
  console.log(`+ ${TABLE.name} creee, id ${body.id}, ${TABLE.fields.length} champs.`);

  for (const l of LIENS) {
    const cible = schema.tables.find(t => t.name === l.cible);
    const fr = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables/${body.id}/fields`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({
        name: l.name, type: 'multipleRecordLinks', description: l.description,
        options: { linkedTableId: cible.id },
      }),
    });
    const fb = await fr.json();
    if (!fr.ok) throw new Error(`champ ${l.name} ${fr.status}: ${JSON.stringify(fb)}`);
    console.log(`  + ${l.name} -> ${l.cible}`);
  }
})().catch(e => { console.error('ECHEC', e.message); process.exit(1); });
