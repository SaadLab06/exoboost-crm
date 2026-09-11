/* Portail Lumecav (edl-public.html + /api/edl-public/*), routes publiques bout-en-bout
 * sur de VRAIES locations, remise en etat a la fin (meme discipline que test-signature.js
 * et test-write.js). Le risque ici n'est pas cosmetique : ce sont des routes SANS session,
 * ouvertes a qui a le lien. Ce test verifie surtout qu'on ne peut PAS s'en servir pour
 * toucher le dossier d'une AUTRE location, meme en devinant un id de brouillon.
 *
 * Usage : node test-edl-public.js
 */
'use strict';
require('dotenv').config({ quiet: true });
const { spawn } = require('child_process');
const assert = require('assert');
const { RETOUR } = require('./public/etat-des-lieux.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

const PORT = 3099;
const BASE = `http://127.0.0.1:${PORT}`;
const AT = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}`;
const atHead = { Authorization: `Bearer ${process.env.AIRTABLE_API_KEY}`, 'Content-Type': 'application/json' };
const TABLE_EDL = encodeURIComponent('ETATS DES LIEUX');
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), ENVOI_ACTIF: '' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Volontairement SANS cookie de session : c'est le point du portail, Lumecav n'en a pas.
const api = (p, opt = {}) => fetch(BASE + p, { ...opt, headers: { 'Content-Type': 'application/json', ...opt.headers } });
const cleanup = [];

(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(BASE + '/login.html'); break; } catch { await sleep(150); } }

  const boot = await (await fetch(`${AT}/LOCATIONS?maxRecords=5`, { headers: atHead })).json();
  const locs = boot.records || [];
  assert.ok(locs.length >= 2, 'il faut au moins 2 locations reelles pour ce test');
  const [locA, locB] = locs;
  console.log(`\n# bootstrap public, sur ${locA.fields['Référence'] || locA.id}`);

  const dA = await api(`/api/edl-public/${locA.id}/aller`);
  const bA = await dA.json();
  check('GET edl-public repond SANS session (page publique)', dA.status === 200);
  check('la location revient avec sa reference', bA.loc && bA.loc.id === locA.id);
  check('dejaEnCours est explicite (objet ou null), jamais undefined', 'dejaEnCours' in bA);

  const r404 = await api('/api/edl-public/recInexistant000000/aller');
  check('un id de location inconnu rend 404, pas un plantage', r404.status === 404);

  console.log('\n# ecriture : Location forcee au lien, jamais a ce que le corps propose');
  const rPost = await api(`/api/edl-public/${locA.id}`, {
    method: 'POST',
    body: JSON.stringify({ fields: { 'Sens': 'Aller', 'Statut': 'Brouillon', 'Location': [locB.id] } }),
  });
  const bPost = await rPost.json();
  check('la creation reussit', rPost.ok && !!bPost.id);
  cleanup.push(() => fetch(`${AT}/${TABLE_EDL}/${bPost.id}`, { method: 'DELETE', headers: atHead }));
  check('Location ecrite = celle du LIEN (locA), pas celle envoyee dans le corps (locB)',
    (bPost['Location'] || [])[0] === locA.id);

  console.log('\n# isolation entre locations : le point de securite de ce portail');
  const rCrossPatch = await api(`/api/edl-public/${locB.id}/${bPost.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ fields: { 'Statut': 'Validé' } }),
  });
  check('patcher la fiche de locA via le lien de locB est refuse (404), pas une ecriture silencieuse',
    rCrossPatch.status === 404);

  const relu1 = await (await fetch(`${AT}/${TABLE_EDL}/${bPost.id}`, { headers: atHead })).json();
  check('le Statut n a pas bouge apres la tentative croisee refusee', relu1.fields['Statut'] === 'Brouillon');

  // Snapshot AVANT le PATCH qui valide, pas apres : c'est ce PATCH qui journalise, et locA
  // est un dossier REEL qui peut deja porter d'anciennes lignes « Carton prêt »/« Contrôlé »
  // (Gauthier, 11/09). Seule la difference entre les deux releves est forcement la notre.
  //
  // Piege Airtable : {Location} DANS une filterByFormula resout la valeur AFFICHEE des
  // fiches liees (leur champ primaire), pas leur id — FIND(id, ARRAYJOIN({Location})) ne
  // matche donc jamais rien. On liste toute la table (56 lignes aujourd'hui, sans commune
  // mesure avec une pagination reelle) et on filtre cote client sur le vrai tableau d'ids,
  // exactement comme le fait le serveur lui-meme (etatDesLieuxRetourDe et consorts).
  async function toutesCommunications() {
    let records = [], offset;
    do {
      const url = new URL(`${AT}/COMMUNICATIONS`);
      url.searchParams.set('pageSize', '100');
      if (offset) url.searchParams.set('offset', offset);
      const body = await (await fetch(url, { headers: atHead })).json();
      records = records.concat(body.records || []);
      offset = body.offset;
    } while (offset);
    return records.filter(r => (r.fields['Location'] || [])[0] === locA.id);
  }
  const nouvellesLignes = async (avant) => (await toutesCommunications()).filter(r => !avant.has(r.id));
  const avantAller = new Set((await toutesCommunications()).map(r => r.id));

  const rOwnPatch = await api(`/api/edl-public/${locA.id}/${bPost.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ fields: { 'Statut': 'Validé' } }),
  });
  check('patcher via le BON lien (locA) reussit', rOwnPatch.ok);
  const relu2 = await (await fetch(`${AT}/${TABLE_EDL}/${bPost.id}`, { headers: atHead })).json();
  check('le Statut est bien passe a Valide', relu2.fields['Statut'] === 'Validé');

  console.log('\n# effet de bord (Gauthier, 11/09) : valider journalise automatiquement');
  // bPost (deja valide juste au-dessus) est un Aller : la ligne "Carton prêt" est deja partie.
  const lignesAller = await nouvellesLignes(avantAller);
  check('valider un EDL Aller ecrit "Carton prêt" dans le journal, tout seul',
    lignesAller.length === 1 && lignesAller[0].fields['Titre'] === 'Carton prêt'
    && lignesAller[0].fields['Canal'] === 'Action');
  for (const r of lignesAller) cleanup.push(() => fetch(`${AT}/COMMUNICATIONS/${r.id}`, { method: 'DELETE', headers: atHead }));

  console.log('\n# effet de bord (Gauthier, 11/09) : le retour journalise ET bascule le dossier');
  const etapeAvant = (await (await fetch(`${AT}/LOCATIONS/${locA.id}`, { headers: atHead })).json()).fields['Étape'];
  cleanup.push(() => fetch(`${AT}/LOCATIONS/${locA.id}`, {
    method: 'PATCH', headers: atHead, body: JSON.stringify({ fields: { 'Étape': etapeAvant } }),
  }));

  async function validerRetour(conclusion) {
    const avant = new Set((await toutesCommunications()).map(r => r.id));
    const rPost2 = await api(`/api/edl-public/${locA.id}`, {
      method: 'POST',
      body: JSON.stringify({ fields: { 'Sens': 'Retour', 'Statut': 'Brouillon', 'Conclusion': conclusion } }),
    });
    const bPost2 = await rPost2.json();
    cleanup.push(() => fetch(`${AT}/${TABLE_EDL}/${bPost2.id}`, { method: 'DELETE', headers: atHead }));
    await api(`/api/edl-public/${locA.id}/${bPost2.id}`, {
      method: 'PATCH', body: JSON.stringify({ fields: { 'Statut': 'Validé' } }),
    });
    const lignes = await nouvellesLignes(avant);
    for (const r of lignes) cleanup.push(() => fetch(`${AT}/COMMUNICATIONS/${r.id}`, { method: 'DELETE', headers: atHead }));
    const loc = await (await fetch(`${AT}/LOCATIONS/${locA.id}`, { headers: atHead })).json();
    return { lignes, etape: loc.fields['Étape'] };
  }

  const conforme = await validerRetour(RETOUR.conclusion.options[0]);
  check('retour conforme journalise "Contrôlé"',
    conforme.lignes.length === 1 && conforme.lignes[0].fields['Titre'] === 'Contrôlé');
  check('retour conforme bascule le dossier en "9. Clôturée" (colonne 11)', conforme.etape === '9. Clôturée');

  const nonConforme = await validerRetour(RETOUR.conclusion.options[1]);
  check('retour non conforme journalise aussi "Contrôlé"',
    nonConforme.lignes.length === 1 && nonConforme.lignes[0].fields['Titre'] === 'Contrôlé');
  check('retour non conforme bascule le dossier en "Litige état (9.1)" (colonne 12)',
    nonConforme.etape === 'Litige état (9.1)');

  console.log('\n# le QR (staff, pas Lumecav) reste derriere la session');
  const rQr = await api(`/api/edl-qr/${locA.id}/aller`);
  check('generer le QR sans session est refuse (401)', rQr.status === 401);

  console.log('\n# photo vers Drive, sur le vrai dossier partage');
  const PIXEL_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64');
  const rPhoto = await fetch(`${BASE}/api/edl-public/${locA.id}/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', 'X-Filename': 'pixel.png' },
    body: PIXEL_PNG,
  });
  const bPhoto = await rPhoto.json();
  check('l upload public reussit', rPhoto.ok && /^https:\/\/drive\.google\.com\//.test(bPhoto.url || ''));
  const idMatch = (bPhoto.url || '').match(/\/d\/([^/]+)|id=([^&]+)/);
  cleanup.push(() => require('./drive.js').supprimer((idMatch && (idMatch[1] || idMatch[2])) || ''));

  const rPhotoTexte = await fetch(`${BASE}/api/edl-public/${locA.id}/photo`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'pas une image',
  });
  check('un fichier non-image est refuse (400)', rPhotoTexte.status === 400);

  const rPhotoAuth = await fetch(`${BASE}/api/edl-photo`, {
    method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PIXEL_PNG,
  });
  check('l upload authentifie sans session est refuse (401)', rPhotoAuth.status === 401);

  console.log(`\n${ok} verifications OK au total.`);
})()
  .catch(e => { console.error('\n' + e.message); process.exitCode = 1; })
  .finally(async () => {
    console.log('\nremise en etat…');
    for (const fn of cleanup.reverse()) { try { await fn(); await sleep(220); } catch (e) { console.log('  nettoyage partiel : ' + e.message); } }
    console.log('base remise dans son etat initial.');
    srv.kill();
  });
