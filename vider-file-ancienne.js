/* Solde les messages restes « À envoyer » sur de VRAIS dossiers depuis le 24-25/08.
 *
 * D'ou ils viennent : le planificateur de relances les a mis en file fin aout, sur la
 * logique V11. Dix sont l'escalade quotidienne de retard (paliers J+1 a J+4) que la V15
 * a supprimee le 02/09 sur decision de Gauthier ; les quatre autres sont des messages de
 * bienvenue vieux de deux semaines, sur des commandes deja parties. Aucun ne doit partir :
 * le premier groupe n'existe plus dans le process, le second arriverait hors sujet.
 *
 * Ils ne peuvent PAS partir tout seuls : la file est « À envoyer », un humain libere
 * chaque message a la main (server.js, moteur de relances). Ce script ne fait donc que
 * nettoyer une liste, il n'empeche pas un envoi imminent.
 *
 * On marque « Fait », on ne supprime pas : la fiche de chaque client garde la trace qu'un
 * message avait ete prevu et pourquoi. Une suppression rendrait la chronologie muette.
 *
 * Selection par la DATE, pas par une liste d'id : tout ce qui est en file AVANT le
 * 01/09 est de la V11. Ce qui vient apres est le dossier de test technique et les
 * essais fournisseurs, qui ne concernent aucun client.
 *
 * Usage :
 *   node vider-file-ancienne.js            liste, n'ecrit rien
 *   node vider-file-ancienne.js --apply    passe les messages en « Fait »
 */
'use strict';
require('dotenv').config({ quiet: true });

const APPLY = process.argv.includes('--apply');
const BASE = process.env.AIRTABLE_BASE_ID;
const CLE = process.env.AIRTABLE_API_KEY;
const AVANT = '2026-09-01';

async function lire(table) {
  let recs = [];
  let offset;
  do {
    const u = new URL(`https://api.airtable.com/v0/${BASE}/${encodeURIComponent(table)}`);
    if (offset) u.searchParams.set('offset', offset);
    const j = await (await fetch(u, { headers: { Authorization: `Bearer ${CLE}` } })).json();
    if (!j.records) throw new Error(`Lecture ${table} : ` + JSON.stringify(j).slice(0, 300));
    recs = recs.concat(j.records);
    offset = j.offset;
  } while (offset);
  return recs;
}

(async () => {
  if (!BASE || !CLE) throw new Error('AIRTABLE_BASE_ID / AIRTABLE_API_KEY manquants dans .env');

  const comms = await lire('COMMUNICATIONS');
  const locs = await lire('LOCATIONS');
  const refDe = Object.fromEntries(locs.map((l) => [l.id, l.fields['Référence'] || l.id]));

  const vieux = comms.filter((r) => r.fields['Statut'] === 'À envoyer'
    && String(r.fields['Date'] || '').slice(0, 10) < AVANT);

  if (!vieux.length) { console.log('Rien en file avant le ' + AVANT + '.'); return; }

  console.log(`${vieux.length} message(s) en file avant le ${AVANT} :\n`);
  for (const r of vieux) {
    const f = r.fields;
    const ref = (f['Location'] || []).map((x) => refDe[x] || x).join(', ');
    console.log(`  ${String(f['Canal']).padEnd(9)} ${String(f['Date'] || '').slice(0, 10)}  ${ref}`);
    console.log(`      ${f['Titre'] || '(sans titre)'}`);
  }

  if (!APPLY) {
    console.log(`\nRelancer avec --apply pour les passer en « Fait ». Rien n'a ete ecrit.`);
    return;
  }

  // Airtable accepte 10 enregistrements par requete PATCH.
  for (let i = 0; i < vieux.length; i += 10) {
    const lot = vieux.slice(i, i + 10).map((r) => ({ id: r.id, fields: { Statut: 'Fait' } }));
    const rep = await fetch(`https://api.airtable.com/v0/${BASE}/COMMUNICATIONS`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${CLE}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: lot }),
    });
    if (!rep.ok) throw new Error(`Airtable ${rep.status} : ` + (await rep.text()).slice(0, 300));
    console.log(`  ${lot.length} message(s) passes en « Fait »`);
  }
  console.log(`\n${vieux.length} message(s) soldes.`);
})().catch((e) => { console.error('ECHEC : ' + e.message); process.exit(1); });
