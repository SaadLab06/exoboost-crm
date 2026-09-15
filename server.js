require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { syncShopify } = require('./shopify-sync');
const { messagesDus, estTitreAuto, objetEmail } = require('./public/scheduler');
const { remplir, remplirHtml, dateFr, pointRelais, varsSignature, varsCaution, loyerFinal } = require('./public/rental');
const Rental = require('./public/rental');
const Suivi = require('./suivi.js');
const { envoyer, blocage, destinataire, etat: etatEnvoi, PIECES_JOINTES_DYNAMIQUES } = require('./sender');
const { creerCache } = require('./cache');
const { ajouterDemo } = require('./demo-pipeline');
const EDL = require('./public/etat-des-lieux.js');
const Contrat = require('./contrat.js');
const Facture = require('./facture.js');
const Drive = require('./drive.js');
const { pdf, LARGEUR } = require('./pdf.js');
const QRCode = require('qrcode');

/* Pipeline de DEMONSTRATION. Demande de Gauthier le 02/09 : des dossiers fictifs a
 * chaque etape, avec leurs mails et SMS, pour relire le pipeline avant deploiement.
 *
 * Coupe par defaut, comme l'envoi. DEMO_PIPELINE=1 dans .env pour l'allumer.
 * Les fiches sont fabriquees a la volee dans la reponse de /api/bootstrap : elles ne
 * touchent ni Airtable, ni le cache, et disparaissent des que le drapeau retombe.
 * Toute ecriture sur un id « demo-... » est refusee plus bas. */
const DEMO_PIPELINE = process.env.DEMO_PIPELINE === '1';

const app = express();
app.set('trust proxy', true); // derriere Traefik : req.ip = vraie IP client
app.use(express.json({ limit: '2mb' }));

const API_KEY = process.env.AIRTABLE_API_KEY;
const BASE_ID = process.env.AIRTABLE_BASE_ID || 'app7tXpjXMPS5vRni';
const PORT = process.env.PORT || 3010;
// Sert a construire {{lien_signature}} dans le moteur de relances, qui tourne aussi sur
// un intervalle (pas de req disponible pour lire req.protocol/host a ce moment-la).
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');

// Tables autorisées (nom Airtable -> clé côté client)
const TABLES = {
  FLOTTE: 'FLOTTE',
  CLIENTS: 'CLIENTS',
  LOCATIONS: 'LOCATIONS',
  COMMUNICATIONS: 'COMMUNICATIONS',
  CONTROLES: 'CONTROLES ENTRETIENS',
  MODELES: 'MODELES MESSAGES',
  ABANDONS: 'ABANDONS',
  // Depuis le 09/09 : la saisie de l'etat des lieux (public/edl-form.js) ecrit dans cette
  // table par les routes generiques /api/records/EDL. La mettre ici la fait aussi entrer
  // dans /api/bootstrap, ce qui donne au CRM l'etat (brouillon / valide) de chaque dossier
  // sans requete supplementaire.
  EDL: 'ETATS DES LIEUX',
};

/* ---- Session par cookie signe (page de connexion, plus de popup navigateur) ----
 * Le secret derive du mot de passe : stable entre les redemarrages, et changer
 * le mot de passe invalide toutes les sessions ouvertes, ce qui est le comportement voulu.
 */
const { APP_USER, APP_PASS } = process.env;
const COOKIE = 'exo_session';
const SESSION_MS = 12 * 3600 * 1000;
const SECRET = crypto.createHash('sha256').update(`${APP_USER || ''}:${APP_PASS || ''}`).digest();

const hmac = v => crypto.createHmac('sha256', SECRET).update(String(v)).digest('hex');
function safeEqual(a, b) {
  const x = Buffer.from(String(a), 'utf8'), y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function validSession(token) {
  if (!token) return false;
  const i = token.indexOf('.');
  if (i < 1) return false;
  const exp = token.slice(0, i);
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  return safeEqual(token.slice(i + 1), hmac(exp));
}
function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1));
  }
  return null;
}

// ponytail: compteur en memoire, remis a zero au redemarrage. Suffisant pour un outil interne ;
// passer a un store partage seulement s'il y a plusieurs instances.
const attempts = new Map();
const blocked = ip => { const a = attempts.get(ip); return !!a && a.until > Date.now(); };
function noteFail(ip) {
  const a = attempts.get(ip) || { n: 0, until: 0 };
  if (++a.n >= 8) { a.until = Date.now() + 15 * 60000; a.n = 0; }
  attempts.set(ip, a);
}

app.post('/api/login', (req, res) => {
  if (!APP_USER || !APP_PASS) return res.json({ ok: true });
  if (blocked(req.ip)) return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans 15 minutes.' });
  const { user, pass } = req.body || {};
  if (safeEqual(user || '', APP_USER) && safeEqual(pass || '', APP_PASS)) {
    attempts.delete(req.ip);
    const exp = Date.now() + SESSION_MS;
    const secure = String(req.headers['x-forwarded-proto'] || '').includes('https') ? ' Secure;' : '';
    res.setHeader('Set-Cookie',
      `${COOKIE}=${exp}.${hmac(exp)}; HttpOnly;${secure} SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`);
    return res.json({ ok: true });
  }
  noteFail(req.ip);
  res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
});

