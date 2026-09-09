/* Teste la session par cookie de bout en bout : lance le serveur sur un port de test,
 * verifie que rien ne passe sans session valide, puis nettoie.
 * Usage : node test-auth.js
 */
'use strict';
require('dotenv').config({ quiet: true });
const { spawn } = require('child_process');
const assert = require('assert');
const crypto = require('crypto');

const PORT = 3099;
const BASE = `http://127.0.0.1:${PORT}`;
const { APP_USER, APP_PASS } = process.env;
if (!APP_USER || !APP_PASS) { console.error('APP_USER / APP_PASS absents du .env'); process.exit(1); }

const srv = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'],
});
srv.stderr.on('data', d => process.stderr.write('[srv] ' + d));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = (p, headers) => fetch(BASE + p, { headers, redirect: 'manual' });
const post = (p, body, headers) => fetch(BASE + p, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

(async () => {
  // attendre le demarrage
  for (let i = 0; i < 40; i++) {
    try { await fetch(BASE + '/login.html'); break; } catch { await sleep(150); }
  }

  let ok = 0;
  const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

  // --- sans session ---
  let r = await get('/');
  const html = await r.text();
  check('/ sans session sert la page de connexion',
    r.status === 200 && html.includes('id="login-form"') && !html.includes('data-view="parc"'));

  r = await get('/api/bootstrap');
  check('/api/bootstrap sans session renvoie 401 JSON',
    r.status === 401 && (await r.json()).error);

  r = await get('/index.html');
  check('/index.html sans session ne fuit pas l\'application',
    !(await r.text()).includes('data-view="parc"'));

  r = await get('/login.html');
  check('/login.html reste accessible', r.status === 200);

  // --- mauvais identifiants ---
  r = await post('/api/login', { user: APP_USER, pass: 'mauvais-mot-de-passe' });
  check('mauvais mot de passe -> 401 sans cookie',
    r.status === 401 && !r.headers.get('set-cookie'));

  r = await post('/api/login', { user: 'inconnu', pass: APP_PASS });
  check('mauvais identifiant -> 401', r.status === 401);

  r = await post('/api/login', {});
  check('corps vide -> 401', r.status === 401);

  // --- bons identifiants ---
  r = await post('/api/login', { user: APP_USER, pass: APP_PASS });
  const setCookie = r.headers.get('set-cookie') || '';
  check('bons identifiants -> 200 + cookie', r.status === 200 && setCookie.includes('exo_session='));
  check('cookie HttpOnly', /HttpOnly/i.test(setCookie));
  check('cookie SameSite=Lax', /SameSite=Lax/i.test(setCookie));
  check('cookie sans Secure en HTTP local (sinon inutilisable en dev)', !/Secure/i.test(setCookie));

  const cookie = setCookie.split(';')[0];
  const auth = { Cookie: cookie };

  // --- avec session ---
  r = await get('/', auth);
  check('/ avec session sert l\'application', (await r.text()).includes('data-view="parc"'));

  r = await get('/api/bootstrap', auth);
  const data = await r.json();
  /* Les cles nommees plutot qu'un compte : un « 7 » ne dit pas laquelle manque le jour ou
   * une table disparait du bootstrap, et il faut le corriger a chaque table ajoutee sans
   * rien verifier de plus. EDL est arrivee le 09/09 avec la saisie de l'etat des lieux. */
  const ATTENDUES = ['FLOTTE', 'CLIENTS', 'LOCATIONS', 'COMMUNICATIONS', 'CONTROLES', 'MODELES', 'ABANDONS', 'EDL'];
  check('/api/bootstrap avec session renvoie toutes les tables du CRM',
    r.status === 200 && ATTENDUES.every(k => Array.isArray(data[k])));

  r = await get('/', { Cache: 'x' });
  check('index.html porte Cache-Control no-cache',
    (await get('/', auth)).headers.get('cache-control') === 'no-cache');

  // --- cookies falsifies ---
  const token = decodeURIComponent(cookie.split('=')[1]);
  const [exp, mac] = [token.slice(0, token.indexOf('.')), token.slice(token.indexOf('.') + 1)];

  const forged = [
    ['signature modifiee', `${exp}.${'0'.repeat(mac.length)}`],
    ['expiration prolongee sans resigner', `${Number(exp) + 86400000}.${mac}`],
    ['session expiree', `${Date.now() - 1000}.${crypto.createHmac('sha256',
      crypto.createHash('sha256').update(`${APP_USER}:${APP_PASS}`).digest())
      .update(String(Date.now() - 1000)).digest('hex')}`],
    ['sans point', 'nimportequoi'],
    ['vide', ''],
  ];
  for (const [label, bad] of forged) {
    const res = await get('/api/bootstrap', { Cookie: `exo_session=${encodeURIComponent(bad)}` });
    check(`cookie rejete : ${label}`, res.status === 401);
  }

  // --- deconnexion ---
  r = await fetch(BASE + '/api/logout', { method: 'POST', headers: auth });
  check('logout vide le cookie', (r.headers.get('set-cookie') || '').includes('Max-Age=0'));

  console.log(`\n${ok} verifications passees`);
  srv.kill();
  process.exit(0);
})().catch(e => { console.error('\n' + e.message); srv.kill(); process.exit(1); });
