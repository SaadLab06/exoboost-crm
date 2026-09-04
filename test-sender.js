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
  console.log('# SMS : SMSFactor');

  const ENV_SMS = { ENVOI_ACTIF: '1', SMS_KEY: 'tok', SMS_EXPEDITEUR: 'ExoBoost' };

  t = espion({ ok: true, status: 200, text: async () => JSON.stringify({ status: 1, message: 'OK' }) });
  r = await envoyer({ canal: 'SMS', destinataire: '0781678469', texte: 'Bonjour' }, { env: ENV_SMS, transport: t });
  check('SMSFactor : le message part', r.envoye === true);
  check('SMSFactor : URL fixe', t.appels[0].url === 'https://api.smsfactor.com/send');
  check('SMSFactor : methode POST', t.appels[0].options.method === 'POST');
  check('SMSFactor : le jeton passe en Bearer', t.appels[0].options.headers.Authorization === 'Bearer tok');
  let corpsSms = JSON.parse(t.appels[0].options.body);
  check('SMSFactor : numero local normalise en 33...',
    corpsSms.sms.recipients.gsm[0].value === '33781678469');
  check('SMSFactor : texte et expediteur transmis',
    corpsSms.sms.message.text === 'Bonjour' && corpsSms.sms.message.sender === 'ExoBoost');

  t = espion({ ok: true, status: 200, text: async () => JSON.stringify({ status: 1 }) });
  await envoyer({ canal: 'SMS', destinataire: '+33618374396', texte: 'x' }, { env: ENV_SMS, transport: t });
  check('SMSFactor : numero deja au format +33 normalise pareil',
    JSON.parse(t.appels[0].options.body).sms.recipients.gsm[0].value === '33618374396');

  t = espion({ ok: true, status: 200, text: async () => JSON.stringify({ status: -2, message: 'credit insuffisant' }) });
  r = await envoyer(MSG_SMS(), { env: ENV_SMS, transport: t });
  check('SMSFactor : un HTTP 200 avec status different de 1 est un echec',
    r.envoye === false && /echec/.test(r.raison));

  console.log('');
  console.log('# Email : Brevo');

  const ENV_EMAIL = { ENVOI_ACTIF: '1', EMAIL_KEY: 'xkeysib-test' };
  t = espion({ ok: true, status: 201, text: async () => '{"messageId":"<abc@brevo>"}' });
  r = await envoyer({ canal: 'Email', destinataire: 'a@b.fr', objet: 'Sujet', texte: 'Corps' }, { env: ENV_EMAIL, transport: t });
  check('Brevo : le message part', r.envoye === true);
  check('Brevo : URL transactionnelle', t.appels[0].url === 'https://api.brevo.com/v3/smtp/email');
  check('Brevo : methode POST', t.appels[0].options.method === 'POST');
  check('Brevo : la cle passe dans l entete api-key', t.appels[0].options.headers['api-key'] === 'xkeysib-test');
  const corpsEmail = JSON.parse(t.appels[0].options.body);
  check('Brevo : destinataire dans to[]', corpsEmail.to[0].email === 'a@b.fr');
  check('Brevo : sujet transmis', corpsEmail.subject === 'Sujet');
  check('Brevo : corps texte transmis', corpsEmail.textContent === 'Corps');
  check('Brevo : expediteur par defaut', corpsEmail.sender.email === 'contact@exoboost.fr');

  // Le sujet vide est un vrai cas (un modele SMS recycle en Email n'a pas d'objet) et
  // Brevo rejette la requete : le repli evite un envoi perdu pour un champ manquant.
  t = espion({ ok: true, status: 201, text: async () => '' });
  await envoyer({ canal: 'Email', destinataire: 'a@b.fr', texte: 'x' }, { env: ENV_EMAIL, transport: t });
  check('Brevo : un sujet vide recoit un repli', JSON.parse(t.appels[0].options.body).subject === 'Message ExoBoost');

  // Le piege qui a motive la bascule : sans conversion, les sauts de ligne du modele
  // Airtable disparaissent dans la partie HTML, celle que la plupart des clients affichent.
  t = espion({ ok: true, status: 201, text: async () => '' });
  await envoyer({ canal: 'Email', destinataire: 'a@b.fr', objet: 'S', texte: 'ligne A\nligne B' }, { env: ENV_EMAIL, transport: t });
  const html = JSON.parse(t.appels[0].options.body).htmlContent;
  check('Brevo : les sauts de ligne deviennent des <br>', html.includes('ligne A<br>ligne B'));
  check('Brevo : le corps est enveloppe dans le gabarit ExoBoost',
    html.startsWith('<!doctype html>') && html.includes('#307CF9') && html.includes('contact@exoboost.fr'));

  // Le gabarit ne doit pas dependre d'un hebergement tiers : sans PUBLIC_BASE_URL il
  // retombe sur un logo texte plutot que sur une image cassee.
  check('Brevo : sans PUBLIC_BASE_URL, pas d image cassee',
    !html.includes('<img') && html.includes('>ExoBoost<'));

  t = espion({ ok: true, status: 201, text: async () => '' });
  await envoyer({ canal: 'Email', destinataire: 'a@b.fr', objet: 'S', texte: 'x' },
    { env: { ...ENV_EMAIL, PUBLIC_BASE_URL: 'https://crm.exoboost.test/' }, transport: t });
  check('Brevo : le logo vient du CRM, sans double slash',
    JSON.parse(t.appels[0].options.body).htmlContent.includes('src="https://crm.exoboost.test/logo.png"'));

  t = espion({ ok: true, status: 201, text: async () => '' });
  await envoyer({ canal: 'Email', destinataire: 'a@b.fr', objet: 'S', texte: 'a & b <c>' }, { env: ENV_EMAIL, transport: t });
  check('Brevo : le HTML est echappe avant tout',
    JSON.parse(t.appels[0].options.body).htmlContent.includes('a &amp; b &lt;c&gt;'));

  // Les modeles collent des URL brutes : sans ce traitement le client recoit un lien
  // de signature non cliquable, et le parcours s'arrete la.
  t = espion({ ok: true, status: 201, text: async () => '' });
  await envoyer({ canal: 'Email', destinataire: 'a@b.fr', objet: 'S',
    texte: 'Signer ici : https://crm.exoboost.test/signature.html?loc=rec123\nMerci' },
    { env: ENV_EMAIL, transport: t });
  const htmlLien = JSON.parse(t.appels[0].options.body).htmlContent;
  check('Brevo : une URL brute devient un lien cliquable',
    htmlLien.includes('<a href="https://crm.exoboost.test/signature.html?loc=rec123"'));
  check('Brevo : le lien s arrete au saut de ligne',
    !htmlLien.includes('rec123<br>Merci"'));

  t = espion({ ok: true, status: 201, text: async () => '' });
  await envoyer({ canal: 'Email', destinataire: 'a@b.fr', objet: 'S', texte: 'x' },
    { env: { ...ENV_EMAIL, EMAIL_EXPEDITEUR: 'sav@exoboost.fr', EMAIL_EXPEDITEUR_NOM: 'SAV' }, transport: t });
  const exp = JSON.parse(t.appels[0].options.body).sender;
  check('Brevo : l expediteur se surcharge par env', exp.email === 'sav@exoboost.fr' && exp.name === 'SAV');

  function MSG_SMS() { return { canal: 'SMS', destinataire: '0612345678', texte: 'x' }; }

  console.log('');
  console.log('# mode test : rien ne peut atteindre un vrai client');

  t = espion({ ok: true, status: 200, text: async () => JSON.stringify({ status: 1 }) });
  r = await envoyer({ canal: 'SMS', destinataire: '0699887766', texte: 'Bonjour vrai client' },
    { env: { ...ENV_SMS, SMS_TEST_NUMERO: '0611223344' }, transport: t });
  check('SMS_TEST_NUMERO redirige, le vrai numero n est jamais appele',
    JSON.parse(t.appels[0].options.body).sms.recipients.gsm[0].value === '33611223344');
  check('le texte garde le vrai destinataire pour ne pas se perdre',
    /\[TEST pour 0699887766\]/.test(JSON.parse(t.appels[0].options.body).sms.message.text));
  check('la reponse signale que c etait un test', r.test === true);

  t = espion({ ok: true, status: 201, text: async () => '' });
  r = await envoyer({ canal: 'Email', destinataire: 'client-reel@example.com', texte: 'x' },
    { env: { ...ENV_EMAIL, EMAIL_TEST_ADRESSE: 'moi@exoboost.test' }, transport: t });
  check('EMAIL_TEST_ADRESSE redirige, la vraie adresse n est jamais contactee',
    JSON.parse(t.appels[0].options.body).to[0].email === 'moi@exoboost.test');
  check('reponse Email marquee test', r.test === true);

  t = espion({ ok: true, status: 200, text: async () => JSON.stringify({ status: 1 }) });
  r = await envoyer({ canal: 'SMS', destinataire: '0699887766', texte: 'x' }, { env: ENV_SMS, transport: t });
  check('sans SMS_TEST_NUMERO, le vrai numero est utilise et ce n est pas marque test',
    JSON.parse(t.appels[0].options.body).sms.recipients.gsm[0].value === '33699887766' && r.test === false);

  const eTest = etat({ ...ENV_SMS, SMS_TEST_NUMERO: '0611223344' });
  check('l etat affiche le mode test actif, pour ne pas l oublier allume',
    eTest.test.SMS === '0611223344' && eTest.test.Email === undefined);

  // Preuve la plus dure a contourner : la ligne exacte que server.js construit (adresse
  // REELLE, calculee AVANT tout mode test, exactement comme /api/envoi/:id le fait), et
  // on verifie que ce vrai numero/email n'est JAMAIS la CIBLE d'envoi (URL, champ
  // destinataire du fournisseur). Il reste volontairement lisible dans le TEXTE du
  // message ("[TEST pour ...]"), c'est la seule trace acceptee, verifiee a part.
  t = espion({ ok: true, status: 200, text: async () => JSON.stringify({ status: 1 }) });
  r = await envoyer({ canal: 'SMS', destinataire: '0699887766', texte: 'Bonjour' },
    { env: { ...ENV_SMS, SMS_TEST_NUMERO: '0611223344' }, transport: t });
  check('le vrai numero n apparait pas dans l URL appelee',
    !t.appels[0].url.includes('699887766'));
  check('le vrai numero n est JAMAIS le champ destinataire du fournisseur',
    JSON.parse(t.appels[0].options.body).sms.recipients.gsm[0].value !== '33699887766');
  check('le vrai numero reste lisible dans le texte, pour la tracabilite du test',
    JSON.parse(t.appels[0].options.body).sms.message.text.includes('0699887766'));

  t = espion({ ok: true, status: 201, text: async () => '' });
  r = await envoyer({ canal: 'Email', destinataire: 'henri.bensadoun@example.com', texte: 'Bonjour' },
    { env: { ...ENV_EMAIL, EMAIL_TEST_ADRESSE: 'moi@exoboost.test' }, transport: t });
  check('la vraie adresse n apparait pas dans l URL appelee',
    !t.appels[0].url.includes('henri.bensadoun'));
  check('la vraie adresse n est JAMAIS le destinataire Brevo',
    JSON.parse(t.appels[0].options.body).to[0].email !== 'henri.bensadoun@example.com');
  check('la vraie adresse reste lisible dans le texte, pour la tracabilite du test',
    JSON.parse(t.appels[0].options.body).textContent.includes('henri.bensadoun@example.com'));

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
