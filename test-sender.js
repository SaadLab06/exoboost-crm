/* L'adaptateur d'envoi, et surtout son verrou.
 *
 * Le transport est injecte, donc AUCUN octet ne sort pendant ces tests. C'est la seule
 * facon honnete de tester un envoyeur : un test qui appelle le vrai reseau finit un jour
 * par ecrire a un vrai client.
 *
 * Le test qui compte vraiment ici est le premier bloc : coupe par defaut.
 *
 * Usage : node test-sender.js
 */
'use strict';
const assert = require('assert');
const { envoyer, blocage, etat, destinataire } = require('./sender.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

// Un transport espion : il note ce qu'on lui demande et ne parle a personne.
function espion(reponse) {
  const appels = [];
  const t = async (url, options) => {
    appels.push({ url, options });
    return reponse || { ok: true, status: 200, text: async () => '' };
  };
  t.appels = appels;
  return t;
}

const MSG = { canal: 'WhatsApp', destinataire: '33612345678', texte: 'Bonjour' };
const ENV_WA = { ENVOI_ACTIF: '1', WHATSAPP_URL: 'http://exemple:32769', WHATSAPP_INSTANCE: 'exoboost leads', WHATSAPP_KEY: 'k' };

console.log('# le verrou : rien ne part par defaut');

// Regle absolue posee par Saad le 24/08. Si ce bloc casse un jour, l'outil est capable
// d'ecrire a un vrai client sans que personne l'ait decide.
(async () => {
  let t = espion();
  let r = await envoyer(MSG, { env: {}, transport: t });
  check('sans ENVOI_ACTIF, rien ne part', r.envoye === false);
  check('sans ENVOI_ACTIF, le reseau n est meme pas touche', t.appels.length === 0);
  check('la raison est explicite', /ENVOI_ACTIF/.test(r.raison));

  t = espion();
  r = await envoyer(MSG, { env: { ...ENV_WA, ENVOI_ACTIF: '0' }, transport: t });
  check('ENVOI_ACTIF=0 ne suffit pas a activer', r.envoye === false && t.appels.length === 0);

  t = espion();
  r = await envoyer(MSG, { env: { ENVOI_ACTIF: '1' }, transport: t });
  check('actif mais fournisseur absent : rien ne part', r.envoye === false && t.appels.length === 0);
  check('la raison nomme ce qui manque', /WHATSAPP_URL/.test(r.raison));

  console.log('');
  console.log('# une fois les deux verrous leves');

  t = espion();
  r = await envoyer(MSG, { env: ENV_WA, transport: t });
  check('le message part', r.envoye === true);
  check('un seul appel reseau', t.appels.length === 1);
  check('URL Evolution API correcte',
    t.appels[0].url === 'http://exemple:32769/message/sendText/exoboost%20leads');
  check('methode POST', t.appels[0].options.method === 'POST');
  check('la cle passe dans l entete apikey', t.appels[0].options.headers.apikey === 'k');
  const corps = JSON.parse(t.appels[0].options.body);
  check('le corps porte le numero et le texte',
    corps.number === '33612345678' && corps.text === 'Bonjour');

  // Une URL finissant par / ne doit pas produire un double slash : certains proxys
  // repondent 404 la-dessus, et le message serait perdu sans erreur claire.
  t = espion();
  await envoyer(MSG, { env: { ...ENV_WA, WHATSAPP_URL: 'http://exemple:32769/' }, transport: t });
  check('une URL avec slash final ne double pas le slash',
    t.appels[0].url === 'http://exemple:32769/message/sendText/exoboost%20leads');

  console.log('');
  console.log('# les champs manquants');

  t = espion();
  r = await envoyer({ canal: 'WhatsApp', texte: 'x' }, { env: ENV_WA, transport: t });
  check('sans destinataire, rien ne part', r.envoye === false && t.appels.length === 0);
  t = espion();
  r = await envoyer({ canal: 'WhatsApp', destinataire: '336', texte: '' }, { env: ENV_WA, transport: t });
  check('un texte vide ne part pas', r.envoye === false && t.appels.length === 0);
  t = espion();
  r = await envoyer({ canal: 'Pigeon', destinataire: '336', texte: 'x' }, { env: ENV_WA, transport: t });
  check('un canal inconnu est une erreur, pas un envoi', r.envoye === false && /inconnu/.test(r.raison));

  // Un appel telephonique n'a pas de fournisseur : c'est un humain qui decroche. Ce n'est
  // pas une panne, et le CRM ne doit pas l'afficher comme telle.
  r = await envoyer({ canal: 'Appel', destinataire: '336', texte: 'x' }, { env: ENV_WA, transport: espion() });
  check('un Appel se fait a la main', r.envoye === false && /a la main/.test(r.raison));

  console.log('');
  console.log('# quand le fournisseur repond mal');

  r = await envoyer(MSG, { env: ENV_WA, transport: espion({ ok: false, status: 401, text: async () => 'bad key' }) });
  check('un 401 est signale, pas avale', r.envoye === false && /401/.test(r.raison));
  check('le corps de l erreur est conserve pour le diagnostic', r.corps === 'bad key');

  const casse = async () => { throw new Error('ECONNREFUSED'); };
  r = await envoyer(MSG, { env: ENV_WA, transport: casse });
  check('un fournisseur injoignable ne fait pas planter la boucle',
    r.envoye === false && /injoignable/.test(r.raison));

  console.log('');
  console.log('# etat affichable sans rien tenter');

  let e = etat({});
  check('coupe par defaut', e.actif === false);
  check('WhatsApp non configure au depart', e.canaux.WhatsApp === 'non configure');
  check('Email et SMS attendent un fournisseur',
    e.canaux.Email === 'non configure' && e.canaux.SMS === 'non configure');
  check('l Appel est marque manuel', e.canaux.Appel === 'manuel');

  e = etat({ ...ENV_WA, ENVOI_ACTIF: '' });
  check('configure mais coupe, l etat le dit', e.canaux.WhatsApp === 'configure, envoi coupe');
  e = etat(ENV_WA);
  check('les deux verrous leves, WhatsApp est pret', e.actif === true && e.canaux.WhatsApp === 'pret');

  check('blocage() repond sans rien envoyer', blocage(MSG, {}) !== null && blocage(MSG, ENV_WA) === null);

  console.log('');
  console.log('# a qui le message part');

  const CL = { id: 'recC', 'Nom': 'Dupont', 'Email': 'a@b.fr', 'Téléphone': '33612345678' };
  const LOC = { id: 'recL', 'Client': ['recC'] };

  check('un SMS part au telephone',
    destinataire({ 'Canal': 'SMS', 'Client': ['recC'] }, [CL], []).adresse === '33612345678');
  check('un WhatsApp part au telephone',
    destinataire({ 'Canal': 'WhatsApp', 'Client': ['recC'] }, [CL], []).adresse === '33612345678');
  // Un fournisseur SMS a qui on donne une adresse email ne rate pas toujours proprement :
  // certains facturent le message et le jettent. Le choix du champ se fait donc ici.
  check('un Email part a l email',
    destinataire({ 'Canal': 'Email', 'Client': ['recC'] }, [CL], []).adresse === 'a@b.fr');

  // Une ligne saisie a la main dans Airtable peut n avoir que la location.
  check('sans lien client, on retombe sur le client de la location',
    destinataire({ 'Canal': 'SMS', 'Location': ['recL'] }, [CL], [LOC]).adresse === '33612345678');
  check('sans client ni location, pas de destinataire',
    destinataire({ 'Canal': 'SMS' }, [CL], [LOC]).client === null);
  check('un client sans telephone ne donne pas d adresse',
    destinataire({ 'Canal': 'SMS', 'Client': ['recC'] }, [{ id: 'recC', 'Email': 'a@b.fr' }], []).adresse === null);
  check('un client sans email ne donne pas d adresse pour un Email',
    destinataire({ 'Canal': 'Email', 'Client': ['recC'] }, [{ id: 'recC', 'Téléphone': '336' }], []).adresse === null);

  console.log('');
  console.log(ok + ' verifications OK. Aucun octet n a quitte la machine.');
})().catch(e => { console.error(e.message); process.exit(1); });
