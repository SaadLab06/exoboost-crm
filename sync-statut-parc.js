/* Ecrit le statut parc CALCULE (regle Lukas du 22/08, statutCalcule d'app.js) dans le
 * champ Statut d'Airtable, pour les exosquelettes dont la valeur stockee diverge.
 * C'est la suite annoncee par le commentaire de l'onglet Parc : « tant qu'on n'ecrit pas
 * le calcul dans Airtable, on signale l'ecart au lieu de le masquer ». Lukas veut que
 * la ligne grise disparaisse (26/08). Le calcul reste la verite, ce script aligne la
 * base dessus, il n'invente rien. Les etapes avancent chaque jour : relancer quand des
 * lignes grises reviennent, le script est idempotent.
 *
 * Meme mecanique de chargement que test-statut-parc.js : app.js en Node avec un faux
 * document, DB injectee, la regle n'est recopiee nulle part.
 * Simulation par defaut, --apply pour ecrire. Usage : node sync-statut-parc.js [--apply] */
'use strict';
require('dotenv').config();
global.document = { addEventListener() {} };
const app = require('./public/app.js');

const BASE = process.env.AIRTABLE_BASE_ID || 'app7tXpjXMPS5vRni';
const AT = `https://api.airtable.com/v0/${BASE}`;
const H = { Authorization: `Bearer ${process.env.AIRTABLE_API_KEY}`, 'Content-Type': 'application/json' };
const APPLY = process.argv.includes('--apply');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function at(url, options = {}) {
  const res = await fetch(url, { ...options, headers: H });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Airtable ${res.status}: ${body?.error?.message || JSON.stringify(body)}`);
  return body;
}
async function listAll(table) {
  let records = [], offset;
  do {
    const url = new URL(`${AT}/${encodeURIComponent(table)}`);
    url.searchParams.set('pageSize', '100');
    if (offset) url.searchParams.set('offset', offset);
    const body = await at(url);
    records = records.concat(body.records.map(r => ({ id: r.id, ...r.fields })));
    offset = body.offset;
  } while (offset);
  return records;
}

(async () => {
  const flotte = await listAll('FLOTTE');
  const locations = await listAll('LOCATIONS');
  const controles = await listAll('CONTROLES ENTRETIENS');
  Object.assign(app.DB, { FLOTTE: flotte, LOCATIONS: locations, CONTROLES: controles });

  const ecarts = flotte.filter(m => m['Type'] === 'Exosquelette')
    .map(m => ({ m, calc: app.statutCalcule(m) }))
    .filter(x => x.calc !== (x.m['Statut'] || ''));

  if (!ecarts.length) { console.log('Rien a faire : tous les statuts stockes correspondent au calcul.'); return; }
  for (const { m, calc } of ecarts)
    console.log(`  ${(m['Nom'] || '').padEnd(10)} ${(m['Statut'] || '(vide)').padEnd(17)} -> ${calc}`);
  if (!APPLY) { console.log(`\nSimulation, rien ecrit. Relancer avec --apply pour ecrire ${ecarts.length} statut(s).`); return; }

  for (const { m, calc } of ecarts) {
    await at(`${AT}/FLOTTE/${m.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: { 'Statut': calc }, typecast: true }),
    });
    console.log('ECRIT ' + m['Nom'] + ' -> ' + calc);
    await sleep(250); // limite Airtable : 5 requetes/seconde par base
  }
  console.log(`\nOK ${ecarts.length} statut(s) ecrits. La ligne grise « Airtable : ... » disparait au prochain chargement du Parc.`);
})().catch(e => { console.error('ERREUR : ' + e.message); process.exit(1); });
