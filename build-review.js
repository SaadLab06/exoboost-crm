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
 * donnees clients : ne JAMAIS le committer).
 *
 * Option --demo : ajoute une location FICTIVE par colonne v15 vide, pour que Gauthier
 * puisse relire les etapes que les vraies donnees ne remplissent jamais (9 colonnes sur
 * 14 le 02/09). Rien n'est ecrit dans Airtable, les fiches sont prefixees DEMO.
 * Sortie : review-AAAAMMJJ-demo.html, pour ne pas ecraser l'apercu de production.
 *
 * Option --v15 : montre les modeles Email/SMS du dernier docx a la place de ceux de la
 * sauvegarde, pour les faire relire avant injection. Voir la constante V15 plus bas. */
'use strict';
const fs = require('fs');
const path = require('path');
const { messagesDus } = require('./public/scheduler');
const { remplir, dateFr, machineProposee, pointRelais, RENDUES } = require('./public/rental');
const { ajouterDemo } = require('./demo-pipeline');

const DEMO = process.argv.includes('--demo');

/* Option --v15 : remplace les modeles Email et SMS de la sauvegarde par ceux de
 * docs/sources/modeles-v15.json. RIEN N'EST ECRIT DANS AIRTABLE.
 *
 * L'option a servi le 02/09 a montrer les modeles V15 a Gauthier avant de les injecter.
 * L'injection a eu lieu depuis (seed-modeles-v15.js --apply, 02/09 19:48) : Airtable et
 * le JSON disent maintenant la meme chose, et un apercu normal suffit.
 *
 * Elle reste utile pour la prochaine revision : quand un nouveau docx arrive, on relance
 * extract-modeles-v15.js puis build-review.js --v15 pour faire relire les nouveaux textes
 * en place AVANT de toucher a la base.
 *
 * Attention : tant que le JSON n'a pas ete re-extrait, cette option montre les modeles du
 * dernier docx, pas l'etat reel d'Airtable. Ne l'utiliser que pour ca. */
const V15 = process.argv.includes('--v15');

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

/* Les WhatsApp ne sont pas concernes : le document V15 ne parle que d'Email et de SMS,
 * et seed-modeles-v15.js applique exactement la meme regle de tri. */
if (V15) {
  const { records } = require('./modeles-v15');
  const gardes = snapshot.MODELES.filter(m => m['Canal'] !== 'Email' && m['Canal'] !== 'SMS');
  snapshot.MODELES = [...gardes, ...records.map((f, i) => ({ id: 'v15-' + i, ...f }))];
}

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

/* ---- 1c. Locations de demonstration, apres l'attribution et avant la file.
 * Apres l'attribution : le dossier place en « 1. Payée » n'a volontairement pas de
 * machine, et l'attribution automatique la lui donnerait, ce qui le sortirait de sa
 * colonne. Avant la file : le planificateur simule alors aussi leurs messages, sinon
 * les blocs Communications des cartes de demo seraient vides et illisibles. */
let demo = { ajoutees: [], manquants: [] };
if (DEMO) demo = ajouterDemo(snapshot, aujourdHui);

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
    adresse_point_relais: pointRelais(loc['Point relais']),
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
  /* Bandeau supprime le 26/08 a la demande de Saad. L'apercu reste en lecture seule :
   * toute tentative d'ecriture repond « rien n'est enregistré ici ». */
})();
`;

let html = pub('index.html');
html = html.replace('<link rel="stylesheet" href="styles.css">', () => '<style>\n' + pub('styles.css') + '\n</style>');
html = html.replace('src="logo.png"', () => 'src="data:image/png;base64,' + logo + '"');
html = html.replace('<script src="rental.js"></script>',
  () => '<script>' + stub + '</script>\n<script>\n' + pub('rental.js') + '\n</script>');
html = html.replace('<script src="app.js"></script>', () => '<script>\n' + pub('app.js') + '\n</script>');

const out = path.join(__dirname, 'review-' + stamp.replace(/-/g, '') + (DEMO ? '-demo' : '') + '.html');
fs.writeFileSync(out, html);
console.log('OK ' + out);
console.log('   donnees : ' + file + ' · ' + snapshot.LOCATIONS.length + ' locations · '
  + n + ' message(s) simule(s) en file · ' + nbAttrib + ' attribution(s) simulee(s)');
if (V15) {
  console.log('   --v15 : modeles Email/SMS pris dans modeles-v15.json, pas dans la sauvegarde.');
  console.log('           Rien n\'est ecrit dans Airtable. A n\'utiliser que pour faire relire');
  console.log('           un nouveau docx avant injection.');
}
if (DEMO) {
  console.log('   demo : ' + demo.ajoutees.length + ' colonne(s) remplie(s) par un dossier fictif');
  for (const d of demo.ajoutees) console.log('     · ' + d);
  if (demo.manquants.length) {
    console.log('   MODELES ABSENTS de MODELES MESSAGES (' + demo.manquants.length + ') :');
    for (const d of demo.manquants) console.log('     ! ' + d);
  }
}
