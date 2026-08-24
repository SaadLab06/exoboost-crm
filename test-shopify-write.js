/* Les ecritures Shopify, et leur verrou.
 *
 * Transport injecte : aucun appel ne sort. Ce que ces tests verrouillent, c'est la
 * REQUETE construite, pas la reponse de Shopify, qui n'a jamais pu etre observee faute
 * du scope write_orders. Le jour ou le scope arrive, refaire une vraie passe.
 *
 * Deux verifications comptent plus que les autres :
 *   - rien ne part sans SHOPIFY_ECRITURE=1
 *   - notify est false sur un remboursement, sinon Shopify ecrit au client a notre place
 *
 * Usage : node test-shopify-write.js
 */
'use strict';
const assert = require('assert');
const W = require('./shopify-write.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

function espion(data) {
  const appels = [];
  const t = async (url, options) => {
    appels.push({ url, options, corps: JSON.parse(options.body) });
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  t.appels = appels;
  return t;
}

const ENV = { SHOPIFY_ECRITURE: '1', SHOPIFY_ACCESS_TOKEN: 'shpat_x', SHOPIFY_SHOP: 'exoskeletonworld', SHOPIFY_API_VERSION: '2026-07' };
const DRAFT_OK = { draftOrderCreate: { draftOrder: { id: 'gid://shopify/DraftOrder/1', name: '#D1', invoiceUrl: 'https://pay/x' }, userErrors: [] } };
const REFUND_OK = { refundCreate: { refund: { id: 'gid://shopify/Refund/1' }, userErrors: [] } };

(async () => {
  console.log('# le verrou');

  let t = espion(DRAFT_OK);
  let r = await W.creerLienPaiement({ montant: 100 }, { env: {}, transport: t });
  check('sans SHOPIFY_ECRITURE, aucun lien', r.cree === false);
  check('et aucun appel reseau', t.appels.length === 0);
  check('la raison est explicite', /SHOPIFY_ECRITURE/.test(r.raison));

  t = espion(REFUND_OK);
  r = await W.rembourserCaution({ orderId: 'gid://o/1', montant: 50, parentTransactionId: 'gid://t/1' }, { env: {}, transport: t });
  check('sans SHOPIFY_ECRITURE, aucun remboursement', r.rembourse === false && t.appels.length === 0);

  t = espion(DRAFT_OK);
  r = await W.creerLienPaiement({ montant: 100 }, { env: { SHOPIFY_ECRITURE: '1' }, transport: t });
  check('actif mais sans identifiants, rien ne part', r.cree === false && t.appels.length === 0);

  console.log('');
  console.log('# le lien de paiement');

  t = espion(DRAFT_OK);
  r = await W.creerLienPaiement({ montant: 200, email: 'a@b.fr', titre: 'Retard 2 jours', reference: '1011' }, { env: ENV, transport: t });
  check('le lien est cree', r.cree === true && r.lien === 'https://pay/x');
  // Le rappel qui evite un malentendu : creer un brouillon ne previent personne.
  check('la reponse rappelle que rien n a ete envoye', r.envoye === false);
  check('un seul appel', t.appels.length === 1);
  check('URL de l API correcte',
    t.appels[0].url === 'https://exoskeletonworld.myshopify.com/admin/api/2026-07/graphql.json');
  check('le jeton passe dans X-Shopify-Access-Token',
    t.appels[0].options.headers['X-Shopify-Access-Token'] === 'shpat_x');

  const input = t.appels[0].corps.variables.input;
  check('une seule ligne', input.lineItems.length === 1);
  // Forme verifiee par introspection le 24/08 : originalUnitPrice n'existe plus en 2026-07.
  check('le prix passe par originalUnitPriceWithCurrency',
    input.lineItems[0].originalUnitPriceWithCurrency.amount === '200'
    && input.lineItems[0].originalUnitPriceWithCurrency.currencyCode === 'EUR');
  check('la ligne ne demande pas de livraison', input.lineItems[0].requiresShipping === false);
  check('le titre est repris', input.lineItems[0].title === 'Retard 2 jours');
  check('la location est tracee en attribut', input.customAttributes[0].value === '1011');
  check('la commande est visible du client', input.visibleToCustomer === true);
  // Aucune trace d'un envoi : la mutation d'envoi n'est meme pas dans le fichier.
  check('la mutation utilisee est bien draftOrderCreate', /draftOrderCreate/.test(t.appels[0].corps.query));
  check('draftOrderInvoiceSend n est nulle part', !/draftOrderInvoiceSend/.test(W.M_DRAFT + W.M_REFUND));

  t = espion(DRAFT_OK);
  r = await W.creerLienPaiement({ montant: 0 }, { env: ENV, transport: t });
  check('un montant nul ne cree rien', r.cree === false && t.appels.length === 0);
  t = espion(DRAFT_OK);
  r = await W.creerLienPaiement({ montant: -5 }, { env: ENV, transport: t });
  check('un montant negatif non plus', r.cree === false && t.appels.length === 0);

  console.log('');
  console.log('# le remboursement');

  t = espion(REFUND_OK);
  r = await W.rembourserCaution({ orderId: 'gid://o/1', montant: 120.5, gateway: 'shopify_payments', parentTransactionId: 'gid://t/9' }, { env: ENV, transport: t });
  check('le remboursement passe', r.rembourse === true && r.montant === 120.5);
  const ri = t.appels[0].corps.variables.input;
  // LE test du fichier : notify a true ferait ecrire Shopify au client a notre place,
  // ce que la regle du 24/08 interdit. Il est force en dur, pas configurable.
  check('notify est false', ri.notify === false);
  check('la transaction est de type REFUND', ri.transactions[0].kind === 'REFUND');
  check('elle pointe la transaction d origine', ri.transactions[0].parentId === 'gid://t/9');
  check('le montant part en chaine, pas en flottant', ri.transactions[0].amount === '120.5');

  t = espion(REFUND_OK);
  r = await W.rembourserCaution({ orderId: 'gid://o/1', montant: 50 }, { env: ENV, transport: t });
  check('sans transaction d origine, rien ne part', r.rembourse === false && t.appels.length === 0);
  t = espion(REFUND_OK);
  r = await W.rembourserCaution({ montant: 50, parentTransactionId: 'gid://t/9' }, { env: ENV, transport: t });
  check('sans commande, rien ne part', r.rembourse === false && t.appels.length === 0);

  console.log('');
  console.log('# quand Shopify refuse');

  // Un userError arrive dans un HTTP 200. L'ignorer ferait passer un echec pour un succes.
  const REFUS = { draftOrderCreate: { draftOrder: null, userErrors: [{ field: ['input'], message: 'Access denied' }] } };
  r = await W.creerLienPaiement({ montant: 100 }, { env: ENV, transport: espion(REFUS) });
  check('un userErrors dans un 200 est un echec, pas un succes',
    r.cree === false && /Access denied/.test(r.raison));

  const casse = async () => ({ ok: false, status: 403, json: async () => ({ errors: 'no write_orders scope' }) });
  let leve = false;
  try { await W.creerLienPaiement({ montant: 100 }, { env: ENV, transport: casse }); } catch (e) { leve = /403/.test(e.message); }
  check('un 403 de Shopify remonte lisiblement', leve);

  console.log('');
  console.log('# etat affichable');
  check('coupe par defaut', W.etatEcriture({}).actif === false);
  check('le scope requis est nomme', W.etatEcriture({}).scopeRequis === 'write_orders');
  check('les deux verrous leves, actif', W.etatEcriture(ENV).actif === true);

  console.log('');
  console.log(ok + ' verifications OK. Aucun appel n a atteint Shopify.');
})().catch(e => { console.error(e); process.exit(1); });
