/* Fabrique l'APERCU html autonome que Lukas ouvre, annote et valide AVANT tout
 * deploiement. Methode de travail exigee par Lukas le 25/08 : « you send the HTML
 * file here, I open it, I check, I annotate, you fix ». Rien ne part sur le serveur
 * tant que la version n'est pas validee.
 *
 * Le fichier produit est le VRAI CRM (memes styles.css, rental.js, app.js, au commit
 * pres), fige sur la derniere sauvegarde Airtable, avec fetch() remplace par un stub :
 * lecture seule, aucune ecriture, aucun reseau. Les messages en file y sont une
 * SIMULATION calculee par le vrai planificateur — rien n'est ecrit dans Airtable.
 *
 * Usage : node build-review.js  ->  review-AAAAMMJJ.html (gitignore, contient des
 * donnees clients : ne JAMAIS le committer). */
'use strict';
const fs = require('fs');
const path = require('path');
const { messagesDus } = require('./public/scheduler');
const { remplir, dateFr, machineProposee, RENDUES } = require('./public/rental');

// ---- 1. Donnees : derniere sauvegarde, remise dans la forme de /api/bootstrap ----
const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const backup = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
// createdTime alimente le jalon « Commande créée » du parcours V11 (rental.jalons).
const flat = t => (backup.data[t] || []).map(r => ({ id: r.id, createdTime: r.createdTime, ...r.fields }));
const snapshot = {
  FLOTTE: flat('FLOTTE'), CLIENTS: flat('CLIENTS'), LOCATIONS: flat('LOCATIONS'),
  COMMUNICATIONS: flat('COMMUNICATIONS'), CONTROLES: flat('CONTROLES ENTRETIENS'), MODELES: flat('MODELES MESSAGES'),
};

// ---- 1b. Attributions simulees : meme regle qu'assign-machines.js, FUTURES uniquement.
// Les locations deja parties restent « non attribuee » : l'unite reelle est une question
// pour Lukas (carnet du 19/08), pas un calcul.
const aujourdHui = new Date().toISOString().slice(0, 10);
const ouvertes = snapshot.LOCATIONS.filter(l => !(l['Machine envoyée'] || []).length
  && !RENDUES.includes(l['Étape'] || '')
  && String(l['Date début'] || '') > aujourdHui)
  .sort((a, b) => String(a['Date début'] || '9999').localeCompare(String(b['Date début'] || '9999')));
let nbAttrib = 0;
for (const loc of ouvertes) {
  const m = machineProposee(loc, snapshot.FLOTTE, snapshot.LOCATIONS);
  if (!m) continue;
  loc['Machine envoyée'] = [m.id];
  snapshot.COMMUNICATIONS.push({
    id: 'sim-attr-' + (++nbAttrib),
    'Titre': `Machine attribuée : ${m['Nom']}`, 'Canal': 'Action', 'Statut': 'Fait', 'Par': 'Script',
    'Date': new Date().toISOString(),
    'Contenu': 'Attribution automatique (règle du calendrier). À corriger dans le volet location si une autre unité est réellement partie.',
    'Location': [loc.id],
  });
}

// ---- 2. La file simulee : meme calcul que runRelances, contenu compris ----
const parNom = new Map(snapshot.MODELES.map(m => [m['Nom'], m]));
const parId = new Map([...snapshot.CLIENTS, ...snapshot.FLOTTE].map(r => [r.id, r]));
const dus = messagesDus(snapshot.LOCATIONS, snapshot.COMMUNICATIONS, new Date());
let n = 0;
for (const d of dus) {
  const modele = parNom.get(d.modele);
  if (!modele) continue;
  const loc = snapshot.LOCATIONS.find(l => l.id === d.locId);
  const client = parId.get((loc['Client'] || [])[0]);
  const machine = parId.get((loc['Machine envoyée'] || [])[0]);
  const vars = {
    prenom: client ? String(client['Prénom'] || client['Nom'] || '').split(' ')[0] : '',
    modele: machine ? machine['Modèle'] : loc['Modèle commandé'],
    date_debut: dateFr(loc['Date début']),
    date_fin: dateFr(loc['Date fin prévue']),
    adresse_point_relais: loc['Point relais'],
    adresse_client: client ? client['Adresse'] : '',
    loyer_total_ttc: loc['Prix location'] ? `${loc['Prix location']} €` : '',
    ...d.variables,
  };
  snapshot.COMMUNICATIONS.push({
    id: 'sim-' + (++n),
    'Titre': d.titre, 'Canal': modele['Canal'], 'Statut': 'À envoyer', 'Date': d.date,
    'Contenu': remplir(modele['Texte'], vars), 'Location': [d.locId],
    ...(client ? { 'Client': [client.id] } : {}),
  });
}

// ---- 3. Le html : index.html avec tout inline et fetch() remplace ----
const pub = f => fs.readFileSync(path.join(__dirname, 'public', f), 'utf8');
const logo = fs.readFileSync(path.join(__dirname, 'public', 'logo.png')).toString('base64');
const stamp = new Date().toISOString().slice(0, 10);

const stub = `
/* APERCU LECTURE SEULE — fetch() ne sort jamais de la page. */
(function () {
  var SNAPSHOT = ${JSON.stringify(snapshot).replace(/<\//g, '<\\/')};
  var rep = function (obj, status) {
    return Promise.resolve({ ok: !status || status < 300, status: status || 200,
      json: function () { return Promise.resolve(obj); } });
  };
  window.fetch = function (url) {
    var u = String(url);
    if (u.indexOf('/api/bootstrap') === 0) return rep(SNAPSHOT);
    if (u.indexOf('/api/sync-shopify') === 0) return rep({ skipped: true });
    if (u.indexOf('/api/envoi/etat') === 0) return rep({ actif: false, canaux: {} });
    return rep({ error: 'Aperçu en lecture seule : rien n\\u2019est enregistré ici.' }, 403);
  };
  document.addEventListener('DOMContentLoaded', function () {
    var b = document.createElement('div');
    b.setAttribute('style', 'position:sticky;top:0;z-index:9999;background:#9a5b00;color:#fff;'
      + 'padding:8px 16px;font:600 13px/1.4 sans-serif;text-align:center');
    b.textContent = 'APERÇU du ${stamp} — lecture seule, rien n\\u2019est enregistré depuis cette page.'
      + ${n + nbAttrib > 0
        ? "' Les messages \\u00ab À envoyer \\u00bb et les attributions sont une SIMULATION du planificateur : rien n\\u2019a été écrit dans Airtable.'"
        : "' Données réelles de la base. Rien n\\u2019a été envoyé à personne : les messages \\u00ab À envoyer \\u00bb attendent une validation humaine.'"};
    document.body.prepend(b);
  });
})();
`;

let html = pub('index.html');
html = html.replace('<link rel="stylesheet" href="styles.css">', () => '<style>\n' + pub('styles.css') + '\n</style>');
html = html.replace('src="logo.png"', () => 'src="data:image/png;base64,' + logo + '"');
html = html.replace('<script src="rental.js"></script>',
  () => '<script>' + stub + '</script>\n<script>\n' + pub('rental.js') + '\n</script>');
html = html.replace('<script src="app.js"></script>', () => '<script>\n' + pub('app.js') + '\n</script>');

const out = path.join(__dirname, 'review-' + stamp.replace(/-/g, '') + '.html');
fs.writeFileSync(out, html);
console.log('OK ' + out);
console.log('   donnees : ' + file + ' · ' + snapshot.LOCATIONS.length + ' locations · '
  + n + ' message(s) simule(s) en file · ' + nbAttrib + ' attribution(s) simulee(s)');
