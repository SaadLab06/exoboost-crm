/* Ajoute les champs manquants au CRM. Purement additif : ne renomme ni ne supprime rien,
 * et saute tout champ déjà présent. Faire tourner backup-airtable.js avant.
 * Usage : node add-airtable-fields.js [--apply]   (sans --apply : simulation)
 */
'use strict';
require('dotenv').config({ quiet: true });

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const APPLY = process.argv.includes('--apply');
const h = { Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };

const EUR  = { precision: 2, symbol: '\u20AC' };
const INT  = { precision: 0 };
const CHK  = { icon: 'check', color: 'greenBright' };
const STAMP = { dateFormat: { name: 'european' }, timeFormat: { name: '24hour' }, timeZone: 'Europe/Paris' };

const PLAN = {
  CLIENTS: [
    { name: '\u00C2ge',                          type: 'number',        options: INT,  description: "\u00C2ge d\u00E9clar\u00E9 au formulaire d'\u00E9ligibilit\u00E9" },
    { name: 'Taille (cm)',                       type: 'number',        options: INT,  description: "Mensuration d\u00E9clar\u00E9e au formulaire d'\u00E9ligibilit\u00E9" },
    { name: 'Poids (kg)',                        type: 'number',        options: INT,  description: "Mensuration d\u00E9clar\u00E9e au formulaire d'\u00E9ligibilit\u00E9" },
    { name: 'Contre-indications',                type: 'multilineText',                description: 'Contre-indications m\u00E9dicales d\u00E9clar\u00E9es' },
    { name: "Conditions d'usage accept\u00E9es", type: 'checkbox',      options: CHK,  description: "D\u00E9claration sur l'honneur valid\u00E9e" },
    { name: 'Horodatage \u00E9ligibilit\u00E9',  type: 'dateTime',      options: STAMP, description: "Date et heure de validation du formulaire d'\u00E9ligibilit\u00E9" },
  ],
  LOCATIONS: [
    // Un prix se conserve tel qu'il etait au moment de la commande : on le stocke,
    // on ne le recalcule pas. Le type de caution (Complete/Reduite), lui, se deduit
    // toujours d'Option Serenite : le CRM l'affiche, aucun champ a creer.
    { name: 'Montant Option S\u00E9r\u00E9nit\u00E9', type: 'currency', options: EUR, description: 'Tarif applique a la commande. Go 39, Pro 39, Carbon 49, Ultra 49' },
    { name: 'Jours de retard', type: 'number', options: INT, description: 'Ecrit par le CRM a chaque enregistrement : retour effectif moins echeance reelle (rallonges comprises)' },
    { name: 'Loyer final',     type: 'currency', options: EUR, description: 'Montant final a la cloture : loyer initial + rallonge + retard' },
    // Cas Collardey (21/08) : appareil rendu tres abime, le client propose de le racheter.
    // La machine doit alors sortir du parc, sinon elle reste proposee aux locations suivantes.
    { name: 'Issue', type: 'singleSelect',
      options: { choices: [
        { name: 'Retour normal', color: 'greenBright' },
        { name: 'Rachat par le client', color: 'blueBright' },
        { name: 'Perte / non-restitution', color: 'redBright' },
      ] },
      description: 'Comment la location se termine. Rachat : la machine passe en Vendu dans FLOTTE' },
    { name: 'Montant rachat', type: 'currency', options: EUR, description: 'Prix paye par le client qui rachete l appareil loue' },
  ],
  FLOTTE: [
    { name: 'Lien photos', type: 'url', description: 'Lien vers le groupe / album photo Signal de la machine' },
  ],
  'CONTROLES ENTRETIENS': [
    { name: 'Statut incident', type: 'singleSelect',
      options: { choices: [{ name: 'Ouvert', color: 'redBright' }, { name: 'R\u00E9solu', color: 'greenBright' }] },
      description: 'Registre des incidents : lignes de Type = Incident uniquement' },
    { name: 'Lien photos', type: 'url', description: 'Lien vers le groupe / album photo Signal du controle ou de l incident' },
  ],
};

(async () => {
  const r = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, { headers: h });
  const schema = await r.json();
  if (!r.ok) throw new Error(`schema ${r.status}: ${JSON.stringify(schema)}`);

  let created = 0, skipped = 0;
  for (const [tableName, fields] of Object.entries(PLAN)) {
    const table = schema.tables.find(t => t.name === tableName);
    if (!table) { console.log(`!! table introuvable : ${tableName}`); continue; }
    const existing = new Set(table.fields.map(f => f.name));
    for (const f of fields) {
      if (existing.has(f.name)) { console.log(`  = ${tableName} / ${f.name} (existe deja)`); skipped++; continue; }
      if (!APPLY) { console.log(`  + ${tableName} / ${f.name} [${f.type}]  (simulation)`); created++; continue; }
      const res = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables/${table.id}/fields`, {
        method: 'POST', headers: h, body: JSON.stringify(f),
      });
      const body = await res.json();
      if (!res.ok) { console.log(`  x ${tableName} / ${f.name} -> ${res.status} ${JSON.stringify(body)}`); continue; }
      console.log(`  + ${tableName} / ${f.name} [${f.type}] cree`);
      created++;
    }
  }
  console.log(APPLY ? `\n${created} champ(s) cree(s), ${skipped} deja present(s).`
                    : `\nSIMULATION : ${created} a creer, ${skipped} deja present(s). Relancer avec --apply.`);
})().catch(e => { console.error('ECHEC', e.message); process.exit(1); });
