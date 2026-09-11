/* Upload de photos vers Google Drive (Gauthier, 11/09 : remplacer le lien colle a la main
 * par un bouton « Choisir la photo »). Upload en tant que contactexoboost@gmail.com elle-
 * meme (OAuth refresh_token, autorise une fois le 11/09), pas un compte de service : un
 * compte de service n'a AUCUN quota de stockage sur un Drive personnel, verifie contre le
 * vrai dossier ("Service Accounts do not have storage quota"), Shared Drives et delegation
 * de domaine sont tous les deux reserves a Google Workspace, indisponibles sur un Gmail
 * grand public. Voir drive-oauth-setup.js pour regenerer le refresh_token si un jour il
 * est revoque. */
'use strict';

const CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
const REFRESH_TOKEN = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
const FOLDER_ID = process.env.GOOGLE_DRIVE_FOLDER_ID;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

function configure() { return !!(CLIENT_ID && CLIENT_SECRET && REFRESH_TOKEN && FOLDER_ID); }

let jetonCache = null; // { valeur, expire } — le refresh_token est permanent, l'access_token non
async function jeton() {
  if (!configure()) { const e = new Error('Google Drive non configuré (variables GOOGLE_OAUTH_*/GOOGLE_DRIVE_FOLDER_ID).'); e.status = 503; throw e; }
  if (jetonCache && jetonCache.expire > Date.now() / 1000 + 30) return jetonCache.valeur;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID, client_secret: CLIENT_SECRET,
      refresh_token: REFRESH_TOKEN, grant_type: 'refresh_token',
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(body.error_description || body.error
      || "Authentification Google refusée — le refresh_token a peut-être été révoqué, relancer drive-oauth-setup.js.");
    e.status = 502;
    throw e;
  }
  jetonCache = { valeur: body.access_token, expire: Date.now() / 1000 + body.expires_in };
  return body.access_token;
}

/* Upload multipart RFC 2387 minimal : Drive v3 accepte une partie « metadata » (JSON) et
 * une partie « media » (les octets), separees par une frontiere. Pas besoin d'une lib de
 * multipart pour ECRIRE cette forme, seulement pour la LIRE (ce que fait Express plus loin
 * cote reception, en raw plutot qu'en multipart, voir server.js). */
async function upload(buffer, nomFichier, typeMime) {
  const token = await jeton();
  const frontiere = `exoboost-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const metadata = JSON.stringify({ name: nomFichier, parents: [FOLDER_ID] });
  const corps = Buffer.concat([
    Buffer.from(`--${frontiere}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${frontiere}\r\nContent-Type: ${typeMime}\r\n\r\n`),
    buffer,
    Buffer.from(`\r\n--${frontiere}--`),
  ]);
  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${frontiere}` },
    body: corps,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(body.error?.message || `Échec de l'envoi vers Drive (${res.status}).`);
    e.status = res.status === 403 || res.status === 404 ? 502 : res.status; // notre config, pas la faute du client
    throw e;
  }

  // Lisible par quiconque a le lien : c'est ce que Gauthier a demande, le fichier doit
  // pouvoir se coller dans un mail ou une fiche sans que le destinataire ait un compte.
  const permRes = await fetch(`https://www.googleapis.com/drive/v3/files/${body.id}/permissions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'reader', type: 'anyone' }),
  });
  if (!permRes.ok) {
    const err = await permRes.json().catch(() => ({}));
    const e = new Error(err.error?.message || "Fichier envoyé mais son partage n'a pas pu être ouvert.");
    e.status = 502;
    throw e;
  }

  return { id: body.id, url: body.webViewLink };
}

async function supprimer(id) {
  const token = await jeton();
  await fetch(`https://www.googleapis.com/drive/v3/files/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
}

module.exports = { configure, upload, supprimer };
