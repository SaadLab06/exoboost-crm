// Self-check: mapping d'une commande Shopify type (rental + caution + attributs cart).
const assert = require('assert');
const { mapOrder } = require('./shopify-sync');
const order = {
  name: '#1020', createdAt: '2026-08-19T18:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID',
  email: 'test@example.com', phone: null,
  totalPriceSet: { shopMoney: { amount: '599.00' } },
  customAttributes: [{ key: 'Dates', value: '21/08 → 28/08' }, { key: 'Modele', value: 'Hypershell X Pro' }, { key: 'Debut', value: '2026-08-21' }, { key: 'Fin', value: '2026-08-28' }, { key: 'Jours', value: '7' }, { key: 'Ref', value: 'sub_123' }],
  customer: { firstName: 'Jean', lastName: 'Test', email: 'test@example.com', phone: '+33600000000' },
  shippingAddress: { firstName: 'Jean', lastName: 'Test', address1: '1 rue X', zip: '33000', city: 'Bordeaux', phone: null },
  billingAddress: null,
  lineItems: { nodes: [
    { title: 'Location Hypershell X', variantTitle: 'Pro / 7 jours / Sans option', quantity: 1, variant: { selectedOptions: [{ name: 'Modèle', value: 'Pro' }, { name: 'Durée', value: '7 jours' }, { name: 'Option', value: 'Sans option' }] }, originalUnitPriceSet: { shopMoney: { amount: '299.00' } } },
    { title: 'Caution de garantie', variantTitle: 'Montant: 300', quantity: 1, variant: null, originalUnitPriceSet: { shopMoney: { amount: '300.00' } } },
  ] },
};
const m = mapOrder(order);
assert.equal(m.num, '1020');
assert.equal(m.client.Nom, 'Jean Test');
assert.equal(m.location['Référence'], '1020 - Test - Pro 7j');
assert.equal(m.location['Modèle commandé'], 'Hypershell X Pro');
assert.equal(m.location['Date début'], '2026-08-21');
assert.equal(m.location['Durée (jours)'], 7);
assert.equal(m.location['Prix location'], 299);
assert.equal(m.location['Caution'], 300);
assert.equal(m.location['Prix total'], 599);
// commande hors location ignorée
assert.equal(mapOrder({ ...order, customAttributes: [], lineItems: { nodes: [{ title: 'Hypershell X Go', variantTitle: null, quantity: 1, variant: null, originalUnitPriceSet: { shopMoney: { amount: '999' } } }] } }), null);
const { parseDatesFr } = require('./shopify-sync');
assert.deepEqual(parseDatesFr('3 au 10 août 2026'), ['2026-08-03','2026-08-10']);
assert.deepEqual(parseDatesFr('16 au 19 juillet 2026'), ['2026-07-16','2026-07-19']);
assert.deepEqual(parseDatesFr('30 juillet au 2 août 2026'), ['2026-07-30','2026-08-02']);
assert.deepEqual(parseDatesFr('1er au 3 Septembre 2026'), ['2026-09-01','2026-09-03']);
assert.deepEqual(parseDatesFr('n/a'), []);
// Mois du debut omis a cheval sur deux mois — cas reel #1018, lu en 30/09 -> 06/09 avant correction
assert.deepEqual(parseDatesFr('30 au 6 septembre 2026'), ['2026-08-30','2026-09-06']);
assert.deepEqual(parseDatesFr('28 au 2 mars 2026'), ['2026-02-28','2026-03-02']);
assert.deepEqual(parseDatesFr('30 au 4 janvier 2027'), ['2026-12-30','2027-01-04']); // annee reculee
assert.deepEqual(parseDatesFr('6 au 30 septembre 2026'), ['2026-09-06','2026-09-30']); // meme mois, inchange
// #1018 de bout en bout : la duree suit le variant facture, jamais une valeur negative
const c1018 = mapOrder({ ...order, name: '#1018',
  customAttributes: [{ key: 'Dates', value: '30 au 6 septembre 2026' }, { key: 'Modele', value: 'Hypershell X Ultra' }],
  customer: { firstName: 'Henri', lastName: 'Bensadoun', email: 'hb60@example.com', phone: null },
  lineItems: { nodes: [
    { title: 'Location Exosquelette Hypershell', variantTitle: 'Ultra / 7 jours / Sans Option', quantity: 1, originalUnitPriceSet: { shopMoney: { amount: '460.00' } } },
    { title: 'Caution de garantie', variantTitle: '1200', quantity: 1, originalUnitPriceSet: { shopMoney: { amount: '1200.00' } } },
  ] } });
assert.equal(c1018.location['Date début'], '2026-08-30');
assert.equal(c1018.location['Date fin prévue'], '2026-09-06');
assert.equal(c1018.location['Durée (jours)'], 7);
assert.equal(c1018.location['Référence'], '1018 - Bensadoun - Ultra 7j');
// ancienne commande : pas de Debut/Fin, seulement "Dates"
const old = mapOrder({ ...order, customAttributes: [{ key: 'Dates', value: '3 au 10 août 2026' }, { key: 'Modele', value: 'Hypershell X Pro' }] });
assert.equal(old.location['Date début'], '2026-08-03'); assert.equal(old.location['Date fin prévue'], '2026-08-10'); assert.equal(old.location['Durée (jours)'], 7);
assert.equal(mapOrder({ ...order, displayFinancialStatus: 'EXPIRED' }), null);
console.log('mapping OK');
console.log(JSON.stringify(m.location, null, 1));
