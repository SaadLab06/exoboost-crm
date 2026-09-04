/* Cree UNIQUEMENT les 7 champs LOCATIONS du systeme de signature, pas le reste de
 * add-airtable-fields.js (Etiquette aller/retour, Issue, Montant rachat... restent en
 * attente, personne n'a valide leur creation dans cette session).
 * Usage : node apply-signature-fields.js [--apply]   (sans --apply : simulation)
 */
'use strict';
require('dotenv').config({ quiet: true });
const { PLAN, appliquerChamps } = require('./add-airtable-fields');

const CHAMPS_SIGNATURE = new Set([
  'Signature statut', 'Signature envoyée le', 'Signature signée le', 'Contrat PDF',
  'Signature IP', 'Signature navigateur', 'Signature empreinte',
]);

const plan = { LOCATIONS: PLAN.LOCATIONS.filter(f => CHAMPS_SIGNATURE.has(f.name)) };
if (plan.LOCATIONS.length !== CHAMPS_SIGNATURE.size) {
  console.error(`Attendu ${CHAMPS_SIGNATURE.size} champs, trouve ${plan.LOCATIONS.length} dans PLAN.LOCATIONS.`);
  process.exit(1);
}

appliquerChamps(plan, { apply: process.argv.includes('--apply') })
  .catch(e => { console.error('ECHEC', e.message); process.exit(1); });
