/* Cree la table ABANDONS : source de {{prenom}}, {{modele}} et {{lien_checkout}}, les
 * seules variables qu'utilisent "SMS 0 - Relance" et "Email 0 - Relance" (verifie sur les
 * vrais modeles en base le 04/09). Table separee de LOCATIONS, decision documentee dans
 * docs/SESSION-2026-09-04.md §3 : un abandon n'a ni N° commande, ni paiement, ni unite, et
 * LOCATIONS est parcourue partout (Planning, Parc, calcul de retard) par du code qui ne
 * doit pas avoir a reconnaitre un faux dossier.
 *
 * Usage : node create-abandons-table.js [--apply]   (sans --apply : affiche le plan)
 */
'use strict';
require('dotenv').config({ quiet: true });

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const APPLY = process.argv.includes('--apply');
const h = { Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };

const TABLE = {
  name: 'ABANDONS',
  description: "Formulaire d'eligibilite commence mais commande jamais finalisee. Alimente "
    + "les relances SMS 0 / Email 0. Une ligne = un abandon ; 'Relance envoyée le' evite un "
    + "second envoi. Voir server.js pour le point d'entree qui ecrit ici.",
  fields: [
    { name: 'Prénom', type: 'singleLineText', description: '{{prenom}} des SMS 0 / Email 0' },
    { name: 'Email', type: 'email' },
    { name: 'Téléphone', type: 'phoneNumber' },
    { name: 'Modèle', type: 'singleLineText', description: '{{modele}} : ce que le visiteur configurait (Go/Pro/Carbon/Ultra)' },
    { name: 'Lien checkout', type: 'url', description: '{{lien_checkout}} : reprise de la commande Shopify' },
    { name: 'Date abandon', type: 'dateTime',
      options: { dateFormat: { name: 'european' }, timeFormat: { name: '24hour' }, timeZone: 'Europe/Paris' },
      description: "Horodatage de soumission du formulaire d'eligibilite, jamais suivi d'un paiement" },
    { name: 'Relance envoyée le', type: 'dateTime',
      options: { dateFormat: { name: 'european' }, timeFormat: { name: '24hour' }, timeZone: 'Europe/Paris' },
      description: 'Rempli par le moteur de relances des le premier envoi. Vide = pas encore relance' },
    { name: 'Source', type: 'singleLineText', description: "D'ou vient la ligne : eligibility-check, import manuel, etc." },
  ],
};

(async () => {
  const r = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, { headers: h });
  const schema = await r.json();
  if (!r.ok) throw new Error(`schema ${r.status}: ${JSON.stringify(schema)}`);

  if (schema.tables.some(t => t.name === TABLE.name)) {
    console.log(`= ${TABLE.name} existe deja, rien a faire.`);
    return;
  }

  if (!APPLY) {
    console.log(`+ ${TABLE.name} [${TABLE.fields.length} champs] (simulation)`);
    TABLE.fields.forEach(f => console.log(`    ${f.name} [${f.type}]`));
    console.log('\nRelancer avec --apply pour creer.');
    return;
  }

  const res = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, {
    method: 'POST', headers: h, body: JSON.stringify(TABLE),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`creation ${res.status}: ${JSON.stringify(body)}`);
  console.log(`+ ${TABLE.name} creee, id ${body.id}, ${TABLE.fields.length} champs.`);
})().catch(e => { console.error('ECHEC', e.message); process.exit(1); });
