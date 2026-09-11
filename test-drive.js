/* Upload Drive, bout-en-bout sur le VRAI dossier partage (Gauthier, 11/09). Le risque ici
 * n'est pas dans le code, il est dans la CONFIGURATION externe : compte de service pas
 * partage sur le bon dossier, mauvais id de dossier, portee de jeton insuffisante. Rien de
 * tout ca ne se voit en relisant drive.js, seul un vrai appel le prouve.
 *
 * Usage : node test-drive.js
 */
'use strict';
require('dotenv').config({ quiet: true });
const assert = require('assert');
const Drive = require('./drive.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

(async () => {
  check('les variables d\'environnement sont posees', Drive.configure());

  // 1x1 PNG rouge, le plus petit fichier image valide qui existe : suffit a prouver
  // l'aller-retour complet sans dependre d'un vrai fichier sur le disque.
  const PIXEL_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64');

  console.log('\n# envoi reel vers le dossier partage');
  const { id, url } = await Drive.upload(PIXEL_PNG, `test-exoboost-${Date.now()}.png`, 'image/png');
  check('un id de fichier revient', !!id);
  check('un lien Drive revient', /^https:\/\/drive\.google\.com\//.test(url || ''));

  console.log('\n# le lien est bien accessible sans etre connecte (role anyone/reader)');
  const r = await fetch(url, { redirect: 'follow' });
  check('la page du fichier repond (pas une 404/403 de permission)', r.status < 400);

  console.log('\nnettoyage…');
  await Drive.supprimer(id);
  console.log(`fichier de test ${id} supprimé.`);

  console.log(`\n${ok} verifications OK.`);
})().catch(e => { console.error('\nECHEC : ' + e.message); process.exitCode = 1; });
