/* Cache memoire des tables Airtable.
 *
 * Pourquoi : le plan gratuit d'Airtable donne 1 000 appels par mois et par espace de
 * travail. Le CRM en consommait environ 8 100, dont l'essentiel en relectures qui ne
 * rapportaient rien : /api/bootstrap relit les 6 tables a chaque ouverture de page.
 *
 * Pourquoi c'est sur ICI et pas en general. Verifie le 25/08 sur les 6 tables :
 *   - le schema ne contient AUCUN champ calcule, ni formule, ni rollup, ni lookup,
 *     ni count. Airtable ne recalcule donc jamais rien tout seul.
 *   - le front ne lit AUCUN lien inverse. Il refait chaque relation en filtrant la
 *     table enfant sur son propre lien (machineLocs filtre LOCATIONS sur
 *     « Machine envoyee », il ne lit pas FLOTTE.LOCATIONS).
 * Une ecriture ne peut donc pas modifier un enregistrement autre que celui qu'elle
 * vise, et reinjecter la reponse d'ecriture suffit a garder le cache exact, sans
 * une seule requete de plus.
 *
 * SI CES DEUX FAITS CHANGENT, cette hypothese tombe : ajouter une formule, un rollup,
 * ou lire un lien inverse cote front oblige a vider la table entiere a chaque ecriture
 * au lieu de remplacer une ligne.
 *
 * Le TTL ne nous sert pas a nous : il rattrape une saisie faite directement dans
 * l'interface Airtable, que le serveur ne voit pas passer. Le bouton Actualiser
 * force une relecture complete sans attendre.
 */
'use strict';

function creerCache({ ttlMs = 10 * 60 * 1000, now = Date.now } = {}) {
  const entrees = new Map();

  return {
    /* Les lignes en cache, ou null s'il faut aller les chercher. */
    lire(cle) {
      const e = entrees.get(cle);
      if (!e) return null;
      if (now() - e.pose >= ttlMs) { entrees.delete(cle); return null; }
      return e.lignes;
    },

    poser(cle, lignes) { entrees.set(cle, { pose: now(), lignes }); },

    /* Une ecriture passee par le serveur. La reponse Airtable porte l'enregistrement
       complet : on remplace la ligne sur place, zero appel supplementaire.
       Ne fait rien si la table n'est pas en cache : le prochain bootstrap la lira. */
    majLigne(cle, ligne) {
      const e = entrees.get(cle);
      if (!e || !ligne || !ligne.id) return;
      const i = e.lignes.findIndex(l => l.id === ligne.id);
      if (i >= 0) e.lignes[i] = ligne; else e.lignes.push(ligne);
    },

    /* Pour une ecriture en masse dont on n'a pas la reponse ligne par ligne. */
    vider(...cles) {
      if (!cles.length) entrees.clear();
      else for (const c of cles) entrees.delete(c);
    },

    etat() {
      return [...entrees].map(([cle, e]) => ({ cle, lignes: e.lignes.length, ageMs: now() - e.pose }));
    },
  };
}

module.exports = { creerCache };
