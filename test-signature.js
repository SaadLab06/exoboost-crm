/* Systeme de signature de contrat : varsSignature/remplirHtml en pur (pas de reseau), puis
 * les deux routes publiques bout-en-bout sur une VRAIE location, remise en etat a la fin
 * (meme discipline que test-write.js).
 * Usage : node test-signature.js
 */
'use strict';
require('dotenv').config({ quiet: true });
const { spawn } = require('child_process');
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const Rental = require('./public/rental');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

console.log('# varsSignature() : les 15 variables du contrat V13');

// 'Nom' porte le nom COMPLET (cle de rapprochement Shopify), pas le seul nom de famille :
// c'est ce que la base reelle contient, un fixture avec un nom de famille seul aurait
// laisse passer le bug "Isabelle Isabelle Yung Serac" trouve en verifiant la page live.
const CLIENT = { 'Prénom': 'Henri', 'Nom': 'Henri Bensadoun', 'Adresse': '17 Allée Lucildo, 33600 Pessac', 'Email': 'henri@example.com', 'Téléphone': '0699887766' };
const MACHINE = { 'N° série': 'HSX-ULT-0007', 'Modèle': 'Hypershell X Ultra' };
const LOC = { 'Modèle commandé': 'Hypershell X Ultra', 'Date début': '2026-08-30', 'Date fin prévue': '2026-09-06', 'Durée (jours)': 7, 'Prix location': 462, 'Option Sérénité': true };

const v1 = Rental.varsSignature(LOC, CLIENT, MACHINE, null);
check('nom complet', v1.nom_prenom_locataire === 'Henri Bensadoun');
check('date_naissance abandonnee -> tiret, jamais {{...}} visible dans un vrai contrat', v1.date_naissance === '—');
check('numero_serie_batterie abandonnee -> tiret', v1.numero_serie_batterie === '—');
check('adresse/email/telephone du client', v1.adresse_locataire === CLIENT['Adresse'] && v1.email_locataire === CLIENT['Email'] && v1.telephone_locataire === CLIENT['Téléphone']);
check('numero de serie et modele viennent de la machine assignee', v1.numero_serie_appareil === 'HSX-ULT-0007' && v1.modele === 'Hypershell X Ultra');
check('dates au format francais', v1.date_debut === '30/08/2026' && v1.date_fin === '06/09/2026');
check('duree_jours lue directement sur la location', v1.duree_jours === 7);
check('loyer_total_ttc', v1.loyer_total_ttc === 462);
check('depot_garantie via Rental.cautionAttendue (Ultra + Option Serenite = reduit)', v1.depot_garantie === 600);
check('option_serenite_souscrite traduite en Oui/Non', v1.option_serenite_souscrite === 'Oui');
check('date_signature non signee -> placeholder lisible, pas de motif brise', v1.date_signature === '(à signer)');

const v2 = Rental.varsSignature(LOC, CLIENT, MACHINE, '2026-09-01T10:00:00.000Z');
check('date_signature une fois signee : vraie date francaise', v2.date_signature === '01/09/2026');

console.log('');
console.log('# remplir() : tolerance a l espace parasite ({{date_signature }})');

check('accolades sans espace : marche comme avant', Rental.remplir('{{modele}}', { modele: 'X' }) === 'X');
check('accolades AVEC espace (piege documente du contrat V13) : marche aussi maintenant',
  Rental.remplir('{{date_signature }}', { date_signature: '01/09/2026' }) === '01/09/2026');
check('variable vraiment absente reste visible (comportement inchange, pas d effacement silencieux)',
  Rental.remplir('{{inconnu}}', {}) === '{{inconnu}}');

console.log('');
console.log('# remplirHtml() : les valeurs sont echappees, jamais le gabarit');

const injection = "Jean <script>alert(1)</script> \"Test\" & Cie";
const gabaritTest = '<td>{{nom}}</td>';
const rendu = Rental.remplirHtml(gabaritTest, { nom: injection });
check('un < dans une valeur client ne devient jamais une balise', !rendu.includes('<script>'));
check('la valeur echappee reste lisible (contenu present, juste encode)', rendu.includes('Jean'));
check('les autres caracteres HTML sensibles sont aussi echappes', rendu.includes('&amp;') && rendu.includes('&quot;'));
check('le gabarit lui-meme (les balises voulues) reste intact', rendu.startsWith('<td>') && rendu.endsWith('</td>'));

console.log('');
console.log(ok + ' verifications pures OK. Passage au test reseau, sur une vraie location.');

/* ---------------------------------------------------------------------------------- */

