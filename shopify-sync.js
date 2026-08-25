/* Synchro Shopify -> Airtable (CLIENTS + LOCATIONS).
 * Usage : node shopify-sync.js            (run manuel, lit .env)
 *         require('./shopify-sync').syncShopify()   (depuis server.js)
 * Règles : idempotent (clé = N° commande), ne remplit que les champs vides
 *          en mise à jour -> n'écrase jamais une saisie manuelle.
 */
'use strict';
require('dotenv').config();
const { machineProposee } = require('./public/rental');

const SHOP = (process.env.SHOPIFY_SHOP || 'exoskeletonworld').replace(/\.myshopify\.com$/, '');
const API_VERSION = process.env.SHOPIFY_API_VERSION || '2026-07';
const SINCE_DAYS = Number(process.env.SHOPIFY_SINCE_DAYS || 60);
const AT_KEY = process.env.AIRTABLE_API_KEY;
const AT_BASE = process.env.AIRTABLE_BASE_ID || 'app7tXpjXMPS5vRni';
const AT = `https://api.airtable.com/v0/${AT_BASE}`;

// ---------- Shopify auth ----------
let cachedToken = null; // { token, exp }
async function shopifyToken() {
  if (process.env.SHOPIFY_ACCESS_TOKEN) return process.env.SHOPIFY_ACCESS_TOKEN;
  if (cachedToken && Date.now() < cachedToken.exp) return cachedToken.token;
  const { SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET } = process.env;
  if (!SHOPIFY_CLIENT_ID || !SHOPIFY_CLIENT_SECRET) {
    throw new Error('Renseigner SHOPIFY_ACCESS_TOKEN ou SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET dans .env');
  }
  // Client credentials grant (apps du Dev Dashboard) : jeton valable 24 h, renouvelé ici.
  const res = await fetch(`https://${SHOP}.myshopify.com/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: SHOPIFY_CLIENT_ID, client_secret: SHOPIFY_CLIENT_SECRET }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`Shopify token ${res.status}: ${JSON.stringify(body)}`);
  cachedToken = { token: body.access_token, exp: Date.now() + ((body.expires_in || 86400) - 300) * 1000 };
  return cachedToken.token;
}

async function shopifyGraphQL(query, variables) {
  const token = await shopifyToken();
  const res = await fetch(`https://${SHOP}.myshopify.com/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors) throw new Error(`Shopify ${res.status}: ${JSON.stringify(body.errors || body)}`);
  return body.data;
}

const ORDERS_QUERY = `
query($cursor: String, $q: String) {
  orders(first: 100, after: $cursor, query: $q, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus
      email phone
      totalPriceSet { shopMoney { amount } }
      customAttributes { key value }
      customer { firstName lastName email phone }
      shippingAddress { firstName lastName company address1 address2 zip city phone }
      billingAddress { firstName lastName phone }
      lineItems(first: 20) {
        nodes {
          title variantTitle quantity
          originalUnitPriceSet { shopMoney { amount } }
        }
      }
    }
  }
}`;

async function fetchOrders() {
  const since = new Date(Date.now() - SINCE_DAYS * 86400000).toISOString().slice(0, 10);
  const q = `created_at:>=${since}`;
  let cursor = null, all = [];
  do {
    const data = await shopifyGraphQL(ORDERS_QUERY, { cursor, q });
    all = all.concat(data.orders.nodes);
    cursor = data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor : null;
  } while (cursor);
  return all;
}

// ---------- Airtable helpers ----------
const atHeaders = { Authorization: `Bearer ${AT_KEY}`, 'Content-Type': 'application/json' };
async function atFetch(url, options = {}) {
  const res = await fetch(url, { ...options, headers: atHeaders });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Airtable ${res.status}: ${body?.error?.message || JSON.stringify(body)}`);
  return body;
}
async function atListAll(table) {
  let records = [], offset;
  do {
    const url = new URL(`${AT}/${encodeURIComponent(table)}`);
    url.searchParams.set('pageSize', '100');
    if (offset) url.searchParams.set('offset', offset);
    const body = await atFetch(url);
    records = records.concat(body.records);
    offset = body.offset;
  } while (offset);
  return records;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function atWrite(table, method, records) {
  const out = [];
  for (let i = 0; i < records.length; i += 10) {
    const body = await atFetch(`${AT}/${encodeURIComponent(table)}`, {
      method, body: JSON.stringify({ records: records.slice(i, i + 10), typecast: true }),
    });
    out.push(...body.records);
    await sleep(250); // 5 req/s max
  }
  return out;
}

// ---------- Mapping ----------
const MODEL_RE = /\b(go|pro|carbon|ultra)\b/i;
// Tarif Option Sérénité au moment de la commande (configurateur location-configurator.liquid).
// Stocké tel quel : si le tarif change, les anciennes commandes gardent le leur.
const SERENITE = { go: 39, pro: 39, carbon: 49, ultra: 49 };
const norm = s => String(s || '').trim().toLowerCase();
const fold = s => norm(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const words = s => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
const MOIS = ['janvier','fevrier','mars','avril','mai','juin','juillet','aout','septembre','octobre','novembre','decembre'];
// "3 au 10 aout 2026" / "30 juillet au 2 aout 2026" / "16 au 19 juillet 2026" -> [debut, fin] en YYYY-MM-DD
function parseDatesFr(txt) {
  const m = fold(txt).match(/(\d{1,2})(?:er)?\s*([a-z]+)?\s*(\d{4})?\s*au\s*(\d{1,2})(?:er)?\s*([a-z]+)\s*(\d{4})/);
  if (!m) return [];
  const mi = name => MOIS.findIndex(x => name && (x === name || (name.length >= 4 && x.startsWith(name.slice(0, 4)))));
  const m2 = mi(m[5]); if (m2 < 0) return [];
  let m1 = m[2] ? mi(m[2]) : m2; if (m1 < 0) return [];
  const y2 = Number(m[6]);
  let y1 = Number(m[3] || m[6]);
  /* Le theme omet TOUJOURS le mois du debut : "22 au 24 aout 2026" se lit bien, mais
     "30 au 6 septembre 2026" veut dire 30 AOUT -> 6 septembre. Sans mois explicite, un
     jour de debut superieur au jour de fin designe le mois precedent. Sans cette regle,
     #1018 est entree le 25/08 en 30/09 -> 06/09, soit une duree de -24 jours, et la
     location n'apparait nulle part sur le planning. */
  if (!m[2] && Number(m[1]) > Number(m[4])) { m1 = (m2 + 11) % 12; if (m2 === 0) y1 = y2 - 1; }
  const ymd = (y, mo, d) => `${y}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const debut = ymd(y1, m1, m[1]), fin = ymd(y2, m2, m[4]);
  // ponytail: une periode a l'envers est une lecture ratee. Mieux vaut vide que faux :
  // un champ vide se voit et la synchro le remplira, une date fausse passe inapercue.
  return fin < debut ? [] : [debut, fin];
}
const cap = s => s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : '';
function attr(order, key) { return (order.customAttributes.find(a => a.key === key) || {}).value || ''; }
function isRentalLine(li) {
  return /location/i.test(li.title) || /jours?/i.test(li.variantTitle || '');
}
function isCautionLine(li) { return /caution/i.test(li.title); }

function mapOrder(order) {
  const rental = order.lineItems.nodes.find(isRentalLine);
  const cautions = order.lineItems.nodes.filter(isCautionLine);
  if (!rental && !attr(order, 'Debut')) return null; // pas une location
  if (['EXPIRED', 'VOIDED'].includes(order.displayFinancialStatus)) return null; // jamais payée (test / abandon)

  const c = order.customer || {};
  const ship = order.shippingAddress || {};
  const bill = order.billingAddress || {};
  const first = c.firstName || ship.firstName || bill.firstName || '';
  const last = c.lastName || ship.lastName || bill.lastName || '';
  const nom = `${first} ${last}`.trim() || order.email || order.name;
  const email = (c.email || order.email || '').trim();
  const phone = c.phone || order.phone || ship.phone || bill.phone || '';

  const modelSrc = attr(order, 'Modele') || rental?.variantTitle || '';
  const mShort = (modelSrc.match(MODEL_RE) || [])[1];
  const modele = mShort ? `Hypershell X ${cap(mShort)}` : '';

  let debut = attr(order, 'Debut'), fin = attr(order, 'Fin');
  if (!debut || !fin) [debut, fin] = parseDatesFr(attr(order, 'Dates'));
  let jours = Number(attr(order, 'Jours')) || 0;
  if (!jours && debut && fin) jours = Math.round((new Date(fin) - new Date(debut)) / 86400000);
  // <= 0 et pas !jours : une duree negative vient d'une periode mal lue, le variant facture tranche.
  if (jours <= 0) jours = Number((String(rental?.variantTitle || '').match(/(\d+)\s*j/i) || [])[1]) || 0;

  /* Le variant porte ce qui a ETE FACTURE : "Ultra / 2 jours / Avec Option".
     On s'appuie dessus et non sur l'attribut Modele, qui peut etre reecrit a la main
     (ex. #1006 : "Hypershell X Carbon (surclassement ... modele X Pro)" alors que le
     client a paye un Pro). Un surclassement ne doit pas changer le tarif facture. */
  const billed = ((rental?.variantTitle || '').split('/')[0].match(MODEL_RE) || [])[1];
  const serenite = /avec\s*option/i.test(rental?.variantTitle || '');
  const montantSerenite = serenite && billed ? (SERENITE[billed.toLowerCase()] || 0) : 0;

  const num = String(order.name || '').replace(/\D/g, '');
  const prixLoc = rental ? Number(rental.originalUnitPriceSet.shopMoney.amount) * rental.quantity : 0;
  const caution = cautions.reduce((s, li) => s + Number(li.originalUnitPriceSet.shopMoney.amount) * li.quantity, 0);
  const total = Number(order.totalPriceSet.shopMoney.amount);

  const adresse = [ship.company, ship.address1, ship.address2, [ship.zip, ship.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const notes = [
    `Shopify ${order.name} du ${order.createdAt.slice(0, 10)} · paiement ${order.displayFinancialStatus}`,
    adresse ? `Livraison : ${adresse}` : '',
    phone ? `Tél : ${phone}` : '',
    attr(order, 'Ref') ? `Ref éligibilité : ${attr(order, 'Ref')}` : '',
  ].filter(Boolean).join('\n');

  return {
    num, cancelled: !!order.cancelledAt,
    client: { Nom: nom, 'Prénom': first || undefined, Email: email, 'Téléphone': phone, Adresse: adresse || undefined, first, last },
    location: {
      'N° commande': num,
      // Miroir du statut Shopify. Sert au calcul du statut parc : ce qui rend une
      // location valide, c'est le paiement accepte (decision de Lukas du 22/08).
      'Statut paiement': order.displayFinancialStatus || undefined,
      'Référence': `${num} - ${last || first || nom} - ${mShort ? cap(mShort) : modele || 'Location'}${jours ? ` ${jours}j` : ''}`,
      'Modèle commandé': modele || undefined,
      'Date début': debut || undefined,
      'Date fin prévue': fin || undefined,
      'Durée (jours)': jours || undefined,
      'Prix location': prixLoc || undefined,
      'Option Sérénité': serenite,
      'Montant Option Sérénité': montantSerenite || undefined,
      'Caution': caution || undefined,
      'Prix total': total || undefined,
      'Notes': notes,
    },
  };
}

const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null));
const isEmpty = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

/* La regle generale est : en mise a jour, on ne remplit que les champs vides, pour ne
 * jamais ecraser une saisie manuelle (Etape, Notes, Machine). Exception etroite pour les
 * champs qui ne sont qu'un miroir de Shopify et que personne ne saisit a la main : les
 * laisser se figer a leur premiere valeur serait un bug. #1009 est passee de PAID a
 * PARTIALLY_REFUNDED, et le statut parc se calcule sur cette valeur.
 * N'ajouter ici que des champs dont Shopify est la seule source de verite. */
const ALWAYS_REFRESH = new Set(['Statut paiement']);

// ---------- Sync ----------
/* Shopify n'a pas de quota mensuel, Airtable si (1 000 appels/mois en plan gratuit).
 * Donc avant de toucher Airtable, une question a Shopify : y a-t-il une commande
 * modifiee depuis le dernier passage ? Non -> zero appel Airtable. La boutique fait
 * une commande tous les trois ou quatre jours : la quasi-totalite des passages du
 * timer s'arrete ici. Chevauchement de 10 min pour ne pas rater une commande arrivee
 * pendant le passage precedent. En memoire seulement : au redemarrage, passage complet. */
let dernierPassage = null;
async function rienDeNeuf() {
  if (!dernierPassage) return false;
  const depuis = new Date(new Date(dernierPassage).getTime() - 10 * 60000).toISOString();
  const data = await shopifyGraphQL(
    `query($q: String) { orders(first: 1, query: $q) { nodes { id } } }`,
    { q: `updated_at:>='${depuis}'` });
  return data.orders.nodes.length === 0;
}

async function syncShopify({ log = console.log } = {}) {
  if (!AT_KEY) throw new Error('AIRTABLE_API_KEY manquante');
  const debut = new Date().toISOString();
  if (await rienDeNeuf()) {
    return { clientsCreated: 0, clientsUpdated: 0, locCreated: 0, locUpdated: 0, skipped: true };
  }
  const orders = await fetchOrders();
  const mapped = orders.map(mapOrder).filter(Boolean);
  log(`Shopify : ${orders.length} commandes (${SINCE_DAYS} j), ${mapped.length} locations`);

  const [clients, locations] = await Promise.all([atListAll('CLIENTS'), atListAll('LOCATIONS')]);
  const byEmail = new Map(), byName = new Map();
  for (const r of clients) {
    if (r.fields.Email) byEmail.set(norm(r.fields.Email), r);
    if (r.fields.Nom) byName.set(fold(r.fields.Nom), r);
  }
  // Rapprochement tolérant : sans accents/casse, nom de famille présent et (prénom présent ou fiche courte type "Larose", "Gauthier (client)")
  const findClientByName = (first, last) => {
    const f = fold(first), l = fold(last);
    if (!l) return null;
    return clients.find(r => { const w = words(r.fields.Nom); return w.includes(l) && (w.includes(f) || w.length <= 2); }) || null;
  };
  const locByNum = new Map(locations.filter(r => r.fields['N° commande']).map(r => [String(r.fields['N° commande']).replace(/\D/g, ''), r]));
  // Lignes saisies à la main sans N° commande ("Larose - Pro") : rapprochées par nom de famille dans la Référence
  const locNoNum = locations.filter(r => !r.fields['N° commande']);
  const findLocByName = last => { const l = fold(last); return l && locNoNum.find(r => words(r.fields['Référence']).includes(l)) || null; };

  const stats = { clientsCreated: 0, clientsUpdated: 0, locCreated: 0, locUpdated: 0 };

  // 1) clients : trouver ou créer
  const clientCreates = [], clientPatches = [];
  for (const m of mapped) {
    const { first, last, ...fields } = m.client;
    let rec = (fields.Email && byEmail.get(norm(fields.Email))) || byName.get(fold(fields.Nom)) || findClientByName(first, last);
    if (rec) {
      const patch = clean(Object.fromEntries(Object.entries(fields).filter(([k, v]) => isEmpty(rec.fields[k]) && v)));
      delete patch.Nom; // on ne renomme jamais un client existant
      if (Object.keys(patch).length && !clientPatches.some(c => c.id === rec.id)) clientPatches.push({ id: rec.id, fields: patch });
      m.clientId = rec.id;
    } else {
      m._newKey = fold(fields.Nom);
      if (!clientCreates.some(c => fold(c.fields.Nom) === m._newKey)) clientCreates.push({ fields: clean(fields) });
    }
  }
  if (clientPatches.length) { await atWrite('CLIENTS', 'PATCH', clientPatches); stats.clientsUpdated = clientPatches.length; }
  if (clientCreates.length) {
    const created = await atWrite('CLIENTS', 'POST', clientCreates);
    stats.clientsCreated = created.length;
    for (const r of created) byName.set(fold(r.fields.Nom), r);
    for (const m of mapped) if (!m.clientId) m.clientId = byName.get(m._newKey)?.id;
  }

  // 2) locations : upsert par N° commande, remplissage des vides uniquement
  const locCreates = [], locPatches = [];
  /* Attribution automatique sur les NOUVELLES locations : meme regle que le CRM
   * (rental.js, fenetre J-3 -> J+2, moins utilisee d'abord). Le calendrier des occupations
   * doit inclure les creations de ce meme passage, sinon deux commandes du meme modele
   * arrivees ensemble recevraient la meme machine. Chaque attribution laisse une ligne
   * Action dans COMMUNICATIONS : visible sur la carte, corrigeable dans le volet. */
  const flotte = mapped.some(m => !locByNum.get(m.num) && !findLocByName(m.client.last))
    ? (await atListAll('FLOTTE')).map(r => ({ id: r.id, ...r.fields })) : [];
  const calendrier = locations.map(r => ({ id: r.id, ...r.fields }));
  const actionsAttribution = [];
  for (const m of mapped) {
    const existing = locByNum.get(m.num) || findLocByName(m.client.last);
    if (existing && !existing.fields['N° commande']) locNoNum.splice(locNoNum.indexOf(existing), 1); // une seule fois
    const fields = clean({ ...m.location, Client: m.clientId ? [m.clientId] : undefined });
    if (!existing) {
      fields['Étape'] = m.cancelled ? 'Annulée' : '1. Commande';
      /* Uniquement si la location n'est pas encore partie : une commande ancienne qui
       * (re)apparait dans Airtable a deja expedie une unite que Shopify ne connait pas,
       * l'attribuer par calendrier fabriquerait un historique faux (cas du carnet de
       * Lukas : #1012 vendue Go, partie Pro 2 en substitution). */
      const aVenir = String(fields['Date début'] || '') >= new Date().toISOString().slice(0, 10);
      const machine = (m.cancelled || !aVenir) ? null : machineProposee(fields, flotte, calendrier);
      if (machine) {
        fields['Machine envoyée'] = [machine.id];
        calendrier.push({ id: 'tmp-' + m.num, ...fields });
        actionsAttribution.push({ num: m.num, machine });
      }
      locCreates.push({ fields });
    } else {
      /* `v !== false` : une case a cocher DECOCHEE est absente de `fields` cote Airtable.
         isEmpty(undefined) est donc vrai et la synchro reecrivait `false` par-dessus rien,
         a chaque passage, pour toujours. Sept locations sur douze etaient repatchees toutes
         les 15 minutes sans qu'aucune valeur ne change. */
      const patch = Object.fromEntries(Object.entries(fields).filter(
        ([k, v]) => ALWAYS_REFRESH.has(k) ? existing.fields[k] !== v : isEmpty(existing.fields[k]) && v !== false));
      if (m.cancelled && existing.fields['Étape'] !== 'Annulée') patch['Étape'] = 'Annulée';
      if (Object.keys(patch).length) locPatches.push({ id: existing.id, fields: patch });
    }
  }
  if (locCreates.length) {
    const crees = await atWrite('LOCATIONS', 'POST', locCreates);
    stats.locCreated = locCreates.length;
    // La trace d'attribution pointe la location creee : on la retrouve par N° commande.
    const traces = actionsAttribution.map(a => {
      const rec = crees.find(r => String(r.fields['N° commande'] || '') === a.num);
      return rec ? { fields: {
        'Titre': `Machine attribuée : ${a.machine['Nom']}`,
        'Canal': 'Action', 'Statut': 'Fait', 'Par': 'Synchro',
        'Date': new Date().toISOString(),
        'Contenu': `Attribution automatique à la création de la commande : seule règle du calendrier (modèle facturé, libre sur la fenêtre J-3 → J+2, la moins utilisée). À corriger dans le volet location si une autre unité part réellement.`,
        'Location': [rec.id],
      } } : null;
    }).filter(Boolean);
    if (traces.length) await atWrite('COMMUNICATIONS', 'POST', traces);
  }
  if (locPatches.length) { await atWrite('LOCATIONS', 'PATCH', locPatches); stats.locUpdated = locPatches.length; }

  log(`Airtable : clients +${stats.clientsCreated} / ~${stats.clientsUpdated}, locations +${stats.locCreated} / ~${stats.locUpdated}`);
  // Seulement apres un passage COMPLET : si l'ecriture Airtable a echoue plus haut, le
  // prochain passage doit tout refaire, pas se croire a jour.
  dernierPassage = debut;
  return stats;
}

module.exports = { syncShopify, mapOrder, fetchOrders, parseDatesFr };

if (require.main === module) {
  syncShopify().then(s => { console.log('OK', s); }).catch(e => { console.error('ERREUR', e.message); process.exit(1); });
}
