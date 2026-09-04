/* POST /api/abandon : ecrit une vraie ligne dans ABANDONS, verifie-la, la supprime. Table
 * separee : rien a restaurer, une DELETE suffit (contrairement a une PATCH sur une fiche
 * qui existait deja).
 * Usage : node test-abandon.js
 */
'use strict';
require('dotenv').config({ quiet: true });
const { spawn } = require('child_process');
const assert = require('assert');

const PORT = 3099;
const BASE = `http://127.0.0.1:${PORT}`;
const AT = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}`;
const atHead = { Authorization: `Bearer ${process.env.AIRTABLE_API_KEY}`, 'Content-Type': 'application/json' };
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const api = (p, opt = {}) => fetch(BASE + p, { ...opt, headers: { 'Content-Type': 'application/json', ...opt.headers } });

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };
let createdId = null;

(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(BASE + '/login.html'); break; } catch { await sleep(150); } }

  console.log('# POST /api/abandon');

  const rBad = await api('/api/abandon', { method: 'POST', body: JSON.stringify({ prenom: 'Test' }) });
  check('sans modele, refuse (400)', rBad.status === 400);

  const rBad2 = await api('/api/abandon', { method: 'POST', body: JSON.stringify({ modele: 'Hypershell X Pro' }) });
  check('sans email ni telephone, refuse (400)', rBad2.status === 400);

  const rOk = await api('/api/abandon', {
    method: 'POST',
    body: JSON.stringify({
      prenom: 'Test Automatique', email: 'test-abandon@example.com', telephone: '0600000000',
      modele: 'Hypershell X Pro', lien_checkout: 'https://exoboost.fr/checkout/test',
    }),
  });
  const bOk = await rOk.json();
  check('avec email et modele, accepte SANS session (page publique)', rOk.ok && bOk.ok === true && !!bOk.id);
  createdId = bOk.id;

  const relu = await (await fetch(`${AT}/ABANDONS/${createdId}`, { headers: atHead })).json();
  check('Prénom enregistre', relu.fields['Prénom'] === 'Test Automatique');
  check('Modèle enregistre', relu.fields['Modèle'] === 'Hypershell X Pro');
  check('Lien checkout enregistre', relu.fields['Lien checkout'] === 'https://exoboost.fr/checkout/test');
  check('Date abandon posee automatiquement', !!Date.parse(relu.fields['Date abandon']));
  check('Source par defaut = eligibility-check', relu.fields['Source'] === 'eligibility-check');
  check('Relance envoyée le reste vide (rien n a ete relance)', !relu.fields['Relance envoyée le']);

  console.log(`\n${ok} verifications OK.`);
})()
  .catch(e => { console.error('\n' + e.message); process.exitCode = 1; })
  .finally(async () => {
    if (createdId) {
      console.log('\nnettoyage…');
      try { await fetch(`${AT}/ABANDONS/${createdId}`, { method: 'DELETE', headers: atHead }); } catch (e) { console.log('  ' + e.message); }
    }
    console.log('table ABANDONS remise dans son etat initial.');
    srv.kill();
  });
