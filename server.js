require('dotenv').config();
const express = require('express');
const path = require('path');
const { syncShopify } = require('./shopify-sync');

const app = express();
app.use(express.json({ limit: '2mb' }));

const API_KEY = process.env.AIRTABLE_API_KEY;
const BASE_ID = process.env.AIRTABLE_BASE_ID || 'app7tXpjXMPS5vRni';
const PORT = process.env.PORT || 3010;

// Tables autorisées (nom Airtable -> clé côté client)
const TABLES = {
  FLOTTE: 'FLOTTE',
  CLIENTS: 'CLIENTS',
  LOCATIONS: 'LOCATIONS',
  COMMUNICATIONS: 'COMMUNICATIONS',
  CONTROLES: 'CONTROLES ENTRETIENS',
  MODELES: 'MODELES MESSAGES',
};

// ---- Basic auth optionnelle (APP_USER / APP_PASS dans .env) ----
app.use((req, res, next) => {
  const { APP_USER, APP_PASS } = process.env;
  if (!APP_USER || !APP_PASS) return next();
  const header = req.headers.authorization || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const [user, pass] = Buffer.from(encoded, 'base64').toString().split(':');
    if (user === APP_USER && pass === APP_PASS) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="CRM Exoboost"');
  return res.status(401).send('Authentification requise');
});

app.use(express.static(path.join(__dirname, 'public')));

// ---- Helpers Airtable ----
const AT = 'https://api.airtable.com/v0';
const headers = { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' };

async function atFetch(url, options = {}) {
  const res = await fetch(url, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message || body?.error || res.statusText;
    const err = new Error(`Airtable ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

async function listAll(tableName) {
  let records = [];
  let offset;
  do {
    const url = new URL(`${AT}/${BASE_ID}/${encodeURIComponent(tableName)}`);
    url.searchParams.set('pageSize', '100');
    if (offset) url.searchParams.set('offset', offset);
    const body = await atFetch(url);
    records = records.concat(body.records || []);
    offset = body.offset;
  } while (offset);
  return records.map(r => ({ id: r.id, ...r.fields }));
}

function tableName(key) {
  const name = TABLES[key];
  if (!name) {
    const err = new Error('Table inconnue');
    err.status = 400;
    throw err;
  }
  return name;
}

// ---- API ----
app.get('/api/bootstrap', async (_req, res) => {
  try {
    const keys = Object.keys(TABLES);
    const results = await Promise.all(keys.map(k => listAll(TABLES[k])));
    const data = {};
    keys.forEach((k, i) => { data[k] = results[i]; });
    res.json(data);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.patch('/api/records/:table/:id', async (req, res) => {
  try {
    const name = tableName(req.params.table);
    const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(name)}/${req.params.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: req.body.fields || {}, typecast: true }),
    });
    res.json({ id: body.id, ...body.fields });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.post('/api/records/:table', async (req, res) => {
  try {
    const name = tableName(req.params.table);
    const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify({ records: [{ fields: req.body.fields || {} }], typecast: true }),
    });
    const rec = body.records[0];
    res.json({ id: rec.id, ...rec.fields });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// ---- Synchro Shopify -> Airtable (bouton Actualiser + intervalle optionnel) ----
let syncRunning = null;
function runSync() {
  if (!syncRunning) syncRunning = syncShopify().finally(() => { syncRunning = null; });
  return syncRunning;
}
app.post('/api/sync-shopify', async (_req, res) => {
  try { res.json(await runSync()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
if (Number(process.env.SYNC_INTERVAL_MIN) > 0) {
  setInterval(() => runSync().catch(e => console.error('sync', e.message)), Number(process.env.SYNC_INTERVAL_MIN) * 60000);
}

app.listen(PORT, () => {
  console.log(`CRM Exoboost sur http://localhost:${PORT}`);
  if (!API_KEY) console.warn('ATTENTION : AIRTABLE_API_KEY manquante dans .env');
});
