/* Le suivi des colis. Transport injecte, aucun appel ne sort.
 *
 * Le cas qui compte : un numero que le transporteur ne connait pas encore ne doit
 * SURTOUT pas passer pour un colis rendu. Ce serait faire taire les relances d'une
 * location dont l'exosquelette est toujours chez le client.
 *
 * Usage : node test-suivi.js
 */
'use strict';
const assert = require('assert');
const S = require('./suivi.js');
const Rental = require('./public/rental.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

const ENV = { LAPOSTE_KEY: 'okapi-xxx' };
function espion(status, body) {
  const appels = [];
  const t = async (url, options) => { appels.push({ url, options }); return { ok: status < 400, status, json: async () => body }; };
  t.appels = appels;
  return t;
}
const colis = (code, isFinal) => ({ shipment: { isFinal: !!isFinal, event: [{ code, label: 'libelle ' + code, date: '2026-08-24T09:00:00+02:00' }] } });

(async () => {
  console.log('# le verrou');

  let t = espion(200, colis('DI1'));
  let r = await S.suivre('XY1', { env: {}, transport: t });
  check('sans LAPOSTE_KEY, rien n est interroge', r.connu === false && t.appels.length === 0);
  check('la raison nomme la cle manquante', /LAPOSTE_KEY/.test(r.raison));

  t = espion(200, colis('DI1'));
  r = await S.suivre('', { env: ENV, transport: t });
  check('sans numero, aucun appel', r.connu === false && t.appels.length === 0);

  console.log('');
  console.log('# la requete');

  t = espion(200, colis('DI1'));
  r = await S.suivre('XS4734I4741FR', { env: ENV, transport: t });
  check('URL Suivi v2 correcte',
    t.appels[0].url === 'https://api.laposte.fr/suivi/v2/idships/XS4734I4741FR?lang=fr_FR');
  check('la cle passe dans X-Okapi-Key', t.appels[0].options.headers['X-Okapi-Key'] === 'okapi-xxx');
  check('un seul appel par colis', t.appels.length === 1);

  console.log('');
  console.log('# lire l etat');

  check('un code de livraison veut dire rendu', r.connu === true && r.rendu === true);
  check('le libelle et la date remontent', r.libelle === 'libelle DI1' && !!r.date);

  r = await S.suivre('X', { env: ENV, transport: espion(200, colis('ET2')) });
  check('un colis en transit n est pas rendu', r.rendu === false && r.enRoute === true);

  // isFinal est l'avis du transporteur, il doit suffire meme sur un code non liste.
  r = await S.suivre('X', { env: ENV, transport: espion(200, colis('ZZ9', true)) });
  check('isFinal du transporteur suffit a dire rendu', r.rendu === true);

  r = await S.suivre('X', { env: ENV, transport: espion(200, { shipment: { event: [] } }) });
  check('un colis sans evenement n est pas rendu', r.connu === true && r.rendu === false);

  console.log('');
  console.log('# quand le transporteur ne sait pas');

  // LE test du fichier. Un 404 est normal dans les heures qui suivent un depot. Le
  // traiter comme « rendu » ferait taire les relances d une location toujours dehors.
  r = await S.suivre('X', { env: ENV, transport: espion(404, {}) });
  check('un 404 ne dit pas rendu', r.rendu !== true);
  check('un 404 dit simplement inconnu', r.connu === false && /inconnu/.test(r.raison));

  r = await S.suivre('X', { env: ENV, transport: espion(500, {}) });
  check('un 500 ne dit pas rendu non plus', r.connu === false && r.rendu !== true);

  const casse = async () => { throw new Error('ETIMEDOUT'); };
  r = await S.suivre('X', { env: ENV, transport: casse });
  check('un transporteur injoignable ne fait pas planter la boucle',
    r.connu === false && /injoignable/.test(r.raison));
  check('et ne dit pas rendu', r.rendu !== true);

  console.log('');
  console.log('# quels colis interroger');

  const locs = [
    { id: 'a', 'Étape': '5. En location', 'N° suivi retour': 'R1' },
    { id: 'b', 'Étape': '5. En location', 'N° suivi retour': 'R2', 'Date retour effective': '2026-08-20' },
    { id: 'c', 'Étape': '9. Clôturée', 'N° suivi retour': 'R3' },
    { id: 'd', 'Étape': '4. Expédié', 'N° suivi aller': 'A1' },
    { id: 'e', 'Étape': '5. En location', 'Date début': '2026-08-01', 'N° suivi aller': 'A2' },
    { id: 'f', 'Étape': '1. Commande' },
  ];
  const q = S.aInterroger(locs, Rental);
  const ids = q.map(x => x.locId).sort();
  check('un retour en attente est interroge', ids.includes('a'));
  check('un retour deja constate ne l est plus', !ids.includes('b'));
  check('une location close ne l est plus', !ids.includes('c'));
  check('un aller pas encore arrive est interroge', ids.includes('d'));
  check('un aller deja arrive ne l est plus', !ids.includes('e'));
  check('une location sans numero n est pas interrogee', !ids.includes('f'));
  check('le sens est indique', q.find(x => x.locId === 'a').sens === 'retour'
    && q.find(x => x.locId === 'd').sens === 'aller');

  console.log('');
  console.log(ok + ' verifications OK. Aucun appel n a atteint La Poste.');
})().catch(e => { console.error(e); process.exit(1); });
