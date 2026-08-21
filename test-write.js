/* Test bout-en-bout des ECRITURES sur les 12 nouveaux champs.
 * Envoie exactement ce que l'interface envoie, relit, puis remet tout en etat.
 * Ne laisse aucune donnee derriere lui.
 * Usage : node test-write.js
 */
'use strict';
require('dotenv').config({ quiet: true });
const { spawn } = require('child_process');
const assert = require('assert');

const PORT = 3097;
const BASE = `http://127.0.0.1:${PORT}`;
const AT = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}`;
const atHead = { Authorization: `Bearer ${process.env.AIRTABLE_API_KEY}`, 'Content-Type': 'application/json' };

const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let cookie = '';
const api = (p, opt = {}) => fetch(BASE + p, { ...opt, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...opt.headers } });

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };
const cleanup = [];

(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(BASE + '/login.html'); break; } catch { await sleep(150); } }
  const r = await fetch(BASE + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: process.env.APP_USER, pass: process.env.APP_PASS }),
  });
  cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  const db = await (await api('/api/bootstrap')).json();

  /* ---------- LOCATIONS : les 3 nouveaux champs ---------- */
  const loc = db.LOCATIONS.find(l => l['N° commande']);
  const before = {
    'Montant Option Sérénité': loc['Montant Option Sérénité'] ?? null,
    'Jours de retard': loc['Jours de retard'] ?? null,
    'Loyer final': loc['Loyer final'] ?? null,
    'Option Sérénité': loc['Option Sérénité'] ?? null,
  };
  cleanup.push(() => api(`/api/records/LOCATIONS/${loc.id}`, { method: 'PATCH', body: JSON.stringify({ fields: before }) }));

  // exactement ce qu'envoie le drawer : des chaines pour les champs numeriques, un booleen pour la case
  const sent = await (await api(`/api/records/LOCATIONS/${loc.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ fields: { 'Montant Option Sérénité': '49', 'Jours de retard': 3, 'Loyer final': '412.50', 'Option Sérénité': true } }),
  })).json();
  check('LOCATIONS accepte les 3 nouveaux champs', !sent.error);
  check('Montant Option Sérénité converti en nombre', sent['Montant Option Sérénité'] === 49);
  check('Loyer final accepte les decimales', sent['Loyer final'] === 412.5);
  check('Jours de retard stocke en entier', sent['Jours de retard'] === 3);
  check('Option Sérénité stocke un vrai booleen', sent['Option Sérénité'] === true);

  /* ---------- CLIENTS : les 6 champs d'eligibilite ---------- */
  const cli = db.CLIENTS[0];
  const cBefore = {
    'Âge': cli['Âge'] ?? null, 'Taille (cm)': cli['Taille (cm)'] ?? null, 'Poids (kg)': cli['Poids (kg)'] ?? null,
    'Contre-indications': cli['Contre-indications'] ?? null,
    "Conditions d'usage acceptées": cli["Conditions d'usage acceptées"] ?? null,
    'Horodatage éligibilité': cli['Horodatage éligibilité'] ?? null,
  };
  cleanup.push(() => api(`/api/records/CLIENTS/${cli.id}`, { method: 'PATCH', body: JSON.stringify({ fields: cBefore }) }));

  const iso = new Date('2026-08-12T15:15:00Z').toISOString();
  const cSent = await (await api(`/api/records/CLIENTS/${cli.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ fields: { 'Âge': '34', 'Taille (cm)': '178', 'Poids (kg)': '76', 'Contre-indications': 'Aucune déclarée', "Conditions d'usage acceptées": true, 'Horodatage éligibilité': iso } }),
  })).json();
  check('CLIENTS accepte les 6 champs d eligibilite', !cSent.error);
  check('Âge / Taille / Poids convertis en nombres',
    cSent['Âge'] === 34 && cSent['Taille (cm)'] === 178 && cSent['Poids (kg)'] === 76);
  check("Conditions d'usage acceptées stocke un booleen", cSent["Conditions d'usage acceptées"] === true);
  check('Horodatage éligibilité conserve l instant exact',
    new Date(cSent['Horodatage éligibilité']).getTime() === new Date(iso).getTime());

  /* ---------- FLOTTE : lien photos ---------- */
  const mac = db.FLOTTE[0];
  cleanup.push(() => api(`/api/records/FLOTTE/${mac.id}`, { method: 'PATCH', body: JSON.stringify({ fields: { 'Lien photos': mac['Lien photos'] ?? null } }) }));
  const mSent = await (await api(`/api/records/FLOTTE/${mac.id}`, {
    method: 'PATCH', body: JSON.stringify({ fields: { 'Lien photos': 'https://signal.group/#test' } }),
  })).json();
  check('FLOTTE accepte Lien photos', !mSent.error && mSent['Lien photos'] === 'https://signal.group/#test');

  /* ---------- INCIDENT : creation reelle puis suppression ---------- */
  const inc = await (await api('/api/records/CONTROLES', {
    method: 'POST',
    body: JSON.stringify({
      fields: {
        'Titre': 'Incident - TEST AUTOMATIQUE', 'Type': 'Incident', 'Date': '2026-08-21',
        'Statut incident': 'Ouvert', 'Description': 'Ligne de test, supprimee automatiquement.',
        'Lien photos': 'https://signal.group/#test', 'Machine': [mac.id], 'Location': [loc.id],
      },
    }),
  })).json();
  check('creation d un incident acceptee', !inc.error && inc.id);
  if (inc.id) {
    cleanup.push(() => fetch(`${AT}/${encodeURIComponent('CONTROLES ENTRETIENS')}/${inc.id}`, { method: 'DELETE', headers: atHead }));
    check('Type = Incident enregistre', inc['Type'] === 'Incident');
    check('Statut incident = Ouvert enregistre', inc['Statut incident'] === 'Ouvert');
    check('machine et location bien liees',
      (inc['Machine'] || [])[0] === mac.id && (inc['Location'] || [])[0] === loc.id);

    // l'incident doit apparaitre dans le registre et JAMAIS dans l'entretien
    const db2 = await (await api('/api/bootstrap')).json();
    const found = db2.CONTROLES.find(k => k.id === inc.id);
    check('l incident est relu depuis la base', !!found);
    check('un incident n apparait pas dans l onglet Entretien',
      db2.CONTROLES.filter(k => k['Type'] !== 'Incident').every(k => k.id !== inc.id));
  }

  /* ---------- COMMUNICATIONS : canal WhatsApp + statut programme ---------- */
  const comm = await (await api('/api/records/COMMUNICATIONS', {
    method: 'POST',
    body: JSON.stringify({
      fields: {
        'Titre': 'TEST AUTOMATIQUE', 'Canal': 'WhatsApp', 'Statut': 'À envoyer',
        'Date': new Date().toISOString(), 'Contenu': 'Message de test.', 'Location': [loc.id],
      },
    }),
  })).json();
  check('COMMUNICATIONS accepte le canal WhatsApp', !comm.error && comm['Canal'] === 'WhatsApp');
  check('statut "À envoyer" accepte (message programme)', comm['Statut'] === 'À envoyer');
  if (comm.id) cleanup.push(() => fetch(`${AT}/COMMUNICATIONS/${comm.id}`, { method: 'DELETE', headers: atHead }));

  console.log(`\n${ok} ecritures verifiees`);
})()
  .catch(e => { console.error('\n' + e.message); process.exitCode = 1; })
  .finally(async () => {
    console.log('\nremise en etat…');
    for (const fn of cleanup.reverse()) { try { await fn(); await sleep(220); } catch (e) { console.log('  nettoyage partiel : ' + e.message); } }
    console.log('base remise dans son etat initial.');
    srv.kill();
  });
