/* Regles metier partagees entre le navigateur et le serveur.
 *
 * Pourquoi ce fichier existe : le moteur d'envoi tourne cote serveur et doit savoir
 * quand une location se termine vraiment. Ce calcul vivait uniquement dans app.js,
 * donc invisible du serveur. En recopier une version serveur aurait cree deux sources
 * de verite pour la meme regle, exactement ce que le projet evite partout ailleurs
 * (voir Type caution, et le statut parc).
 *
 * Contrainte : pas d'etape de build. Le navigateur le charge par <script>, le serveur
 * par require(). D'ou l'enveloppe ci-dessous.
 *
 * Regle du fichier : AUCUNE fonction ici ne lit un global. Les locations se passent en
 * argument. C'est ce qui rend le tout testable sans base et sans DOM.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rental = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STEPS = [
    '1. Commande', '2. Contrat', '3. Préparation', '4. Expédié', '5. En location',
    '6. Rappel J-24h envoyé', '7. Retour déposé', '8. Retour reçu / contrôle', '9. Clôturée',
    'Anomalie réception (5.1)', 'Retard retour (7.1)', 'Litige état (9.1)', 'Annulée',
  ];
  const CLOSED = ['9. Clôturée', 'Annulée'];
  const ALERT_STEPS = ['Anomalie réception (5.1)', 'Retard retour (7.1)', 'Litige état (9.1)'];

  /* L'appareil est physiquement revenu. Ce n'est pas la meme question que « la location
   * est close » : entre le depot et le controle, l'appareil est rentre mais le dossier
   * est ouvert. Les relances de retard doivent s'arreter au depot, pas a la cloture. */
  const RENDUES = ['7. Retour déposé', '8. Retour reçu / contrôle', '9. Clôturée', 'Annulée'];

  /* Grille validee par Lukas et Gauthier le 22/08/2026 (doc Pricing_Scenarios_V1). */
  const TARIFS = {
    'Hypershell X Go':     { jour: 80,    rallonge: 20, ext: { 1: 50,  2: 100, 3: 130, 7: 170 } },
    'Hypershell X Pro':    { jour: 100,   rallonge: 25, ext: { 1: 70,  2: 140, 3: 180, 7: 210 } },
    'Hypershell X Carbon': { jour: 140,   rallonge: 35, ext: { 1: 95,  2: 190, 3: 220, 7: 280 } },
    'Hypershell X Ultra':  { jour: 182.5, rallonge: 45, ext: { 1: 135, 2: 270, 3: 310, 7: 370 } },
  };

  // Decalage d'une date YYYY-MM-DD de n jours. Midi local pour eviter qu'un changement
  // d'heure ne fasse basculer la date d'un jour.
  function shiftYmd(iso, n) {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* Une rallonge est une location a part entiere qui pointe sur celle d'origine. */
  function rallonges(loc, locs) {
    return (locs || []).filter(l => (l['Prolongation de'] || []).includes(loc.id));
  }

  /* L'echeance REELLE : la fin de la derniere rallonge, jamais « Date fin prévue ».
   * Cas reel #1005, due le 10/08 et rendue le 18/08, soit 8 jours de retard en
   * apparence. Elle etait prolongee jusqu'au 21/08 : zero jour de retard, rendue
   * 3 jours en avance. Facturer sur la date d'origine aurait facture 8 jours a tort. */
  function finEffective(loc, locs) {
    const fins = [loc['Date fin prévue'], ...rallonges(loc, locs).map(r => r['Date fin prévue'])]
      .filter(Boolean).sort();
    return fins.length ? fins[fins.length - 1] : null;
  }

  function joursRetard(loc, locs) {
    const fin = finEffective(loc, locs);
    const retour = loc['Date retour effective'];
    if (!fin || !retour) return null;
    const j = Math.round((new Date(retour + 'T12:00:00') - new Date(fin + 'T12:00:00')) / 86400000);
    return j > 0 ? j : 0;
  }

  function loyerFinal(loc, locs) {
    const t = TARIFS[loc['Modèle commandé']] || null;
    const base = Number(loc['Prix location']) || 0;
    const ext = rallonges(loc, locs).reduce((s, r) => s + (Number(r['Prix location']) || 0), 0);
    const jr = joursRetard(loc, locs) || 0;
    const retard = t ? jr * t.jour : 0;
    return { base, ext, jr, retard, total: base + ext + retard, tarifConnu: !!t };
  }

  /* L'appareil est-il encore chez le client ? Le depot suffit a repondre non, meme si
   * le dossier reste ouvert : c'est ce qui doit faire taire les relances de retard. */
  function encoreDehors(loc) {
    if (loc['Date retour effective']) return false;
    return !RENDUES.includes(loc['Étape'] || '');
  }

  /* Substitution de variables, volontairement betes : on lui donne le dictionnaire deja
   * construit. La version du navigateur (fillTemplate dans app.js) sait resoudre bien
   * plus de choses parce qu'elle a toute la base sous la main ; le serveur n'a besoin
   * que des variables des rappels et des paliers de retard.
   * Une variable inconnue reste visible telle quelle : un trou dans un message doit se
   * voir a la relecture, pas se remplacer silencieusement par du vide. */
  function remplir(texte, vars) {
    return String(texte || '').replace(/\{\{(\w+)\}\}/g, (brut, cle) => {
      const v = vars[cle];
      return v === undefined || v === null || v === '' ? brut : String(v);
    });
  }

  const dateFr = (iso) => {
    if (!iso) return '';
    const [a, m, j] = String(iso).slice(0, 10).split('-');
    return `${j}/${m}/${a}`;
  };

  return {
    STEPS, CLOSED, ALERT_STEPS, RENDUES, TARIFS,
    shiftYmd, rallonges, finEffective, joursRetard, loyerFinal, encoreDehors,
    remplir, dateFr,
  };
}));
