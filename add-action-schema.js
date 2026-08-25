/* Schema pour le journal d'actions (regle 2 du pipeline V11) :
 * - champ "Par" (texte) sur COMMUNICATIONS : qui a fait l'action
 * - option "Action" du select Canal, option "Fait" du select Statut
 * Une option de single select ne s'ajoute PAS par l'API de schema (422 mensonger,
 * voir seed-modeles.js) : on la cree par typecast:true sur un enregistrement
 * temporaire, supprime aussitot. Idempotent. `--apply` pour ecrire.
 */
'use strict';
require('dotenv').config();
const BASE = process.env.AIRTABLE_BASE_ID || 'app7tXpjXMPS5vRni';
const H = { Authorization: `Bearer ${process.env.AIRTABLE_API_KEY}`, 'Content-Type': 'application/json' };
const APPLY = process.argv.includes('--apply');

async function at(url, options = {}) {
  const res = await fetch(url, { ...options, headers: H });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Airtable ${res.status}: ${body?.error?.message || JSON.stringify(body)}`);
  return body;
}

(async () => {
  const meta = await at(`https://api.airtable.com/v0/meta/bases/${BASE}/tables`);
  const comm = meta.tables.find(t => t.name === 'COMMUNICATIONS');
  const canal = comm.fields.find(f => f.name === 'Canal');
  const statut = comm.fields.find(f => f.name === 'Statut');
  const besoins = {
    champPar: !comm.fields.some(f => f.name === 'Par'),
    optionAction: !canal.options.choices.some(c => c.name === 'Action'),
    optionFait: !statut.options.choices.some(c => c.name === 'Fait'),
  };
  console.log('A faire :', JSON.stringify(besoins));
  if (!APPLY) { console.log('Simulation. Relancer avec --apply.'); return; }

  if (besoins.champPar) {
    await at(`https://api.airtable.com/v0/meta/bases/${BASE}/tables/${comm.id}/fields`, {
      method: 'POST',
      body: JSON.stringify({ name: 'Par', type: 'singleLineText', description: 'Qui a fait l action (journal V11, regle 2)' }),
    });
    console.log('Champ "Par" cree.');
  }
  if (besoins.optionAction || besoins.optionFait) {
    const rec = await at(`https://api.airtable.com/v0/${BASE}/COMMUNICATIONS`, {
      method: 'POST',
      body: JSON.stringify({ records: [{ fields: { Titre: 'seed schema, a supprimer', Canal: 'Action', Statut: 'Fait' } }], typecast: true }),
    });
    await at(`https://api.airtable.com/v0/${BASE}/COMMUNICATIONS/${rec.records[0].id}`, { method: 'DELETE' });
    console.log('Options "Action" et "Fait" creees par typecast, enregistrement temporaire supprime.');
  }
  console.log('OK');
})().catch(e => { console.error('ERREUR', e.message); process.exit(1); });
