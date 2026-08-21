/* Sauvegarde complète de la base Airtable : schéma + tous les enregistrements.
 * Usage : node backup-airtable.js  -> backups/airtable-full-YYYYMMDD-HHMM.json
 */
'use strict';
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const AT = `https://api.airtable.com/v0`;
const h = { Authorization: `Bearer ${K}` };

async function get(url) {
  const r = await fetch(url, { headers: h });
  const b = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(b)}`);
  return b;
}

async function allRecords(table) {
  let out = [], offset;
  do {
    const u = new URL(`${AT}/${B}/${encodeURIComponent(table)}`);
    u.searchParams.set('pageSize', '100');
    if (offset) u.searchParams.set('offset', offset);
    const b = await get(u);
    out = out.concat(b.records);
    offset = b.offset;
  } while (offset);
  return out;
}

(async () => {
  const schema = await get(`${AT}/meta/bases/${B}/tables`);
  const data = {};
  for (const t of schema.tables) data[t.name] = await allRecords(t.name);

  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  const dir = path.join(__dirname, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `airtable-full-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify({ baseId: B, takenAt: d.toISOString(), schema, data }, null, 2));

  const total = Object.values(data).reduce((s, r) => s + r.length, 0);
  console.log(`OK ${file}`);
  console.log(`   ${schema.tables.length} tables, ${total} enregistrements, ${(fs.statSync(file).size / 1024).toFixed(1)} Ko`);
  for (const t of schema.tables) console.log(`   ${t.name}: ${t.fields.length} champs, ${data[t.name].length} lignes`);
})().catch(e => { console.error('ECHEC', e.message); process.exit(1); });
