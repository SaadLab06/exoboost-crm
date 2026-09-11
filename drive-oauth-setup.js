/* A LANCER UNE SEULE FOIS, a la main : node drive-oauth-setup.js
 *
 * Obtient un refresh_token OAuth pour contactexoboost@gmail.com. Necessaire parce qu'un
 * compte de service Google n'a AUCUN quota de stockage sur un Drive personnel (verifie le
 * 11/09 en testant contre le vrai dossier : Google refuse la creation du fichier, "Service
 * Accounts do not have storage quota"). Les photos doivent donc etre uploadees en tant que
 * contactexoboost@gmail.com elle-meme, une bonne fois pour toutes via ce script.
 *
 * Demarre un serveur local ephemere pour recevoir la redirection OAuth automatiquement :
 * pas de code a copier-coller a la main.
 */
'use strict';
require('dotenv').config({ quiet: true });
const http = require('http');
const { URL } = require('url');

const CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error('GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET manquants dans .env.');
  process.exit(1);
}

const PORT = 53682;
const REDIRECT_URI = `http://127.0.0.1:${PORT}/oauth/callback`;

const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
authUrl.searchParams.set('client_id', CLIENT_ID);
authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/drive');
authUrl.searchParams.set('access_type', 'offline'); // seul moyen d'obtenir un refresh_token
authUrl.searchParams.set('prompt', 'consent'); // force le refresh_token meme si deja autorise avant
authUrl.searchParams.set('login_hint', 'contactexoboost@gmail.com');

console.log('\nOuvre ce lien, connecte-toi avec contactexoboost@gmail.com, puis Autoriser :\n');
console.log(authUrl.toString());
console.log('\nEn attente de la redirection sur ' + REDIRECT_URI + ' …\n');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT_URI);
  if (url.pathname !== '/oauth/callback') { res.writeHead(404); res.end(); return; }

  const code = url.searchParams.get('code');
  const erreur = url.searchParams.get('error');
  if (erreur) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<p>Autorisation refusée : ${erreur}. Tu peux fermer cet onglet.</p>`);
    console.error('Autorisation refusée :', erreur);
    server.close(); process.exitCode = 1; return;
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET,
        redirect_uri: REDIRECT_URI, grant_type: 'authorization_code',
      }),
    });
    const body = await tokenRes.json();
    if (!tokenRes.ok) throw new Error(body.error_description || body.error || 'Échange du code refusé.');
    if (!body.refresh_token) {
      throw new Error("Pas de refresh_token reçu — ce compte a peut-être déjà autorisé cette appli avant. "
        + 'Révoque l\'accès sur https://myaccount.google.com/permissions (compte contactexoboost@gmail.com) puis relance ce script.');
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<p>Autorisation reçue, tu peux fermer cet onglet et revenir au terminal.</p>');

    console.log('OK. Ajoute cette ligne à .env (et sur le VPS, jamais dans git) :\n');
    console.log(`GOOGLE_OAUTH_REFRESH_TOKEN=${body.refresh_token}\n`);
  } catch (e) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<p>Erreur : ${e.message}</p>`);
    console.error('Erreur :', e.message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

server.listen(PORT);
