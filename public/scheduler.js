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
 * Escalade de retard : supprimee le 02/09 par le document V15 de Gauthier. Les paliers
 * J+1 a J+4 et la mise en demeure J+5 ont disparu, remplaces par un unique message le
 * soir de la fin de location. Le decompte de la retenue, lui, continue de courir : il
 * s'affiche sur la carte, il n'est simplement plus rappele au client chaque matin.
 * Branche toujours absente : cloture mauvais etat, elle attend l'ecran de validation
 * de retenue (v15 etape 12, rien ne part sans le clic de Lukasz).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(
    typeof require === 'function' ? require('./rental.js') : root.Rental);
  else root.Scheduler = factory(root.Rental);
}(typeof self !== 'undefined' ? self : this, function (Rental) {
  'use strict';

  const { finEffective, encoreDehors, TARIFS, VALEURS_REMPLACEMENT, shiftYmd, shiftOuvres,
    signatureEtat, versV15 } = Rental;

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
      modeles: ['Email 4 - Rappel', 'SMS 3 - Rappel', 'WhatsApp 5 - Rappel fin de location'],
      // La location court de 18h a 18h. Le rappel part 24h avant la fin, donc a 18h la veille.
      quand: (fin) => at(shiftYmd(fin, -1), 18),
      libelle: 'Rappel 24h avant la fin',
    },
    {
      /* Retard, version du document V15 du 02/09 (Gauthier) : « on supprime l'escalade
       * mail automatique ». Un seul declencheur remplace toute l'ancienne sequence :
       * cron 18h le jour de fin, si aucun scan de depot n'est arrive, SMS 4 + MAIL 5.
       * Puis plus rien. La retenue par jour continue de courir sur la fiche, c'est la
       * carte qui l'affiche en rouge, mais le client n'est plus relance chaque matin.
       *
       * Ont disparu avec l'ancienne escalade : les paliers J+1 a J+4 (Email 6bis,
       * WhatsApp 6ter), la mise en demeure J+5 (Email 4ter), et le message de 20h
       * « points relais fermes ». Ce dernier tombait deux heures apres le nouveau
       * declencheur : deux messages le meme soir pour le meme retard. */
      code: 'retard',
      modeles: ['SMS 4 - Retard', 'Email 5 - Retard'],
      quand: (fin) => at(fin, 18),
      libelle: 'Retour non constaté le soir de la fin',
    },
  ];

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

      /* Demande d'avis, J+10 JOURS OUVRES apres le remboursement de la caution
       * (Gauthier, 04/09 : « MAIL 10 doit être prévu J+10 jours ouvrés »). Elle est
       * placee AVANT le garde `encoreDehors` : par construction ce message ne concerne
       * que des locations rendues et cloturees, que ce garde ecarte toutes. C'est aussi
       * la seule regle qui part apres la fin du dossier.
       * Le point de depart est la date de remboursement et non la cloture d'etape : c'est
       * le dernier evenement que le client a reellement vu passer sur son compte. */
      const rembYmd = String(loc['Date remboursement'] || '').slice(0, 10);
      if (rembYmd && at(shiftOuvres(rembYmd, 10), 10) <= now) {
        pousser(dus, deja, loc, 'avis', ['Email 10 - Avis, prévu'],
          at(shiftOuvres(rembYmd, 10), 10), 'Demande d\'avis J+10 ouvrés', {});
      }

      if (!encoreDehors(loc)) continue;

      /* Arrivee au point relais. Gauthier, 04/09 : « dès que livré, à partir de J-1 avant
       * la livraison ». Aucun webhook Chronopost n'existe encore : le signal de livraison
       * est le passage de la location a l'etape v15 « 6. En location ». La fenetre ne
       * s'ouvre que la veille du debut, sinon une etape avancee trop tot ferait partir le
       * message des la commande : le client recevrait « votre exo est arrivé » avant que
       * le carton ne soit fait.
       * SMS 2 si le contrat est signe, SMS 2 bis sinon : le bis rappelle la signature, et
       * envoyer les deux serait deux SMS pour la meme arrivee. */
      if (String(loc['Date début'] || '') && ymd(now) >= shiftYmd(String(loc['Date début']).slice(0, 10), -1)
          && versV15(loc, locs, ymd(now)) === '6. En location') {
        pousser(dus, deja, loc, 'arrivee',
          ['Email 3 - Exo arrivé + guides',
            signatureEtat(loc) === 'Signé' ? 'SMS 2 - Arrivée' : 'SMS 2bis - Arrivée sans signature'],
          now, 'Arrivée au point relais', {});
      }

      /* Messages de creation (etape 1 du V11) : bienvenue + confirmation. Le contrat a
       * sa propre regle juste apres, ses conditions ne sont pas les memes. Regle d'ETAT,
       * pas de date : ils sont dus des qu'on voit la location, la deduplication fait le
       * reste.
       * Garde anti-retroactif : uniquement les locations qui n'ont pas commence,
       * souhaiter la bienvenue sur une location deja partie serait du bruit. Les lignes
       * saisies a la main (sans N° commande) ne sont pas des commandes : rien a confirmer. */
      if (loc['N° commande'] && String(loc['Date début'] || '') >= ymd(now)) {
        pousser(dus, deja, loc, 'crea',
          ['SMS 1 - Confirmation', 'Email 1 - Confirmation'],
          now, 'Bienvenue commande', {});
      }

      /* Envoi du contrat, etape 2 du document V15 : « Envoi contrat (CRM) · Signature
       * sans OTP (Client) · Relances J+1 / J+3 (CRM) » (rental.js, ETAPES_V15).
       *
       * Cette regle a longtemps manque, au motif que le modele portait {{lien_yousign}}
       * et qu'aucune signature electronique n'existait. Les deux ont cesse d'etre vrais
       * le 04/09 : la signature est interne (public/signature.js, POST /api/signature),
       * et les trois modeles en base (Email 2, 2bis, 2ter) portent {{lien_signature}},
       * que le moteur de relances construit deja (server.js, variables()). Le commentaire
       * qui disait le contraire a survecu six semaines a ce qu'il decrivait, et c'est lui,
       * pas un choix, qui tenait l'etape 2 du pipeline eteinte.
       *
       * Trois gardes, chacune pour une raison differente : sans N° commande il n'y a pas
       * de commande a contractualiser ; « Signature envoyée le » deja pose veut dire que
       * les relances J+1/J+3 tiennent le dossier a partir d'ici, pas cette regle ; un
       * contrat signe n'a plus rien a demander. */
      if (loc['N° commande'] && !loc['Signature envoyée le'] && signatureEtat(loc) !== 'Signé'
          && String(loc['Date début'] || '') >= ymd(now)) {
        pousser(dus, deja, loc, 'contrat', ['Email 2 - Contrat à signer'],
          now, 'Envoi du contrat à signer', {});
      }

      /* Relances signature J+1 puis J+3 (V11 : « si toujours pas signe »). La condition
       * se reverifie a chaque passage : signee entre-temps -> silence sur les deux.
       * Les deux modeles existent en base (Email 2bis, Email 2ter) et portent tous deux
       * {{lien_signature}} ; le commentaire qui disait que Lukas ne les avait pas ecrits
       * datait d'avant leur creation. */
      const envoiSign = loc['Signature envoyée le'];
      if (envoiSign && !loc['Signature signée le']) {
        const e1 = at(shiftYmd(String(envoiSign).slice(0, 10), 1), 10);
        if (e1 <= now) {
          pousser(dus, deja, loc, 'sign J+1', ['Email 2bis - Relance J+1'], e1, 'Contrat non signé J+1', {});
        }
        const e3 = at(shiftYmd(String(envoiSign).slice(0, 10), 3), 10);
        if (e3 <= now) {
          /* La relance J+3 devient un mail dans le document V15 : « SMS 2bis » y designe
           * desormais l'arrivee sans signature, a l'etape 6. Garder l'ancien nom aurait
           * envoye le mauvais message. */
          pousser(dus, deja, loc, 'sign J+3', ['Email 2ter - Relance J+3'], e3, 'Contrat non signé J+3', {});
        }
      }

      const fin = finEffective(loc, locs);
      if (!fin) continue;

      const tarif = TARIFS[loc['Modèle commandé']] || null;
      const retard = joursEntre(fin, ymd(now));

      /* Chaque regle a sa propre fenetre. Le rappel J-24h n'a plus de sens une fois le
       * retard entame ; la regle « retard » n'a de sens qu'a partir du soir de la fin.
       * Sans ces gardes, une location en retard de 4 jours ressortait tous les messages
       * d'un coup et le relecteur devait en jeter la moitie a la main. Constate le
       * 25/08 sur la vraie base : 41 messages proposes, 11 pour la seule #1013.
       *
       * La deduplication par titre fait le reste : la regle « retard » reste vraie tous
       * les jours suivants, mais elle ne sort qu'une fois. C'est exactement ce que
       * demande le document V15, un seul message et pas une escalade quotidienne. */
      for (const r of REGLES) {
        if (r.code === 'J-24h' && retard >= 1) continue;
        const echeance = r.quand(fin);
        if (echeance > now) continue;
        pousser(dus, deja, loc, r.code, r.modeles, echeance, r.libelle,
          r.code === 'retard'
            ? { jours_retard: retard, montant_jour: tarif ? tarif.jour : null,
              valeur_remplacement: VALEURS_REMPLACEMENT[loc['Modèle commandé']] || null }
            : {});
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

  /* L'objet d'un mail au moment de l'envoi. Le Titre d'une ligne mise en file ici est sa
   * cle de deduplication (« [auto contrat] Email 2 - Contrat à signer - 1023 », voir
   * pousser()), pas un objet : /api/envoi l'envoyait tel quel et le client le recevait en
   * objet (vu en envoi test le 15/09). Les autres chemins (composeur, cloture) ecrivent
   * deja l'objet rempli dans le Titre, on le leur rend intact. Sans modele ni Objet :
   * chaine vide, sender.js met alors un objet generique plutot que la cle interne. */
  const estTitreAuto = (titre) => /^\[auto /.test(titre || '');
  function objetEmail(titre, modele, vars) {
    if (!estTitreAuto(titre)) return titre || '';
    return modele && modele['Objet'] ? Rental.remplir(modele['Objet'], vars || {}) : '';
  }

  return { messagesDus, REGLES, PAIEMENTS_VALIDES, estTitreAuto, objetEmail };
}));
