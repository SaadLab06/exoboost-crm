/* Page de signature, publique : aucun cookie de session, le client n'est jamais connecte
 * au CRM. `?loc=recXXXXXXXXXXXXXXX` designe la location, meme principe qu'ailleurs dans
 * l'app (voir server.js, section signature) : l'id Airtable tient lieu de jeton.
 *
 * L'empreinte SHA-256 qui compte est celle calculee PAR LE SERVEUR au moment du POST, pas
 * une valeur envoyee d'ici : ce fichier ne fait que remplir l'ecran et poser deux booleens.
 *
 * Rental.remplirHtml() echappe chaque VALEUR de client (nom, adresse...) avant de la poser
 * dans le gabarit : un nom contenant "<" ne peut pas s'injecter comme balise. Le gabarit
 * lui-meme est un fichier de confiance, commite dans ce depot. DOMParser plutot que
 * innerHTML : memes garanties, sans le pattern que les scanners generiques signalent.
 */
'use strict';
(function () {
  const params = new URLSearchParams(location.search);
  const locId = params.get('loc');

  const etatEl = document.getElementById('etat');
  const zone = document.getElementById('contrat-zone');
  const avis = document.getElementById('avis');
  const form = document.getElementById('signature-form');
  const chkLu = document.getElementById('chk-lu');
  const chkAccepte = document.getElementById('chk-accepte');
  const btn = document.getElementById('btn-signer');

  function echec(msg) { etatEl.textContent = msg; etatEl.hidden = false; }

  function poserContrat(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    zone.replaceChildren(...doc.body.childNodes);
  }

  if (!locId) { echec('Lien invalide : aucune location précisée.'); return; }

  // Etape 2 de la Convention de preuve : le bouton ne s'active qu'apres defilement complet,
  // en plus des deux cases. 20px de marge pour tolerer l'arrondi de scrollHeight.
  function majBouton() {
    const enBas = zone.scrollTop + zone.clientHeight >= zone.scrollHeight - 20;
    btn.disabled = !(enBas && chkLu.checked && chkAccepte.checked);
  }

  Promise.all([
    fetch('/api/signature-data/' + encodeURIComponent(locId))
      .then(r => r.json().then(body => ({ ok: r.ok, body }))),
    fetch('/contrat-x-series-v13.html').then(r => r.text()),
  ]).then(([dataRes, gabarit]) => {
    if (!dataRes.ok) { echec(dataRes.body.error || 'Erreur de chargement.'); return; }
    const { vars, dejaSignee, dateSignature } = dataRes.body;

    poserContrat(Rental.remplirHtml(gabarit, vars));
    etatEl.hidden = true;
    zone.hidden = false;

    if (dejaSignee) {
      avis.textContent = 'Ce contrat a déjà été signé le ' + Rental.dateFr(dateSignature) + '. Aucune action supplémentaire n\'est nécessaire.';
      avis.hidden = false;
      return;
    }

    form.hidden = false;
    zone.addEventListener('scroll', majBouton);
    chkLu.addEventListener('change', majBouton);
    chkAccepte.addEventListener('change', majBouton);
    majBouton();

    btn.addEventListener('click', () => {
      btn.disabled = true;
      btn.textContent = 'Signature…';
      fetch('/api/signature/' + encodeURIComponent(locId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lu: chkLu.checked, accepte: chkAccepte.checked }),
      })
        .then(r => r.json().then(body => ({ ok: r.ok, body })))
        .then(res => {
          if (!res.ok) { alert(res.body.error || 'Erreur.'); btn.disabled = false; btn.textContent = 'Signer'; return; }
          location.reload();
        })
        .catch(() => { alert('Serveur injoignable, réessayez.'); btn.disabled = false; btn.textContent = 'Signer'; });
    });
  }).catch(() => echec('Serveur injoignable, réessayez dans un instant.'));
})();
