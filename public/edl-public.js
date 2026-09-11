/* Page publique du questionnaire état des lieux, pour Lumecav (Gauthier, 11/09 : « ils
 * ont besoin du QR code d'appel des questionnaires pour les envois et les retours »).
 *
 * Aucun cookie de session : `?loc=recXXXXXXXXXXXXXXX&sens=aller|retour` designe le
 * dossier et le sens, meme principe que signature.js. L'id Airtable tient lieu de
 * jeton, personne ne le devine.
 *
 * Rejoue EdlForm.ouvrir() telle quelle (public/edl-form.js, partagee avec le CRM
 * authentifie) : le questionnaire et sa logique de saisie restent un seul endroit.
 * Seul `api()` change, il pointe vers /api/edl-public/... (public, borne a :loc) plutot
 * que /api/records/EDL (generique, sous garde de session).
 */
'use strict';
(function () {
  const params = new URLSearchParams(location.search);
  const locId = params.get('loc');
  const sens = params.get('sens') === 'aller' ? 'aller' : 'retour';

  const etatEl = document.getElementById('etat');
  function echec(msg) { etatEl.textContent = msg; etatEl.hidden = false; }

  if (!locId) { echec('Lien invalide : aucune location précisée.'); return; }

  /* Reecrit les deux seuls chemins qu'appelle EdlForm.sauver() vers leur equivalent
   * public. Meme contrat que api() dans app.js : leve une Error avec .message sur
   * echec, rend le JSON sinon — c'est ce contrat que edl-form.js attend. */
  async function api(path, options) {
    let url = path;
    if (path === '/api/records/EDL') url = `/api/edl-public/${encodeURIComponent(locId)}`;
    else if (path.startsWith('/api/records/EDL/')) {
      const recordId = path.slice('/api/records/EDL/'.length);
      url = `/api/edl-public/${encodeURIComponent(locId)}/${encodeURIComponent(recordId)}`;
    }
    const res = await fetch(url, options);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Erreur ${res.status}`);
    return body;
  }

  /* Photo vers Drive (Gauthier, 11/09) : meme route publique que l'ecriture EDL, bornee a
   * :locId. Corps brut, pas JSON, donc pas via api() ci-dessus. */
  async function upload(file) {
    const res = await fetch(`/api/edl-public/${encodeURIComponent(locId)}/photo`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name || 'photo.jpg') },
      body: file,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Erreur ${res.status}`);
    return body.url;
  }

  fetch(`/api/edl-public/${encodeURIComponent(locId)}/${sens}`)
    .then(r => r.json().then(body => ({ ok: r.ok, body })))
    .then(({ ok, body }) => {
      if (!ok) { echec(body.error || 'Erreur de chargement.'); return; }
      etatEl.hidden = true;
      EdlForm.ouvrir({
        loc: body.loc, machine: body.machine, sens, api, upload,
        dejaEnCours: body.dejaEnCours,
        onFini: () => { etatEl.hidden = false; etatEl.textContent = 'Merci, vous pouvez fermer cette page.'; },
      });
    })
    .catch(() => echec('Serveur injoignable, réessayez dans un instant.'));
})();
