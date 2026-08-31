/* Fige le VRAI CRM en un seul fichier HTML partageable : index.html, styles, rental.js
 * et app.js reels, donnees reelles de la derniere sauvegarde incluses, reseau coupe.
 * Lecture seule : bootstrap sert les donnees embarquees, toute ecriture repond
 * « maquette ». A envoyer a Lukas tel quel, il l'ouvre dans son navigateur, sans
 * serveur ni connexion. Les boutons Actualiser et Deconnexion sont masques.
 *
 * Tout assemblage passe par split/join, jamais String.replace : un $$ dans app.js
 * serait corrompu par la sequence d'echappement de replace (piege du 22/08).
 * Sortie : crm-pipilinefix.html (dans .gitignore : donnees clients).
 * Usage : node build-share-crm.js */
'use strict';
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const b = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const flat = t => (b.data[t] || []).map(r => ({ id: r.id, createdTime: r.createdTime, ...r.fields }));
// Meme forme que GET /api/bootstrap (server.js, table TABLES).
const DATA = { FLOTTE: flat('FLOTTE'), CLIENTS: flat('CLIENTS'), LOCATIONS: flat('LOCATIONS'),
  COMMUNICATIONS: flat('COMMUNICATIONS'), CONTROLES: flat('CONTROLES ENTRETIENS'), MODELES: flat('MODELES MESSAGES') };

let html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, 'public', 'styles.css'), 'utf8');
const rental = fs.readFileSync(path.join(__dirname, 'public', 'rental.js'), 'utf8');
const appjs = fs.readFileSync(path.join(__dirname, 'public', 'app.js'), 'utf8');
const logo = fs.readFileSync(path.join(__dirname, 'public', 'logo.png')).toString('base64');

const jour = file.replace('airtable-full-', '').replace('.json', '');
// « </ » echappe pour qu'une valeur du JSON ne puisse pas fermer la balise script.
const json = JSON.stringify(DATA).split('</').join('<\\/');

const stub = `<script>
/* Maquette figee : le reseau est coupe. bootstrap sert les donnees embarquees,
 * la synchro repond zero, toute autre requete repond « lecture seule ». */
window.__FIGE__ = ${json};
window.fetch = function (chemin) {
  const p = String(chemin);
  const ok = (obj) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(obj) });
  if (p.indexOf('/api/bootstrap') === 0) return ok(window.__FIGE__);
  if (p.indexOf('/api/sync-shopify') === 0) return ok({ locCreated: 0, locUpdated: 0 });
  if (p.indexOf('/api/envoi/etat') === 0) return ok({ actif: false, canaux: {} });
  return Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ error: 'Maquette en lecture seule : rien n\\'est enregistré ici.' }) });
};
<\/script>
<style>
#refresh, #logout { display: none; }
.fige-note { position: fixed; right: 14px; bottom: 14px; z-index: 9999; background: #fff4e0; color: #9a5b00;
  border: 1px solid #f0ddb5; border-radius: 8px; padding: 7px 14px; font-size: 12.5px; font-weight: 600; }
</style>`;

html = html.split('<link rel="stylesheet" href="styles.css">').join('<style>\n' + css + '\n</style>');
html = html.split('src="logo.png"').join('src="data:image/png;base64,' + logo + '"');
html = html.split('<script src="rental.js"></script>').join(stub + '\n<script>\n' + rental + '\n<\/script>');
html = html.split('<script src="app.js"></script>').join('<script>\n' + appjs + '\n<\/script>');

// Nom demande par Saad le 27/08. Dans .gitignore : le fichier embarque des donnees clients.
const out = path.join(__dirname, 'crm-pipilinefix.html');
fs.writeFileSync(out, html);
console.log('OK ' + out + ' (' + Math.round(fs.statSync(out).size / 1024) + ' Ko, donnees du ' + jour + ', '
  + DATA.LOCATIONS.length + ' locations, ' + DATA.CLIENTS.length + ' clients)');
