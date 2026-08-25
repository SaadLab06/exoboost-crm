/* Attribution une-fois des machines sur les locations OUVERTES qui n'en ont pas.
 * Meme regle que la synchro et le CRM : rental.js machineProposee (modele facture,
 * fenetre J-3 -> J+2, la moins utilisee d'abord).
 *
 * Les locations rendues ou cloturees sont VOLONTAIREMENT ignorees : quelle unite est
 * physiquement partie a l'epoque, personne ne l'a note, et ecrire une supposition
 * fabriquerait un historique faux. Vide se voit, faux se propage.
 *
 * Chaque attribution laisse une ligne Action « par Script » visible sur la carte.
 * Simulation par defaut, --apply pour ecrire. */
'use strict';
require('dotenv').config();
const { machineProposee, RENDUES } = require('./public/rental');
const BASE = process.env.AIRTABLE_BASE_ID || 'app7tXpjXMPS5vRni';
const AT = `https://api.airtable.com/v0/${BASE}`;
const H = { Authorization: `Bearer ${process.env.AIRTABLE_API_KEY}`, 'Content-Type': 'application/json' };
const APPLY = process.argv.includes('--apply');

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
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const [flotte, locations] = [await listAll('FLOTTE'), await listAll('LOCATIONS')];
  /* FUTURES uniquement. Pour une location qui n'est pas encore partie, choisir l'unite
   * est une decision de planning : le CRM a le droit de la prendre. Pour une location
   * en cours ou passee, c'est une question d'archeologie — quelle unite est REELLEMENT
   * partie — et le carnet de Lukas (docs/sources/lukas-notebook-19aug.md) prouve que la
   * regle du calendrier se trompe : Solal (#1012, vendue comme Go) est probablement
   * partie avec Pro 2 en substitution, et Go 2 traine un probleme de batterie sans
   * incident enregistre. Celles-la se demandent a Lukas, elles ne se calculent pas. */
  const aujourdHui = new Date().toISOString().slice(0, 10);
  const ouvertes = locations.filter(l => !(l['Machine envoyée'] || []).length
    && !RENDUES.includes(l['Étape'] || ''));
  const enCours = ouvertes.filter(l => String(l['Date début'] || '') <= aujourdHui);
  if (enCours.length) {
    console.log('Laissees a Lukas (deja parties, l unite reelle est inconnue) :');
    enCours.forEach(l => console.log('  ' + (l['Référence'] || l.id)));
    console.log('');
  }
  const sansMachine = ouvertes.filter(l => String(l['Date début'] || '') > aujourdHui)
    .sort((a, b) => String(a['Date début'] || '9999').localeCompare(String(b['Date début'] || '9999')));
  console.log(sansMachine.length + ' location(s) ouverte(s) sans machine\n');

  const calendrier = locations.slice();
  const faits = [];
  for (const loc of sansMachine) {
    const m = machineProposee(loc, flotte, calendrier);
    const ref = (loc['Référence'] || loc.id).padEnd(32);
    if (!m) { console.log(ref + ' -> AUCUNE unite libre (' + (loc['Modèle commandé'] || 'modele inconnu') + ')'); continue; }
    console.log(ref + ' -> ' + m['Nom']);
    calendrier[calendrier.findIndex(l => l.id === loc.id)] = { ...loc, 'Machine envoyée': [m.id] };
    faits.push({ loc, m });
  }

  if (!APPLY) { console.log('\nSimulation. Relancer avec --apply pour ecrire.'); return; }
  for (const { loc, m } of faits) {
    await at(`${AT}/LOCATIONS/${loc.id}`, { method: 'PATCH',
      body: JSON.stringify({ fields: { 'Machine envoyée': [m.id] } }) });
    await sleep(250);
    await at(`${AT}/COMMUNICATIONS`, { method: 'POST',
      body: JSON.stringify({ records: [{ fields: {
        'Titre': `Machine attribuée : ${m['Nom']}`, 'Canal': 'Action', 'Statut': 'Fait', 'Par': 'Script',
        'Date': new Date().toISOString(),
        'Contenu': 'Attribution automatique (règle du calendrier). À corriger dans le volet location si une autre unité est réellement partie.',
        'Location': [loc.id],
      } }], typecast: true }) });
    await sleep(250);
  }
  console.log('\nOK, ' + faits.length + ' attribution(s) ecrite(s).');
})().catch(e => { console.error('ERREUR', e.message); process.exit(1); });