const PORT = 3098;
const BASE = `http://127.0.0.1:${PORT}`;
const AT = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}`;
const atHead = { Authorization: `Bearer ${process.env.AIRTABLE_API_KEY}`, 'Content-Type': 'application/json' };
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), ENVOI_ACTIF: '' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Volontairement SANS cookie de session : ces deux routes doivent repondre a un client qui
// n'est jamais connecte au CRM. Un test qui se logerait d'abord ne prouverait rien.
const api = (p, opt = {}) => fetch(BASE + p, { ...opt, headers: { 'Content-Type': 'application/json', ...opt.headers } });
const cleanup = [];

(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(BASE + '/login.html'); break; } catch { await sleep(150); } }

  const boot = await (await fetch(`${AT}/LOCATIONS?maxRecords=50`, { headers: atHead })).json();
  const loc = (boot.records || []).find(r => r.fields['Client'] && r.fields['Machine envoyée'] && !r.fields['Signature statut']);
  assert.ok(loc, 'aucune location de test disponible (avec Client + Machine, non signee)');
  console.log(`\n# routes publiques, sur la location reelle ${loc.fields['Référence'] || loc.id}`);

  const avant = {
    'Signature statut': loc.fields['Signature statut'] ?? null,
    'Signature signée le': loc.fields['Signature signée le'] ?? null,
    'Signature IP': loc.fields['Signature IP'] ?? null,
    'Signature navigateur': loc.fields['Signature navigateur'] ?? null,
    'Signature empreinte': loc.fields['Signature empreinte'] ?? null,
    'Contrat PDF': loc.fields['Contrat PDF'] ?? null,
  };
  cleanup.push(() => fetch(`${AT}/LOCATIONS/${loc.id}`, { method: 'PATCH', headers: atHead, body: JSON.stringify({ fields: avant }) }));

  const d1 = await (await api(`/api/signature-data/${loc.id}`)).json();
  check('GET signature-data repond SANS session (page publique)', !d1.error);
  check('pas encore signe au depart', d1.dejaSignee === false);
  check('les 15 variables sont presentes', Object.keys(d1.vars).length >= 15);

  const r404 = await api('/api/signature-data/recInexistant000000');
  check('un id inconnu rend 404, pas un plantage', r404.status === 404);

  const rIncomplet = await api(`/api/signature/${loc.id}`, { method: 'POST', body: JSON.stringify({ lu: true, accepte: false }) });
  check('signer sans les DEUX cases est refuse (400), meme en POST direct sans passer par l ecran',
    rIncomplet.status === 400);

  const rSign = await api(`/api/signature/${loc.id}`, { method: 'POST', body: JSON.stringify({ lu: true, accepte: true }) });
  const bSign = await rSign.json();
  check('la signature reussit avec les deux cases', rSign.ok && bSign.ok === true);

  const relu = await (await fetch(`${AT}/LOCATIONS/${loc.id}`, { headers: atHead })).json();
  check('Signature statut ecrit a Signe', relu.fields['Signature statut'] === 'Signé');
  check('Signature signee le est un horodatage exploitable', !!Date.parse(relu.fields['Signature signée le']));
  check('Signature IP enregistree', !!relu.fields['Signature IP']);
  check('Signature empreinte est un SHA-256 (64 caracteres hexa)', /^[0-9a-f]{64}$/.test(relu.fields['Signature empreinte'] || ''));
  /* Depuis le 09/09 le champ porte le PDF lui-meme, plus la page de signature : celle-ci
   * renvoyait le client vers un ecran de signature deja consommee, pas vers un document
   * qu'il puisse garder. Le champ s'appelle « Contrat PDF », il contient un PDF. */
  check('Contrat PDF pointe vers le PDF du contrat, pas vers la page de signature',
    (relu.fields['Contrat PDF'] || '').includes(`/api/contrat/${loc.id}/pdf`));

  // L'empreinte doit correspondre a EXACTEMENT ce que varsSignature+remplirHtml produisent
  // pour cette location a cet instant : reproduit ici, doit matcher au caractere pres.
  const client = (await (await fetch(`${AT}/CLIENTS/${loc.fields['Client'][0]}`, { headers: atHead })).json()).fields;
  const machine = (await (await fetch(`${AT}/FLOTTE/${loc.fields['Machine envoyée'][0]}`, { headers: atHead })).json()).fields;
  const vars = Rental.varsSignature(relu.fields, client, machine, relu.fields['Signature signée le']);
  const gabarit = fs.readFileSync('./public/contrat-x-series-v13.html', 'utf8');
  const empreinteAttendue = crypto.createHash('sha256').update(Rental.remplirHtml(gabarit, vars), 'utf8').digest('hex');
  check('l empreinte stockee correspond exactement au contrat recalcule avec les memes fonctions',
    relu.fields['Signature empreinte'] === empreinteAttendue);

  const rDouble = await api(`/api/signature/${loc.id}`, { method: 'POST', body: JSON.stringify({ lu: true, accepte: true }) });
  check('re-signer une location deja signee est refuse (409), pas une deuxieme ecriture silencieuse',
    rDouble.status === 409);

  const d2 = await (await api(`/api/signature-data/${loc.id}`)).json();
  check('apres signature, dejaSignee = true', d2.dejaSignee === true);
  check('la date de signature relue correspond', d2.dateSignature === relu.fields['Signature signée le']);

  console.log(`\n${ok} verifications OK au total.`);
})()
  .catch(e => { console.error('\n' + e.message); process.exitCode = 1; })
  .finally(async () => {
    console.log('\nremise en etat…');
    for (const fn of cleanup.reverse()) { try { await fn(); await sleep(220); } catch (e) { console.log('  nettoyage partiel : ' + e.message); } }
    console.log('location de test remise dans son etat initial.');
    srv.kill();
  });