app.post('/api/logout', (_req, res) => {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

/* Signature de contrat : le client n'est jamais connecte au CRM, ces routes doivent donc
 * repondre AVANT le garde de session ci-dessous. Le PUBLIC set gere le HTML/JS statiques,
 * les deux routes API le sont nativement en etant declarees plus haut dans le fichier
 * qu'app.use(garde) : Express les sert sans jamais atteindre le middleware de session.
 *
 * Securite : le lien contient l'id Airtable de la location, pas un jeton dedie. Meme
 * modele que /api/envoi/:id ailleurs dans ce fichier — un id Airtable n'est pas devinable
 * en pratique, et « simplest possible » est la regle explicite pour tout ce systeme
 * (docs/sources/contrat-location-v6.md, arbitrages : « signature simple sans OTP »). */
app.get('/api/signature-data/:id', async (req, res) => {
  try {
    const loc = await getRecord('LOCATIONS', req.params.id);
    if (!loc) return res.status(404).json({ error: 'Location introuvable.' });
    const client = (loc['Client'] || [])[0] ? await getRecord('CLIENTS', loc['Client'][0]) : null;
    const machine = (loc['Machine envoyée'] || [])[0] ? await getRecord('FLOTTE', loc['Machine envoyée'][0]) : null;
    const dejaSignee = loc['Signature statut'] === 'Signé';
    const vars = varsSignature(loc, client, machine, dejaSignee ? loc['Signature signée le'] : null);
    res.json({ vars, dejaSignee, dateSignature: loc['Signature signée le'] || null, contratPdf: loc['Contrat PDF'] || null });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

app.post('/api/signature/:id', async (req, res) => {
  try {
    const { lu, accepte } = req.body || {};
    // Etape 3 du contrat (Convention de preuve) : lecture integrale ET acceptation, les
    // deux cases, verifiees ici et pas seulement cote client — un POST direct sans
    // passer par la page ne doit pas pouvoir signer sans elles.
    if (!lu || !accepte) return res.status(400).json({ error: 'Les deux cases doivent être cochées.' });

    const loc = await getRecord('LOCATIONS', req.params.id);
    if (!loc) return res.status(404).json({ error: 'Location introuvable.' });
    if (loc['Signature statut'] === 'Signé') return res.status(409).json({ error: 'Ce contrat est déjà signé.' });

    const client = (loc['Client'] || [])[0] ? await getRecord('CLIENTS', loc['Client'][0]) : null;
    const machine = (loc['Machine envoyée'] || [])[0] ? await getRecord('FLOTTE', loc['Machine envoyée'][0]) : null;
    const maintenant = new Date().toISOString();
    const vars = varsSignature(loc, client, machine, maintenant);

    // L'empreinte porte sur EXACTEMENT ce que le client a vu, remplie server-side avec la
    // meme fonction que le GET plus haut : jamais un hash fourni par le navigateur, qui
    // n'aurait aucune valeur probante (un client pourrait envoyer n'importe quoi).
    const gabarit = fs.readFileSync(path.join(__dirname, 'public', 'contrat-x-series-v13.html'), 'utf8');
    const empreinte = crypto.createHash('sha256').update(remplirHtml(gabarit, vars), 'utf8').digest('hex');
    /* Le champ « Contrat PDF » porte desormais le PDF lui-meme et non plus un lien vers la
     * page de signature. Le champ portait son propre nom a faux depuis le 04/09 : ce qui y
     * etait range renvoyait le client vers un ecran de signature deja consommee, pas vers
     * un document qu'il puisse garder. Meme id, meme modele de securite. */
    const lienContrat = `${PUBLIC_BASE_URL}/api/contrat/${loc.id}/pdf`;

    await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent('LOCATIONS')}/${loc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        fields: {
          'Signature statut': 'Signé',
          'Signature signée le': maintenant,
          'Signature IP': req.ip,
          'Signature navigateur': req.headers['user-agent'] || '',
          'Signature empreinte': empreinte,
          'Contrat PDF': lienContrat,
        },
      }),
    });
    cache.vider('LOCATIONS');
    res.json({ ok: true, dateSignature: maintenant });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

/* Le contrat en PDF, rempli pour ce dossier. PUBLIQUE, comme la page de signature et pour
 * la meme raison : c'est le client (ou Airtable, ou Brevo) qui va le chercher, jamais un
 * navigateur connecte au CRM. Meme modele de securite que le reste du systeme, l'id
 * Airtable tient lieu de jeton.
 *
 * La date de signature n'est passee que si le contrat EST signe : sur un dossier non
 * signe, le PDF sort avec un bloc signature vide, ce qui est l'etat reel du dossier. Le
 * remplissage passe par la meme fonction que la signature (Rental.remplirHtml), donc ce
 * PDF montre exactement ce que le client a lu et ce sur quoi porte l'empreinte SHA-256.
 *
 * Un gabarit dont toutes les variables ne sont pas remplies ne produit PAS de document :
 * un contrat portant « {{nom_prenom_locataire}} » en clair serait un incident client. */
async function genererContrat(locId) {
  const loc = await getRecord('LOCATIONS', locId);
  if (!loc) { const e = new Error('Location introuvable.'); e.status = 404; throw e; }
  const client = (loc['Client'] || [])[0] ? await getRecord('CLIENTS', loc['Client'][0]) : null;
  const machine = (loc['Machine envoyée'] || [])[0] ? await getRecord('FLOTTE', loc['Machine envoyée'][0]) : null;
  const signeLe = loc['Signature statut'] === 'Signé' ? loc['Signature signée le'] : null;
  const vars = varsSignature(loc, client, machine, signeLe);

  const gabarit = fs.readFileSync(path.join(__dirname, 'public', 'contrat-x-series-v13.html'), 'utf8');
  const rempli = remplirHtml(gabarit, vars);
  const manquantes = Contrat.variablesRestantes(rempli);
  if (manquantes.length) {
    const e = new Error(`Contrat incomplet, ${manquantes.length} variable(s) non remplie(s) : ${manquantes.join(', ')}`);
    e.status = 409;
    throw e;
  }
  const titre = `Contrat de location · ${loc['Référence'] || locId}`;
  return { loc, doc: pdf(Contrat.blocs(rempli, LARGEUR), { titre, marque: Contrat.MARQUE_CONTRAT }) };
}

app.get('/api/contrat/:id/pdf', async (req, res) => {
  try {
    const { doc } = await genererContrat(req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="contrat-${req.params.id}.pdf"`);
    res.send(doc);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

/* Configuration fiscale de la facturation, par variables d'environnement : ce sont des
 * parametres de l'entreprise, pas du code, et ils changent sans redeploiement.
 * VIDES AUJOURD'HUI, ET C'EST VOULU : le regime de TVA d'Exoboost n'est ecrit nulle part
 * (ni contrat V13, ni CGV V5, ni Airtable, verifie le 09/09). Tant qu'ils le restent, la
 * route ci-dessous refuse de produire une facture et rend la liste des questions. */
const VARS_FISCALES = {
  regime: 'FACTURE_REGIME_TVA',
  tauxTva: 'FACTURE_TAUX_TVA',
  numeroTvaIntra: 'FACTURE_TVA_INTRACOM',
  prefixeNumero: 'FACTURE_PREFIXE',
};
const configFiscale = () => Object.fromEntries(
  Object.entries(VARS_FISCALES).map(([cle, envVar]) => [cle, process.env[envVar] || '']),
);

/* Le rang suivant dans la suite de l'annee. La loi veut une numerotation chronologique et
 * SANS TROU : le rang se lit donc dans le registre (table FACTURES) et non d'un compteur
 * en memoire qui repartirait a zero au redemarrage.
 * ponytail : lecture puis ecriture, sans verrou. Deux factures emises dans la meme
 * seconde par deux operateurs prendraient le meme rang ; le CRM a un utilisateur, et le
 * jour ou il en aura plusieurs, ce compteur devra passer par une transaction. */
async function rangFactureSuivant(annee) {
  const toutes = await listAll('FACTURES');
  const rangs = toutes
    .filter(f => Number(f['Année']) === annee)
    .map(f => Number(f['Rang']) || 0);
  return (rangs.length ? Math.max(...rangs) : 0) + 1;
}

/* Capture d'un abandon : le formulaire d'eligibilite du theme Shopify (eligibility-check.
 * liquid) appellera ceci quand quelqu'un commence puis n'achete jamais. Publique pour la
 * meme raison que la signature : appelee depuis le site, jamais depuis le CRM connecte.
 *
 * PAS ENCORE BRANCHEE au thème : ce point d'entree existe, mais eligibility-check.liquid
 * ne l'appelle pas encore. Fait expres, tant que ce cablage-la n'est pas confirme. */
/* Le theme Shopify appelle cette route depuis le navigateur du client, donc en
 * cross-origin. Deux consequences, et elles expliquent tout ce bloc :
 *
 * 1. Le corps arrive en `text/plain` et non en JSON. C'est deliberatif cote theme : une
 *    requete POST en text/plain est « simple » au sens CORS et ne declenche AUCUN
 *    preflight OPTIONS. Meme choix que l'appel n8n existant du meme fichier. Express ne
 *    parse pas text/plain, d'ou le JSON.parse ici.
 * 2. Les en-tetes CORS sont poses pour que le navigateur ne hurle pas dans la console du
 *    client. La reponse n'est de toute facon pas lue (envoi en fire-and-forget), mais une
 *    erreur rouge sur la page d'un client qui achete n'est pas acceptable.
 *
 * Cette route ne fait qu'ENREGISTRER. Elle n'envoie rien a personne : aucun modele de
 * message d'abandon n'existe (verifie en direct le 09/09, 33 modeles, aucun sur ce sujet),
 * et ecrire soi-meme le texte d'une relance commerciale n'est pas une decision technique. */
const corpsAbandon = (req) => {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  try { return JSON.parse(String(req.body || '{}')); } catch { return {}; }
};

app.options('/api/abandon', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.sendStatus(204);
});

app.post('/api/abandon', express.text({ type: 'text/*', limit: '64kb' }), async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const { prenom, email, telephone, modele, lien_checkout, source } = corpsAbandon(req);
    if (!modele) return res.status(400).json({ error: 'modele requis' });
    if (!email && !telephone) return res.status(400).json({ error: 'email ou telephone requis' });
    const rec = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent('ABANDONS')}`, {
      method: 'POST',
      body: JSON.stringify({
        fields: {
          'Prénom': prenom || '',
          'Email': email || '',
          'Téléphone': telephone || '',
          'Modèle': modele,
          'Lien checkout': lien_checkout || '',
          'Date abandon': new Date().toISOString(),
          'Source': source || 'eligibility-check',
        },
      }),
    });
    cache.vider('ABANDONS');
    res.json({ ok: true, id: rec.id });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

/* Etat des lieux : le PDF, servi AVANT le garde de session.
 *
 * Table ETATS DES LIEUX creee le 09/09 (create-etats-des-lieux-table.js), pas encore dans
 * TABLES : rien n'ecrit dedans aujourd'hui, aucune saisie n'existe cote navigateur.
 * getRecord() en lecture directe, meme choix que /api/signature-data/:id juste au-dessus :
 * une seule fiche a la fois, inutile de faire entrer toute la table dans le cache de
 * bootstrap pour ca.
 *
 * Cette route DOIT rester publique, pour une raison differente des routes de signature :
 * ce n'est pas un client qui la lit depuis son navigateur, c'est AIRTABLE LUI-MEME qui va
 * la chercher quand POST /api/etat-des-lieux/:id/generer-pdf (plus bas, celui-la derriere
 * le garde) lui demande de remplir le champ PDF. Un champ multipleAttachments ne se
 * remplit pas par upload direct, seulement par une URL qu'Airtable va recuperer lui-meme ;
 * derriere une session, cette recuperation echouerait en silence (champ PDF vide, aucune
 * erreur visible depuis le CRM).
 *
 * Securite : meme modele documente juste au-dessus pour la signature — l'id Airtable
 * n'est pas devinable en pratique, « simplest possible » est la regle du systeme. */
/* Le dernier ETATS DES LIEUX Retour Valide du MEME numero de serie, sur une AUTRE
 * location : c'est lui qui alimente la colonne AU DÉPART de fiche() (voir le commentaire
 * de depuisEnregistrement). Un scan complet de la table plutot qu'un filterByFormula :
 * la table est neuve et petite, et c'est deja le patron de `listAll` utilise ailleurs
 * dans ce fichier (ex. la boucle des relances) — pas la peine d'introduire une deuxieme
 * facon d'interroger Airtable pour une table qui tient sans peine en memoire.
 * ponytail : si la table grossit au point qu'un scan complet coute cher, passer a un
 * filterByFormula sur `N° de série` + `Sens` + `Statut` a ce moment-la. */
async function dernierDepart(serie, locationIdActuelle) {
  if (!serie) return null;
  const tous = await listAll('ETATS DES LIEUX');
  const candidats = tous.filter(r => r['N° de série'] === serie
    && r['Sens'] === 'Retour' && r['Statut'] === 'Validé'
    && (r['Location'] || [])[0] !== locationIdActuelle
    // Le dossier « TEST TECHNIQUE » porte le vrai Go 2 : un retour de test valide ne doit
    // jamais devenir la colonne AU DÉPART de la fiche envoyee a un vrai client.
    // ponytail: filtre sur le prefixe de reference, un champ « Test » si les dossiers de test se multiplient.
    && !/^EDL-TEST/.test(r['Référence'] || ''));
  if (!candidats.length) return null;
  candidats.sort((a, b) => new Date(b['Date du contrôle'] || b.createdTime)
    - new Date(a['Date du contrôle'] || a.createdTime));
  return candidats[0];
}

/* L'etat des lieux RETOUR de CETTE location (pas d'une autre, contrairement a
 * dernierDepart ci-dessus) : c'est lui qu'on attache aux mails 7 (retour ok) et 9
 * (retenue), voir PIECES_JOINTES_DYNAMIQUES dans sender.js et pieceJointeDynamique()
 * plus bas. Meme filtre Statut === 'Validé' qu'ailleurs : un brouillon interrompu ne doit
 * jamais partir chez un client. */
async function etatDesLieuxRetourDe(locationId) {
  if (!locationId) return null;
  const tous = await listAll('ETATS DES LIEUX');
  const candidats = tous.filter(r => (r['Location'] || [])[0] === locationId
    && r['Sens'] === 'Retour' && r['Statut'] === 'Validé');
  if (!candidats.length) return null;
  candidats.sort((a, b) => new Date(b['Date du contrôle'] || b.createdTime)
    - new Date(a['Date du contrôle'] || a.createdTime));
  return candidats[0];
}

/* Meme filtre que etatDesLieuxRetourDe, cote Aller : c'est elle qu'on attache au mail 3
 * (Gauthier, 11/09 : confirmer que l'etat des lieux aller est genere et inclus dans MAIL
 * 3). Contrairement au `depart` de dernierDepart() ci-dessus, CETTE location precise, pas
 * une precedente : c'est le carton reellement prepare pour CE client qui doit partir dans
 * son mail d'arrivee, pas celui d'un client anterieur. */
async function etatDesLieuxAllerDe(locationId) {
  if (!locationId) return null;
  const tous = await listAll('ETATS DES LIEUX');
  const candidats = tous.filter(r => (r['Location'] || [])[0] === locationId
    && r['Sens'] === 'Aller' && r['Statut'] === 'Validé');
  if (!candidats.length) return null;
  candidats.sort((a, b) => new Date(b['Date du contrôle'] || b.createdTime)
    - new Date(a['Date du contrôle'] || a.createdTime));
  return candidats[0];
}

/* Ce que Gauthier consignait a la main dans le journal d'actions (11/09, « ça serait bien
 * qu'à termes l'enregistrement des états des lieux soit renseigné automatiquement et
 * valide l'étape prévue ») : valider un etat des lieux journalise le geste tout seul, et
 * pour un retour fait aussi avancer le dossier — sans repasser par le formulaire
 * « Journal d'actions » de app.js. Memes champs COMMUNICATIONS que remplirJournal(), meme
 * patch LOCATIONS que PATCH_JOURNAL['Contrôle retour fait'] pour le cas conforme : un seul
 * endroit qui decide ce qu'une etape signifie reste vrai si celui-ci ne le redecide pas a
 * cote (meme principe que le commentaire du 11/09 sur PATCH_JOURNAL dans app.js).
 *
 * Non conforme -> « Litige état (9.1) », qui place le dossier en colonne v15
 * « 12. Retenue à valider » (voir patchPourColonne dans rental.js). Conforme -> « 9.
 * Clôturée », colonne « 11. Caution à rembourser ».
 *
 * Best-effort et jamais bloquant : la saisie de l'operateur est deja ecrite dans ETATS
 * DES LIEUX au moment ou cette fonction tourne, une panne ici ne doit jamais la remettre
 * en cause ni faire echouer sa reponse HTTP. */
async function apresValidationEdl(locId, champsEDL) {
  if (!locId || (champsEDL || {})['Statut'] !== 'Validé') return;
  try {
    const loc = await getRecord('LOCATIONS', locId);
    if (!loc) return;
    const sens = champsEDL['Sens'] === 'Aller' ? 'Aller' : 'Retour';
    const journal = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(tableName('COMMUNICATIONS'))}`, {
      method: 'POST',
      body: JSON.stringify({
        records: [{
          fields: {
            'Titre': sens === 'Aller' ? 'Carton prêt' : 'Contrôlé',
            'Canal': 'Action',
            'Statut': 'Fait',
            'Date': new Date().toISOString(),
            'Contenu': '',
            'Par': champsEDL['Contrôlé par'] || '',
            'Location': [locId],
            'Client': loc['Client'] || [],
          },
        }],
        typecast: true,
      }),
    });
    cache.majLigne('COMMUNICATIONS', { id: journal.records[0].id, ...journal.records[0].fields });

    if (sens === 'Retour') {
      const conforme = champsEDL['Conclusion'] === EDL.RETOUR.conclusion.options[0];
      const patch = conforme ? { 'Étape': '9. Clôturée' } : { 'Étape': 'Litige état (9.1)' };
      const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(tableName('LOCATIONS'))}/${locId}`, {
        method: 'PATCH',
        body: JSON.stringify({ fields: patch, typecast: true }),
      });
      cache.majLigne('LOCATIONS', { id: body.id, ...body.fields });
    }
  } catch (e) {
    console.error('apresValidationEdl:', e.message);
  }
}

async function rendreEtatDesLieux(id) {
  const rec = await getRecord('ETATS DES LIEUX', id);
  if (!rec) return null;
  const locId = (rec['Location'] || [])[0];
  const loc = locId ? await getRecord('LOCATIONS', locId) : null;
  const client = (loc?.['Client'] || [])[0] ? await getRecord('CLIENTS', loc['Client'][0]) : null;
  const machine = (loc?.['Machine envoyée'] || [])[0] ? await getRecord('FLOTTE', loc['Machine envoyée'][0]) : null;
  const depart = await dernierDepart(rec['N° de série'] || machine?.['N° série'], locId);
  const donnees = EDL.depuisEnregistrement(rec, { referenceLocation: loc?.['Référence'], location: loc, client, machine, depart });
  const titre = `État des lieux ${donnees.sens} · ${donnees.reference || id}`;
  /* fiche() rend le formulaire papier de Gauthier, qui est un document de RETOUR : ses
   * onze sections parlent de comparaison depart/retour, de bareme et de retenue. Un
   * « Aller » (la preparation du carton, neuf points d'emballage) n'a rien a y faire et
   * sortirait une fiche vide aux trois quarts. blocs() est le rendu generique qui, lui,
   * suit le questionnaire reellement rempli. */
  const rendu = donnees.sens === 'aller' ? EDL.blocs(donnees) : EDL.fiche(donnees);
  return pdf(rendu, { titre, marque: EDL.MARQUE_FICHE });
}

app.get('/api/etat-des-lieux/:id/pdf', async (req, res) => {
  try {
    const doc = await rendreEtatDesLieux(req.params.id);
    if (!doc) return res.status(404).json({ error: 'État des lieux introuvable.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="etat-des-lieux-${req.params.id}.pdf"`);
    res.send(doc);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

/* Portail Lumecav (Gauthier, 11/09 : « ils ont besoin du QR code d'appel des
 * questionnaires pour les envois et les retours »). Lumecav n'a pas de compte CRM, et
 * un compte partage de plus affaiblirait le systeme de session existant pour rien.
 * Meme modele de securite que la signature et les PDF juste au-dessus : l'id Airtable
 * de la location tient lieu de jeton, personne ne le devine. La page publique
 * (public/edl-public.html) rejoue EdlForm.ouvrir() a l'identique, avec un `api()` qui
 * pointe ici plutot que sur /api/records/EDL (reserve aux sessions, voir plus bas). */
app.get('/api/edl-public/:locId/:sens', async (req, res) => {
  try {
    const sens = req.params.sens === 'aller' ? 'Aller' : 'Retour';
    const loc = await getRecord('LOCATIONS', req.params.locId);
    if (!loc) return res.status(404).json({ error: 'Location introuvable.' });
    const machine = (loc['Machine envoyée'] || [])[0] ? await getRecord('FLOTTE', loc['Machine envoyée'][0]) : null;
    const tous = await listAll('ETATS DES LIEUX');
    const dejaEnCours = tous
      .filter(r => (r['Location'] || [])[0] === loc.id && r['Sens'] === sens && r['Statut'] !== 'Validé')
      .sort((a, b) => new Date(b['Date du contrôle'] || b.createdTime) - new Date(a['Date du contrôle'] || a.createdTime))[0] || null;
    res.json({ loc, machine, dejaEnCours });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

/* Ecriture : memes formes que POST/PATCH /api/records/EDL (generique, sous garde de
 * session), mais bornee a la table EDL et a la location du lien. Un lien donne a Lumecav
 * pour le carton #1019 ne doit jamais pouvoir toucher un autre dossier, meme en devinant
 * un id de brouillon — d'ou la verification sur PATCH que la fiche visee appartient bien
 * a :locId avant d'ecrire dessus. */
app.post('/api/edl-public/:locId', async (req, res) => {
  try {
    const loc = await getRecord('LOCATIONS', req.params.locId);
    if (!loc) return res.status(404).json({ error: 'Location introuvable.' });
    const champs = { ...(req.body.fields || {}), 'Location': [loc.id] };
    const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(tableName('EDL'))}`, {
      method: 'POST',
      body: JSON.stringify({ records: [{ fields: champs }], typecast: true }),
    });
    const rec = body.records[0];
    cache.majLigne('EDL', { id: rec.id, ...rec.fields });
    res.json({ id: rec.id, ...rec.fields });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

app.patch('/api/edl-public/:locId/:recordId', async (req, res) => {
  try {
    const existant = await getRecord('ETATS DES LIEUX', req.params.recordId);
    if (!existant || (existant['Location'] || [])[0] !== req.params.locId) {
      return res.status(404).json({ error: 'Fiche introuvable pour cette location.' });
    }
    const champs = { ...(req.body.fields || {}), 'Location': [req.params.locId] };
    const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(tableName('EDL'))}/${req.params.recordId}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: champs, typecast: true }),
    });
    cache.majLigne('EDL', { id: body.id, ...body.fields });
    await apresValidationEdl(req.params.locId, body.fields);
    res.json({ id: body.id, ...body.fields });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

/* Photo d'etat des lieux, envoyee vers Drive plutot que collee en lien (Gauthier, 11/09).
 * Corps BRUT (Content-Type: image/...), pas multipart : un seul fichier par appel, inutile
 * d'ajouter une lib de parsing multipart pour ca. Le nom du fichier vient d'un en-tete
 * plutot que d'un champ de formulaire, X-Filename, encode comme un header HTTP (pas
 * d'accents/espaces bruts). Publique : c'est Lumecav, sans session, qui appelle celle-ci ;
 * aucune donnee de LOCATIONS n'est lue ni ecrite, seul le dossier Drive partage recoit un
 * fichier de plus, donc pas de risque a la borner par id comme les routes d'ecriture EDL. */
const PHOTO_MAX_OCTETS = 15 * 1024 * 1024;
const recevoirPhoto = express.raw({ type: () => true, limit: '16mb' });

async function traiterPhoto(req, res, prefixe) {
  try {
    const type = req.get('Content-Type') || '';
    if (!/^image\//.test(type)) return res.status(400).json({ error: 'Seules les images sont acceptées.' });
    if (!req.body || !req.body.length) return res.status(400).json({ error: 'Fichier vide.' });
    if (req.body.length > PHOTO_MAX_OCTETS) return res.status(413).json({ error: 'Photo trop lourde (15 Mo max).' });
    let nom = 'photo.jpg';
    try { nom = decodeURIComponent(req.get('X-Filename') || nom); } catch { /* en-tete illisible : nom par defaut */ }
    const r = await Drive.upload(req.body, prefixe ? `${prefixe}-${nom}` : nom, type);
    res.json({ url: r.url });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
}

app.post('/api/edl-public/:locId/photo', recevoirPhoto, (req, res) => traiterPhoto(req, res, req.params.locId));

// Tout le reste exige une session. Seule la page de connexion et ses ressources passent.
const PUBLIC = new Set([
  '/login.html', '/logo.png', '/styles.css', '/favicon.ico',
  '/signature.html', '/signature.js', '/contrat-x-series-v13.html', '/rental.js',
  '/edl-public.html', '/edl-public.js', '/etat-des-lieux.js', '/edl-form.js',
]);
app.use((req, res, next) => {
  if (!APP_USER || !APP_PASS) return next();
  if (validSession(readCookie(req, COOKIE))) return next();
  if (PUBLIC.has(req.path)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Session expirée' });
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.use(express.static(path.join(__dirname, 'public'), {
  // index.html doit toujours etre revalide : sinon un vieux HTML en cache peut
  // etre servi avec un app.js recent, et le rendu casse.
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  },
}));

// ---- Helpers Airtable ----
const AT = 'https://api.airtable.com/v0';
const headers = { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' };

async function atFetch(url, options = {}) {
  const res = await fetch(url, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message || body?.error || res.statusText;
    const err = new Error(`Airtable ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

async function listAll(tableName) {
  let records = [];
  let offset;
  do {
    const url = new URL(`${AT}/${BASE_ID}/${encodeURIComponent(tableName)}`);
    url.searchParams.set('pageSize', '100');
    if (offset) url.searchParams.set('offset', offset);
    const body = await atFetch(url);
    records = records.concat(body.records || []);
    offset = body.offset;
  } while (offset);
  // createdTime alimente le jalon « Commande créée » du parcours V11 (rental.jalons).
  return records.map(r => ({ id: r.id, createdTime: r.createdTime, ...r.fields }));
}

/* Une seule fiche par id, sans passer par le cache de table : la page de signature n'a
 * besoin que d'une location a la fois, inutile de rapatrier tout LOCATIONS pour ca. */
async function getRecord(tableName, id) {
  try {
    const r = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(tableName)}/${id}`);
    return { id: r.id, createdTime: r.createdTime, ...r.fields };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

/* Lecture d'une table, par le cache quand c'est possible. Voir cache.js pour la raison
 * pour laquelle un cache est exact sur cette base. `fresh` force la relecture : c'est
 * ce que fait le bouton Actualiser. */
const cache = creerCache();
async function readTable(key, fresh = false) {
  if (!fresh) { const enCache = cache.lire(key); if (enCache) return enCache; }
  const lignes = await listAll(TABLES[key]);
  cache.poser(key, lignes);
  return lignes;
}

function tableName(key) {
  const name = TABLES[key];
  if (!name) {
    const err = new Error('Table inconnue');
    err.status = 400;
    throw err;
  }
  return name;
}

// ---- API ----
app.get('/api/bootstrap', async (req, res) => {
  try {
    const fresh = req.query.fresh === '1'; // bouton Actualiser
    const keys = Object.keys(TABLES);
    const results = await Promise.all(keys.map(k => readTable(k, fresh)));
    const data = {};
    /* Copie de surface OBLIGATOIRE : readTable rend le tableau du cache lui-meme.
     * Sans la copie, l'injection de demo ci-dessous empilerait ses fiches dans le
     * cache a chaque appel, et elles finiraient par ressembler a de vraies donnees. */
    keys.forEach((k, i) => { data[k] = results[i].slice(); });
    if (DEMO_PIPELINE) {
      const { manquants } = ajouterDemo(data, new Date().toISOString().slice(0, 10));
      if (manquants.length) console.warn('demo : modeles absents ->', manquants.join(' | '));
    }
    res.json(data);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

/* Un dossier de demo n'existe pas dans Airtable. Sans ce garde, un clic sur « Retour
 * recu » depuis une carte de demo remonterait un 404 Airtable illisible, et le
 * relecteur croirait a une panne du CRM. Le refus dit ce qui se passe. */
const REFUS_DEMO = "Dossier de démonstration : aucune écriture possible, il n'existe pas dans Airtable.";
const estDemo = (v) => typeof v === 'string' && v.startsWith('demo-');

app.patch('/api/records/:table/:id', async (req, res) => {
  try {
    if (estDemo(req.params.id)) return res.status(400).json({ error: REFUS_DEMO });
    const name = tableName(req.params.table);
    const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(name)}/${req.params.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: req.body.fields || {}, typecast: true }),
    });
    // La reponse Airtable porte l'enregistrement complet : le cache reste exact sans relire.
    cache.majLigne(req.params.table, { id: body.id, ...body.fields });
    if (req.params.table === 'EDL') await apresValidationEdl((body.fields['Location'] || [])[0], body.fields);
    res.json({ id: body.id, ...body.fields });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.post('/api/records/:table', async (req, res) => {
  try {
    const lies = Object.values(req.body.fields || {}).flat();
    if (lies.some(estDemo)) return res.status(400).json({ error: REFUS_DEMO });
    const name = tableName(req.params.table);
    const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify({ records: [{ fields: req.body.fields || {} }], typecast: true }),
    });
    const rec = body.records[0];
    cache.majLigne(req.params.table, { id: rec.id, ...rec.fields });
    res.json({ id: rec.id, ...rec.fields });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

/* QR code pour Lumecav (Gauthier, 11/09). Encode l'URL de la page publique
 * edl-public.html pour ce dossier et ce sens. Authentifiee : c'est un operateur du CRM
 * qui l'affiche ou l'imprime pour Lumecav, pas Lumecav qui vient la chercher elle-meme
 * — la page qu'elle scanne, elle, est publique (voir /api/edl-public plus haut). */
app.get('/api/edl-qr/:locId/:sens', async (req, res) => {
  try {
    const sens = req.params.sens === 'aller' ? 'aller' : 'retour';
    const url = `${PUBLIC_BASE_URL}/edl-public.html?loc=${req.params.locId}&sens=${sens}`;
    const png = await QRCode.toBuffer(url, { type: 'png', width: 300, margin: 1 });
    res.setHeader('Content-Type', 'image/png');
    res.send(png);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// Meme upload que /api/edl-public/:locId/photo (voir traiterPhoto plus haut), pour un
// operateur qui remplit un etat des lieux depuis le CRM authentifie plutot que Lumecav
// depuis le lien public. Pas de prefixe de nom : le contexte de la location n'a pas besoin
// d'etre devine depuis l'URL, l'operateur est deja dans le bon dossier.
app.post('/api/edl-photo', recevoirPhoto, (req, res) => traiterPhoto(req, res, null));

// ---- Synchro Shopify -> Airtable (bouton Actualiser + intervalle optionnel) ----
let syncRunning = null;
function runSync() {
  if (!syncRunning) {
    syncRunning = syncShopify().then(stats => {
      // La synchro ecrit dans Airtable sans passer par les endpoints : le cache ne l'a
      // pas vue. On n'invalide que si elle a reellement ecrit, sinon chaque ouverture
      // de page (qui synchronise d'abord) viderait le cache et le rendrait inutile.
      if (stats.clientsCreated || stats.clientsUpdated) cache.vider('CLIENTS');
      if (stats.locCreated || stats.locUpdated) cache.vider('LOCATIONS');
      return stats;
    }).finally(() => { syncRunning = null; });
  }
  return syncRunning;
}
app.post('/api/sync-shopify', async (_req, res) => {
  try { res.json(await runSync()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
if (Number(process.env.SYNC_INTERVAL_MIN) > 0) {
  setInterval(() => runSync().catch(e => console.error('sync', e.message)), Number(process.env.SYNC_INTERVAL_MIN) * 60000);
}

/* ---- Moteur de relances ----
 * Il MET EN FILE, il n'envoie rien. Chaque message atterrit en « À envoyer » et attend
 * qu'un humain le libere depuis le CRM : demande de Lukas, et seul garde-fou tant que le
 * suivi transporteur n'existe pas. Aucun fournisseur d'envoi n'est d'ailleurs configure.
 *
 * Coupe par defaut. RELANCES_INTERVAL_MIN=60 dans .env pour l'allumer, apres avoir
 * regarde ce qu'un passage a blanc propose (POST /api/relances?dry=1).
 *
 * Toute la decision est dans public/scheduler.js, fonction pure et testee. Ici il ne
 * reste que la lecture, l'ecriture, et rien d'autre.
 */
/* Les variables d'un message pour CE dossier. Partagees par la mise en file (runRelances)
 * et par l'envoi (/api/envoi, objet des lignes mises en file) : deux copies finiraient par
 * annoncer deux choses differentes au meme client. */
function variablesMessage(loc, client, machine) {
  const cautionVars = varsCaution(loc);
  return {
    prenom: client ? String(client['Prénom'] || client['Nom'] || '').split(' ')[0] : '',
    modele: machine ? machine['Modèle'] : loc['Modèle commandé'],
    date_debut: dateFr(loc['Date début']),
    date_fin: dateFr(loc['Date fin prévue']),
    adresse_point_relais: pointRelais(loc['Point relais']),
    // Email 1 les reclame ; remplir() laisse {{x}} visible quand la variable manque,
    // donc chaque variable d'un modele mis en file DOIT avoir sa source ici.
    adresse_client: client ? client['Adresse'] : '',
    // SANS « € » : les modeles portent deja l'unite (« Prix : {{loyer_total_ttc}} € »),
    // et le contrat V13 aussi. L'ajouter ici donnait « 462 € € » dans les mails mis en
    // file. rental.js (varsSignature) rend deja le nombre nu, c'etait la divergence.
    loyer_total_ttc: loc['Prix location'] ?? '',
    lien_signature: `${PUBLIC_BASE_URL}/signature.html?loc=${loc.id}`,
    /* MAIL 8 et MAIL 9, meme regle que le composeur du volet (rental.js). Aucun des
     * deux n'est mis en file automatiquement aujourd'hui, mais les deux chemins doivent
     * dire la meme chose le jour ou l'un d'eux le sera : c'est a un client que ces
     * chiffres s'adressent. Une retenue non validee rend '', donc remplir() laisse
     * {{montant_retenu}} visible et le message ne peut pas passer pour complet. */
    montant_retenu: cautionVars.aValider ? '' : cautionVars.montant_retenu,
    montant_restant: cautionVars.aValider ? '' : (cautionVars.montant_restant ?? ''),
  };
}

async function runRelances({ dry } = {}) {
  const [locations, communications, modeles, clients, flotte] = await Promise.all(
    ['LOCATIONS', 'COMMUNICATIONS', 'MODELES MESSAGES', 'CLIENTS', 'FLOTTE'].map(listAll));

  const dus = messagesDus(locations, communications, new Date());
  const parNom = new Map(modeles.map(m => [m['Nom'], m]));
  const parId = new Map([...clients, ...flotte].map(r => [r.id, r]));

  const lignes = [];
  const inconnus = new Set();
  for (const d of dus) {
    const modele = parNom.get(d.modele);
    // Un modele absent de la base n'est pas une erreur fatale : on le signale et on
    // continue, sinon un seul nom mal orthographie bloquerait toutes les relances.
    if (!modele) { inconnus.add(d.modele); continue; }

    const loc = locations.find(l => l.id === d.locId);
    const client = parId.get((loc['Client'] || [])[0]);
    const machine = parId.get((loc['Machine envoyée'] || [])[0]);

    const vars = { ...variablesMessage(loc, client, machine), ...d.variables };

    lignes.push({
      fields: {
        'Titre': d.titre,
        // Le Titre porte le nom du modele en sous-chaine, pas exploitable comme cle.
        // Ce champ, lui, l'est : c'est lui qui decide des pieces jointes a l'envoi.
        'Modèle': modele['Nom'] || '',
        'Canal': modele['Canal'],
        'Statut': 'À envoyer',
        'Date': d.date,
        'Contenu': remplir(modele['Texte'], vars),
        'Location': [d.locId],
        ...(client ? { 'Client': [client.id] } : {}),
      },
    });
  }

  if (inconnus.size) console.warn('relances : modeles introuvables ->', [...inconnus].join(', '));
  if (dry || !lignes.length) return { dus: dus.length, prets: lignes.length, crees: 0, inconnus: [...inconnus], dry: !!dry };

  const url = `${AT}/${BASE_ID}/${encodeURIComponent('COMMUNICATIONS')}`;
  for (let i = 0; i < lignes.length; i += 10) {
    await atFetch(url, { method: 'POST', body: JSON.stringify({ records: lignes.slice(i, i + 10) }) });
  }
  cache.vider('COMMUNICATIONS'); // ecriture en masse hors endpoints : le cache ne l'a pas vue
  return { dus: dus.length, prets: lignes.length, crees: lignes.length, inconnus: [...inconnus], dry: false };
}

app.post('/api/relances', async (req, res) => {
  try { res.json(await runRelances({ dry: req.query.dry === '1' })); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

if (Number(process.env.RELANCES_INTERVAL_MIN) > 0) {
  setInterval(() => runRelances().catch(e => console.error('relances', e.message)),
    Number(process.env.RELANCES_INTERVAL_MIN) * 60000);
  console.log(`Relances : toutes les ${process.env.RELANCES_INTERVAL_MIN} min, mise en file uniquement.`);
}

/* ---- Suivi des colis (La Poste Suivi v2) ----
 * Ne fait qu'une chose : quand le RETOUR est confirme livre par le transporteur, pose
 * exactement le meme patch que le bouton "Colis reçu en retour" (app.js, PATCH_JOURNAL) —
 * meme etape, meme champ — plus une ligne au journal COMMUNICATIONS pour dire que c'est
 * arrive tout seul.
 *
 * Le sens ALLER n'est PAS ecrit ici alors qu'aInterroger le rend : sa condition d'arret
 * est "Date début", qui est la date de location PREVUE synchronisee depuis Shopify
 * (shopify-sync.js), pas un signal de livraison. L'ecraser casserait la duree et la
 * facturation (loyerFinal). Tant qu'aucun champ dedie n'existe pour "livre chez le
 * client", l'aller reste interroge par aInterroger mais son resultat n'est pas ecrit.
 *
 * Coupe par defaut comme le reste : sans LAPOSTE_KEY, Suivi.suivre() repond
 * { connu:false } sans jamais appeler La Poste (voir suivi.js). SUIVI_INTERVAL_MIN dans
 * .env pour allumer la boucle ; POST /api/suivi?dry=1 pour voir ce qu'elle ferait sans
 * rien ecrire, meme principe que /api/relances?dry=1.
 */
async function runSuivi({ dry } = {}) {
  const locations = await listAll(tableName('LOCATIONS'));
  const aInterroger = Suivi.aInterroger(locations, Rental).filter(x => x.sens === 'retour');

  const resultats = [];
  for (const item of aInterroger) {
    const r = await Suivi.suivre(item.idship, { env: process.env });
    resultats.push({ ...item, ...r });
    if (dry || !r.connu || !r.rendu) continue;

    try {
      const patch = {
        'Étape': '8. Retour reçu / contrôle',
        // Date de l'evenement rapporte par le transporteur, pas la date du sondage : le
        // depot peut avoir eu lieu avant qu'on interroge. Repli sur aujourd'hui si le
        // transporteur ne date pas l'evenement (rare, voir suivi.js).
        'Date retour effective': (r.date || new Date().toISOString()).slice(0, 10),
      };
      const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(tableName('LOCATIONS'))}/${item.locId}`, {
        method: 'PATCH',
        body: JSON.stringify({ fields: patch, typecast: true }),
      });
      cache.majLigne('LOCATIONS', { id: body.id, ...body.fields });

      const loc = locations.find(l => l.id === item.locId);
      const journal = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent(tableName('COMMUNICATIONS'))}`, {
        method: 'POST',
        body: JSON.stringify({
          records: [{
            fields: {
              'Titre': 'Colis reçu',
              'Canal': 'Action',
              'Statut': 'Fait',
              'Date': new Date().toISOString(),
              'Contenu': `Suivi La Poste : ${item.idship}${r.libelle ? ', ' + r.libelle : ''}`,
              'Par': 'Suivi auto (La Poste)',
              'Location': [item.locId],
              'Client': loc ? (loc['Client'] || []) : [],
            },
          }],
          typecast: true,
        }),
      });
      cache.majLigne('COMMUNICATIONS', { id: journal.records[0].id, ...journal.records[0].fields });
    } catch (e) {
      // Best-effort, comme apresValidationEdl : un raté ici ne doit jamais casser la
      // boucle pour les dossiers suivants, ni faire planter l'intervalle.
      console.error('runSuivi patch', item.locId, e.message);
    }
  }
  return { interroges: aInterroger.length, resultats, dry: !!dry };
}

app.post('/api/suivi', async (req, res) => {
  try { res.json(await runSuivi({ dry: req.query.dry === '1' })); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

if (Number(process.env.SUIVI_INTERVAL_MIN) > 0) {
  setInterval(() => runSuivi().catch(e => console.error('suivi', e.message)),
    Number(process.env.SUIVI_INTERVAL_MIN) * 60000);
  console.log(`Suivi colis : toutes les ${process.env.SUIVI_INTERVAL_MIN} min, retour uniquement.`);
}

/* Produit la facture d'une location : ecrit le registre (table FACTURES, numerotation
 * chronologique sans trou) puis rend le PDF. Extrait de la route ci-dessous le 11/09 pour
 * que l'envoi du mail 8 (pieceJointeDynamique, plus bas) partage EXACTEMENT le meme
 * chemin que le bouton « facture » du CRM : une seule fonction qui numerote et rend, pas
 * une copie qui pourrait un jour diverger (deux facture numero X pour le meme dossier).
 *
 * Leve avec .status pose : 409 + .questions/.variables si le fiscal n'est pas tranche
 * (repris tel quel par la route), 404 si la location n'existe pas. Ne renvoie jamais de
 * facture a moitie ecrite : le registre est ecrit avant le rendu, comme avant. */
async function genererFacture(locationId) {
  const config = configFiscale();
  const manque = Facture.fiscalManquant(config);
  if (manque.length) {
    const err = new Error('Facturation non configurée : le régime fiscal doit être tranché avant toute émission.');
    err.status = 409;
    err.questions = manque.map(m => m.question);
    // Le vrai nom de la variable, pas un nom derive de la cle : dire a l'operateur de
    // renseigner « FACTURE_PREFIXENUMERO » l'enverrait poser une variable que personne
    // ne lit (trouve en appelant la route pour de vrai).
    err.variables = manque.map(m => VARS_FISCALES[m.cle]).filter(Boolean);
    throw err;
  }

  const loc = await getRecord('LOCATIONS', locationId);
  if (!loc) { const err = new Error('Location introuvable.'); err.status = 404; throw err; }
  const client = (loc['Client'] || [])[0] ? await getRecord('CLIENTS', loc['Client'][0]) : null;
  const locations = await readTable('LOCATIONS');
  const lf = loyerFinal(loc, locations);

  const annee = new Date().getFullYear();
  const rang = await rangFactureSuivant(annee);
  const numero = Facture.numero(config.prefixeNumero, annee, rang);

  const facture = {
    numero,
    date: dateFr(new Date().toISOString().slice(0, 10)),
    reference: loc['Référence'] || '',
    client: {
      nom: client ? client['Nom'] : '',
      adresse: client ? client['Adresse'] : '',
      email: client ? client['Email'] : '',
    },
    lignes: Facture.lignes(loc, lf, []),
    reglement: 'Payé à la commande',
  };

  // Le registre s'ecrit AVANT de rendre le document : une facture remise a un client
  // sans trace dans le registre serait un trou dans la suite, exactement ce que la
  // numerotation doit empecher.
  await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent('FACTURES')}`, {
    method: 'POST',
    body: JSON.stringify({
      records: [{
        fields: {
          'Numéro': numero,
          'Année': annee,
          'Rang': rang,
          'Date': new Date().toISOString(),
          'Location': [loc.id],
          'Total TTC': Facture.totaux(facture.lignes, config).ttc,
        },
      }],
      typecast: true,
    }),
  });

  const doc = pdf(Facture.blocs(facture, config, LARGEUR), {
    titre: `Facture ${numero}`, marque: Facture.MARQUE_FACTURE,
  });
  return { numero, doc };
}

app.post('/api/facture/:id', async (req, res) => {
  try {
    const { numero, doc } = await genererFacture(req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${numero}.pdf"`);
    res.send(doc);
  } catch (e) {
    const corps = { error: e.message };
    if (e.questions) { corps.questions = e.questions; corps.variables = e.variables; }
    res.status(e.status || 500).json(corps);
  }
});

/* ---- Etat des lieux : demande de generation, cote CRM (authentifie) ----
 * Le rendu lui-meme (rendreEtatDesLieux, GET /api/etat-des-lieux/:id/pdf) vit plus haut
 * dans ce fichier, AVANT le garde de session : c'est Airtable, pas un navigateur connecte,
 * qui va chercher ce fichier des que cette route le lui demande. Cette route-ci, elle,
 * reste derriere le garde : c'est une action operateur qui consomme un appel Airtable. */
app.post('/api/etat-des-lieux/:id/generer-pdf', async (req, res) => {
  try {
    const rec = await getRecord('ETATS DES LIEUX', req.params.id);
    if (!rec) return res.status(404).json({ error: 'État des lieux introuvable.' });
    // Verifie AVANT de demander a Airtable de venir chercher le fichier : un rendu casse
    // doit rester un 500 lisible ici, pas un champ PDF vide sans explication la-bas.
    await rendreEtatDesLieux(req.params.id);

    const url = `${PUBLIC_BASE_URL}/api/etat-des-lieux/${req.params.id}/pdf`;
    const body = await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent('ETATS DES LIEUX')}/${req.params.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        fields: { PDF: [{ url, filename: `etat-des-lieux-${req.params.id}.pdf` }] },
        typecast: true,
      }),
    });
    res.json({ id: body.id, pdf: body.fields['PDF'] || null });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

/* ---- Envoi reel d'un message de la file ----
 * Le moteur ci-dessus met en file. CET endpoint est le seul chemin par lequel un message
 * peut REELLEMENT partir vers un client, et il ne se declenche qu'a la main, depuis le CRM.
 * Rien ne l'appelle automatiquement, volontairement.
 *
 * Deux verrous vivent dans sender.js : ENVOI_ACTIF=1 dans .env, et le fournisseur du canal
 * configure. Sans les deux, il repond 409 avec une raison lisible et ne touche a aucun
 * reseau. C'est le mode normal aujourd'hui : regle de Saad du 24/08, le montage se construit,
 * l'activation se demande.
 */
app.get('/api/envoi/etat', (_req, res) => res.json(etatEnvoi()));

/* Les mails 7/8/9 promettent un document dans leur propre texte (« votre facture est
 * jointe », le lien vers l'etat des lieux). Contrairement aux guides statiques
 * (PIECES_JOINTES dans sender.js), ce fichier n'existe pas sur le disque : il faut le
 * produire pour CE dossier, ici, juste avant l'envoi. Voir PIECES_JOINTES_DYNAMIQUES dans
 * sender.js pour la table qui declare quel modele attend quel type de document.
 *
 * Rend null si ce modele n'attend rien de dynamique (comportement d'avant, inchange).
 * Leve avec .status pose si le document promis ne peut pas etre produit : le mail ne doit
 * jamais partir a moitie tenu (« tout est en ordre » sans l'etat des lieux, « votre
 * facture est jointe » sans facture), donc on bloque l'envoi plutot que d'envoyer sans
 * piece — meme discipline que le garde-fou fiscal de genererFacture(). */
async function pieceJointeDynamique(comm) {
  const type = PIECES_JOINTES_DYNAMIQUES[comm['Modèle']];
  if (!type) return null;

  const locId = (comm['Location'] || [])[0];
  if (!locId) {
    const err = new Error("Ce message n'est rattaché à aucune location, impossible de produire sa pièce jointe.");
    err.status = 409;
    throw err;
  }

  if (type === 'etat-des-lieux' || type === 'etat-des-lieux-aller') {
    const aller = type === 'etat-des-lieux-aller';
    const rec = aller ? await etatDesLieuxAllerDe(locId) : await etatDesLieuxRetourDe(locId);
    if (!rec) {
      const err = new Error(`Aucun état des lieux ${aller ? 'aller' : 'retour'} validé pour cette location : ce mail ne peut pas partir sans sa pièce jointe.`);
      err.status = 409;
      throw err;
    }
    const doc = await rendreEtatDesLieux(rec.id);
    return { content: doc.toString('base64'), name: `etat-des-lieux-${rec['Référence'] || rec.id}.pdf` };
  }

  /* Le contrat part en piece jointe de l'Email 2 (son declencheur en base dit
   * « Pièces jointes : contrat »). Produit par la MEME fonction que la route publique :
   * le PDF que le client recoit et celui qu'il retelechargera plus tard depuis le lien
   * ne peuvent pas diverger. A ce moment-la il n'est pas encore signe, et c'est normal,
   * c'est le document qu'on lui demande de signer. */
  if (type === 'contrat') {
    const { loc, doc } = await genererContrat(locId);
    return { content: doc.toString('base64'), name: `contrat-${loc['Référence'] || locId}.pdf` };
  }

  // type === 'facture'
  const { numero, doc } = await genererFacture(locId);
  return { content: doc.toString('base64'), name: `${numero}.pdf` };
}

app.post('/api/envoi/:id', async (req, res) => {
  try {
    const [comms, clients, locations] = await Promise.all(
      ['COMMUNICATIONS', 'CLIENTS', 'LOCATIONS'].map(listAll));

    const comm = comms.find(c => c.id === req.params.id);
    if (!comm) return res.status(404).json({ error: 'Message introuvable' });
    // Un double clic ne doit pas envoyer deux fois le meme message a un client.
    if (comm['Statut'] === 'Envoyé') return res.status(409).json({ error: 'Ce message est déjà marqué envoyé.' });

    const canal = comm['Canal'];
    const { client, adresse } = destinataire(comm, clients, locations);
    if (!client) return res.status(409).json({ error: 'Aucun client rattaché à ce message.' });
    if (!adresse) {
      return res.status(409).json({ error: `Le client n'a pas ${canal === 'Email' ? "d'email" : 'de téléphone'} renseigné.` });
    }

    /* L'objet : le Titre, sauf pour une ligne mise en file par le planificateur, dont le
     * Titre est la cle de dedup (voir objetEmail dans scheduler.js). Tables lues seulement
     * dans ce cas, et par le cache : l'endpoint fait deja trois lectures et Airtable
     * plafonne a 5 requetes par seconde. */
    let objet = comm['Titre'] || '';
    if (canal === 'Email' && estTitreAuto(objet)) {
      const [modeles, flotte] = await Promise.all([readTable('MODELES'), readTable('FLOTTE')]);
      const loc = locations.find(l => l.id === (comm['Location'] || [])[0]);
      const machine = loc && flotte.find(f => f.id === (loc['Machine envoyée'] || [])[0]);
      objet = objetEmail(objet, modeles.find(m => m['Nom'] === comm['Modèle']),
        loc ? variablesMessage(loc, client, machine) : {});
    }

    // `modele` decide des pieces jointes (sender.js, PIECES_JOINTES + PIECES_JOINTES_DYNAMIQUES).
    // Vide sur les messages mis en file avant l'ajout du champ, et sur ceux ecrits a la
    // main : dans les deux cas rien n'est joint, ce qui est le comportement d'avant.
    // Pas de `titre` : sender.js s'en servait d'objet de repli, soit la cle interne.
    const msg = {
      canal, destinataire: adresse,
      texte: comm['Contenu'] || '', objet, modele: comm['Modèle'] || '',
    };

    let pj;
    try {
      pj = await pieceJointeDynamique(comm);
    } catch (e) {
      return res.status(e.status || 500).json({ error: e.message, envoye: false });
    }
    if (pj) msg.pj = [pj];

    const raison = blocage(msg, process.env);
    if (raison) return res.status(409).json({ error: raison, envoye: false });

    const r = await envoyer(msg, {});
    if (!r.envoye) return res.status(502).json({ error: r.raison, corps: r.corps, envoye: false });

    /* A partir d'ici le message EST parti chez le client. Plus rien ne peut le rattraper.
     *
     * Si l'ecriture Airtable echoue maintenant, le message reste affiche « À envoyer » alors
     * qu'il est deja parti, et quelqu'un le renverra. Le cas est plausible : Airtable limite
     * a 5 requetes par seconde et cet endpoint en a deja fait trois.
     *
     * Ce catch existe donc uniquement pour que l'echec ne ressemble PAS a un echec d'envoi.
     * Il rend 207, pas 500 : l'envoi a reussi, seule la trace manque. Le CRM laisse le bouton
     * desactive dans ce cas, contrairement a une vraie erreur. */
    try {
      await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent('COMMUNICATIONS')}/${comm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ fields: { 'Statut': 'Envoyé', 'Date': new Date().toISOString() }, typecast: true }),
      });
      cache.vider('COMMUNICATIONS');
    } catch (e) {
      console.error('ENVOI OK MAIS TRACE PERDUE', comm.id, e.message);
      return res.status(207).json({
        envoye: true,
        traceEcrite: false,
        canal,
        destinataire: adresse,
        test: r.test || false,
        error: `Message bien envoyé, mais Airtable n'a pas pu être mis à jour (${e.message}). `
          + 'NE PAS renvoyer : passer le statut à « Envoyé » à la main.',
      });
    }
    /* Le contrat vient de partir : on pose « Signature envoyée le » sur la location.
     * Ce n'est pas cosmetique. Les relances J+1 et J+3 du scheduler lisent CE champ et
     * rien d'autre ; sans lui elles ne se declenchent jamais, et la regle d'envoi du
     * contrat, elle, continue de croire que rien n'est parti. Sur les 16 dossiers de la
     * base le champ etait vide partout, ce qui explique qu'aucune relance signature ne
     * soit jamais sortie.
     *
     * Ecriture a part, apres coup : un echec ici ne doit pas faire croire que l'envoi a
     * rate, le mail est deja chez le client. Il se voit dans la reponse (relancesArmees)
     * plutot que de disparaitre dans les logs, parce que la consequence est silencieuse. */
    let relancesArmees = null;
    const locDuContrat = (comm['Location'] || [])[0];
    if (comm['Modèle'] === 'Email 2 - Contrat à signer' && locDuContrat) {
      try {
        await atFetch(`${AT}/${BASE_ID}/${encodeURIComponent('LOCATIONS')}/${locDuContrat}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fields: { 'Signature statut': 'Envoyé', 'Signature envoyée le': new Date().toISOString() },
            typecast: true,
          }),
        });
        cache.vider('LOCATIONS');
        relancesArmees = true;
      } catch (e) {
        console.error('CONTRAT ENVOYE MAIS DATE NON POSEE', comm.id, e.message);
        relancesArmees = false;
      }
    }

    res.json({ envoye: true, traceEcrite: true, canal, destinataire: adresse, test: r.test || false,
      ...(relancesArmees === null ? {} : { relancesArmees }) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message, envoye: false });
  }
});

app.listen(PORT, () => {
  console.log(`CRM Exoboost sur http://localhost:${PORT}`);
  if (!API_KEY) console.warn('ATTENTION : AIRTABLE_API_KEY manquante dans .env');
});
