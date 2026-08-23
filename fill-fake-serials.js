/* Pose un numero de serie provisoire sur les exosquelettes qui n'en ont pas.
 * Lukas, 23/08 : "put fake serial number and as soon as I have it I will give it to you".
 *
 * Ne touche QUE les lignes dont le champ est vide : relancer apres avoir saisi un vrai
 * numero ne l'ecrase pas. Les valeurs sont volontairement impossibles a confondre avec
 * un vrai numero (22 caracteres alphanumeriques chez Hypershell).
 *
 * Usage : node fill-fake-serials.js [--apply]   (sans --apply : simulation)
 * Faire tourner backup-airtable.js avant.
 */
'use strict';
require('dotenv').config({ quiet: true });

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const APPLY = process.argv.includes('--apply');
const h = { Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };

const TABLE = 'FLOTTE';
const FIELD = 'N° série';
const EXOS = ['Go 1', 'Go 2', 'Pro 1', 'Pro 2', 'Carbon 1', 'Carbon 2', 'Ultra 1', 'Ultra 2'];

const fake = (nom) => 'FAKE-' + nom.toUpperCase().replace(/\s+/g, '-');

async function main() {
  if (!K || !B) throw new Error('AIRTABLE_API_KEY ou AIRTABLE_BASE_ID manquant dans .env');

  const url = `https://api.airtable.com/v0/${B}/${encodeURIComponent(TABLE)}`;
  const res = await fetch(url, { headers: h });
  if (!res.ok) throw new Error(`lecture ${TABLE} : ${res.status} ${await res.text()}`);
  const { records } = await res.json();

  const todo = [];
  for (const nom of EXOS) {
    const rec = records.find((r) => (r.fields['Nom'] || '').trim() === nom);
    if (!rec) { console.log(`  ?  ${nom.padEnd(9)} introuvable dans ${TABLE}`); continue; }
    const cur = (rec.fields[FIELD] || '').trim();
    if (cur) { console.log(`  =  ${nom.padEnd(9)} deja renseigne : ${cur}`); continue; }
    todo.push({ id: rec.id, fields: { [FIELD]: fake(nom) } });
    console.log(`  +  ${nom.padEnd(9)} -> ${fake(nom)}`);
  }

  if (!todo.length) { console.log('\nRien a faire.'); return; }
  if (!APPLY) { console.log(`\nSimulation : ${todo.length} ligne(s). Relancer avec --apply pour ecrire.`); return; }

  const w = await fetch(url, { method: 'PATCH', headers: h, body: JSON.stringify({ records: todo }) });
  if (!w.ok) throw new Error(`ecriture : ${w.status} ${await w.text()}`);
  console.log(`\n${todo.length} ligne(s) ecrite(s).`);
}

main().catch((e) => { console.error('ECHEC :', e.message); process.exit(1); });
