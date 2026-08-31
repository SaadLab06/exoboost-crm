/* Quels messages sont dus, a un instant donne.
 *
 * Fonction PURE : on lui passe les locations, les communications deja enregistrees et
 * l'heure courante, elle rend la liste des messages a mettre en file. Elle n'ecrit
 * rien, ne lit aucune horloge et ne parle a aucune base. C'est ce qui permet de tester
 * « le 3e jour de retard a 10h05 » sans attendre trois jours.
 *
 * Elle ne fait PAS partir les messages. Chaque message est depose en « À envoyer » et
 * attend qu'un humain le libere : demande de Lukas, voir le bloc message du CRM. C'est
 * aussi ce qui protege des faux positifs tant que le suivi transporteur n'existe pas.
 *
 * Mise en demeure J+5 : coupee le 23/08 (valeur de remplacement inconnue), reactivee
 * le 30/08 par le pipeline v15 (etape 8, MAIL 4ter) avec la grille par modele.
 * Branche toujours absente : cloture mauvais etat, elle attend l'ecran de validation
 * de retenue (v15 etape 12, rien ne part sans le clic de Lukasz).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(
    typeof require === 'function' ? require('./rental.js') : root.Rental);
  else root.Scheduler = factory(root.Rental);
}(typeof self !== 'undefined' ? self : this, function (Rental) {
  'use strict';

  const { finEffective, encoreDehors, TARIFS, VALEURS_REMPLACEMENT, shiftYmd } = Rental;

  /* Une location n'est relancee que si elle a ete payee. Meme regle que le statut parc :
   * ce qui rend une location valide, c'est le paiement accepte sur Shopify.
   * La liste vit dans rental.js depuis le 24/08 : la regularisation en a besoin aussi, et
   * deux copies de « qu'est-ce qu'une location payee » finiraient par diverger. */
  const PAIEMENTS_VALIDES = Rental.PAIEMENTS_VALIDES;

  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    + '-' + String(d.getDate()).padStart(2, '0');

  // Une date YYYY-MM-DD + une heure locale, en objet Date.
  const at = (iso, h, m) => new Date(iso + 'T' + String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0') + ':00');

  const joursEntre = (aIso, bIso) =>
    Math.round((new Date(bIso + 'T12:00:00') - new Date(aIso + 'T12:00:00')) / 86400000);

  /* Les regles. Chacune repond a trois questions : quand se declenche-t-elle, quels
   * modeles envoie-t-elle, et quelle cle la rend unique pour ne pas doubler. */
  const REGLES = [
    {
      code: 'J-24h',
      modeles: ['Email 5 - Rappel fin de location', 'WhatsApp 5 - Rappel fin de location'],
      // La location court de 18h a 18h. Le rappel part 24h avant la fin, donc a 18h la veille.
      quand: (fin) => at(shiftYmd(fin, -1), 18),
      libelle: 'Rappel 24h avant la fin',
    },
    {
      code: '20h',
      modeles: ['WhatsApp 6bis - Points relais fermés'],
      // 20h le jour de fin : les points relais ont ferme, le client n'a plus pu deposer.
      // Message doux, avant toute penalite, pour rattraper le client honnete.
      quand: (fin) => at(fin, 20),
      libelle: 'Points relais fermés le soir de la fin',
    },
  ];

  /* Paliers de retard J+1 a J+4, tous les jours a 10h.
   * Regle du contrat (art. 2) : le message part AVANT le debit qu'il annonce, jamais
   * apres. Il annonce donc la journee en cours, pas celle d'hier. */
  const PALIERS = [1, 2, 3, 4];

  function messagesDus(locations, communications, maintenant) {
    const now = maintenant instanceof Date ? maintenant : new Date(maintenant);
    const locs = locations || [];
    const comms = communications || [];

    // Cle de deduplication : une regle donnee ne se declenche qu'une fois par location.
    // Elle est stockee dans le Titre car COMMUNICATIONS n'a pas de champ dedie.
    const deja = new Set(comms.map(c => c['Titre'] || ''));

    const dus = [];
    for (const loc of locs) {
      if (!PAIEMENTS_VALIDES.includes(loc['Statut paiement'])) continue;
      if (!encoreDehors(loc)) continue;

      /* Messages de creation (etape 1-2 du V11) : bienvenue + confirmation, et l'envoi
       * du contrat si aucune signature n'est deja en route. Regle d'ETAT, pas de date :
       * ils sont dus des qu'on voit la location, la deduplication fait le reste.
       * Garde anti-retroactif : uniquement les locations qui n'ont pas commence —
       * souhaiter la bienvenue sur une location deja partie serait du bruit. Les lignes
       * saisies a la main (sans N° commande) ne sont pas des commandes : rien a confirmer. */
      /* PAS le modele Envoi du contrat : son texte porte {{lien_yousign}} et aucune
       * signature electronique n'existe — la variable n'a pas de source, le message
       * partirait avec le trou visible. Il rejoindra la regle quand la question de la
       * e-signature sera tranchee (build plan, section 4, variables sans source). */
      if (loc['N° commande'] && String(loc['Date début'] || '') >= ymd(now)) {
        pousser(dus, deja, loc, 'crea',
          ['SMS 1 - Bienvenue commande', 'Email 1 - Confirmation de commande'],
          now, 'Bienvenue commande', {});
      }

      /* Relance signature J+3 (V11 : « si toujours pas signe »). La condition se
       * reverifie a chaque passage : signee entre-temps -> silence. Seul le SMS existe
       * en base ; la relance EMAIL J+1/J+3 attend son modele, que Lukas n'a pas ecrit
       * (absent aussi de ses documents). Ne pas inventer un texte client. */
      const envoiSign = loc['Signature envoyée le'];
      if (envoiSign && !loc['Signature signée le']) {
        const e3 = at(shiftYmd(String(envoiSign).slice(0, 10), 3), 10);
        if (e3 <= now) {
          pousser(dus, deja, loc, 'sign J+3', ['SMS 2bis - Contrat non signé J+3'], e3, 'Contrat non signé J+3', {});
        }
      }

      const fin = finEffective(loc, locs);
      if (!fin) continue;

      const tarif = TARIFS[loc['Modèle commandé']] || null;
      const retard = joursEntre(fin, ymd(now));

      /* Un rappel d'avant-retour n'a plus de sens une fois le retard entame : le palier
       * du jour porte l'information. Sans ce garde, une location en retard de 4 jours
       * sortait 11 messages d'un coup (2 rappels, points relais fermes, puis 8 paliers)
       * et le relecteur devait en jeter 9 a la main. Constate le 25/08 sur la vraie
       * base : 41 messages proposes, 11 pour la seule #1013. */
      if (retard < 1) {
        for (const r of REGLES) {
          const echeance = r.quand(fin);
          if (echeance > now) continue;
          pousser(dus, deja, loc, r.code, r.modeles, echeance, r.libelle, {});
        }
      }

      /* Paliers de retard : seul le plus recent echu sort. En marche normale (un passage
       * par jour) la sequence complete se construit quand meme, un palier par jour. C'est
       * uniquement le rattrapage apres un arret qui se replie sur le dernier palier :
       * envoyer « jour de retard n°1 » un jour 4 n'informe personne, il date. Le palier
       * garde sa date prevue, pas celle du rattrapage. */
      let palier = 0;
      for (const n of PALIERS) {
        if (retard >= n && at(shiftYmd(fin, n), 10) <= now) palier = n;
      }
      if (palier) {
        pousser(dus, deja, loc, 'J+' + palier,
          ['Email 6bis - Palier retard', 'WhatsApp 6ter - Palier retard'],
          at(shiftYmd(fin, palier), 10), `Jour de retard n°${palier}`,
          { numero_jour: palier, montant_jour: tarif ? tarif.jour : null, prix_rallonge: tarif ? tarif.rallonge : null });
      }

      /* Mise en demeure J+5 (v15 etape 8, MAIL 4ter). Reactivee le 30/08 : la valeur
       * de remplacement par modele existe desormais, le blocage du 23/08 est leve.
       * Le modele Email 4ter doit exister dans MODELES MESSAGES (seed-modeles.js). */
      if (retard >= 5 && at(shiftYmd(fin, 5), 10) <= now) {
        pousser(dus, deja, loc, 'demeure J+5', ['Email 4ter - Mise en demeure'],
          at(shiftYmd(fin, 5), 10), 'Mise en demeure J+5',
          { jours_retard: retard, valeur_remplacement: VALEURS_REMPLACEMENT[loc['Modèle commandé']] || null });
      }
    }
    return dus;
  }

  function pousser(dus, deja, loc, code, modeles, echeance, libelle, vars) {
    for (const modele of modeles) {
      const titre = `[auto ${code}] ${modele} - ${loc['Référence'] || loc.id}`;
      if (deja.has(titre)) continue;
      deja.add(titre);
      dus.push({
        locId: loc.id,
        reference: loc['Référence'] || '',
        code,
        modele,
        titre,
        date: echeance.toISOString(),
        libelle,
        variables: vars,
      });
    }
  }

  return { messagesDus, REGLES, PALIERS, PAIEMENTS_VALIDES };
}));
