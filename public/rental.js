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

  /* Les 10 etapes du Pipeline Global V11 de Lukas (feuille « Pipeline Global », ligne 3)
   * et leurs taches (ligne 4). Le champ Étape d'Airtable porte encore les ANCIENS noms :
   * VERS_V11 est la table de passage, purement affichage. STEPS reste la verite du champ
   * tant que la migration Airtable n'est pas deployee avec le code qui l'accompagne. */
  const ETAPES_V11 = [
    ['1. Commande', 'Création commande (CRM) · Confirmation client (CRM)'],
    ['2. Contrat', 'Signature contrat (CRM) · Relance signature mail J+1 / J+3 (CRM)'],
    ['3. Préparation', 'Étiquette (Jay) · Préparation du carton (Lumecav)'],
    ['4. Expédition', 'Confirmation expédition (Lumecav)'],
    ['5. Réception', 'Relance signature SMS à réception (CRM) · Confirmation réception (CRM)'],
    ['6. Pendant la location', 'Rappel J-24h (CRM) · Contact client (Jay) · Prolongation (Jay ?)'],
    ['7. Retour', 'Confirmation dépôt (CRM) · Escalade retard (CRM)'],
    ['8. Contrôle retour', 'Contrôle & Entretien (Lumecav)'],
    ['9. Clôture', 'Clôture bon état (CRM) · Calcul retenue proposé (CRM)'],
    ['10. Facturation finale (si retenue)', 'Validation retenue caution (Lukasz) · Envoi facture et clôture litige (CRM)'],
    ['Annulée', 'État de sortie (hors spec V11, écrit par la synchro Shopify)'],
  ];
  const VERS_V11 = {
    '1. Commande': '1. Commande', '2. Contrat': '2. Contrat', '3. Préparation': '3. Préparation',
    '4. Expédié': '4. Expédition',
    '5. En location': '6. Pendant la location', '6. Rappel J-24h envoyé': '6. Pendant la location',
    'Anomalie réception (5.1)': '6. Pendant la location',
    '7. Retour déposé': '7. Retour', 'Retard retour (7.1)': '7. Retour',
    '8. Retour reçu / contrôle': '8. Contrôle retour',
    '9. Clôturée': '9. Clôture', 'Litige état (9.1)': '10. Facturation finale (si retenue)',
    'Annulée': 'Annulée',
  };
  const CLOSED_V11 = ['9. Clôture', 'Annulée'];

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

  /* Deux champs de signature coexistent : « Signature statut » (l'axe cree le 22/08) et
   * « Contrat signé » (l'ancienne case). Le select fait autorite des qu'il est rempli, la
   * case ne sert que de repli, sinon une location signee a l'ancienne ressortirait comme
   * non signee. Regle montee ici le 24/08 parce que la chronologie en a besoin aussi. */
  function signatureEtat(loc) {
    const statut = loc['Signature statut'];
    if (statut) return statut;
    return loc['Contrat signé'] ? 'Signé' : 'Non envoyé';
  }

  /* Un champ date vaut « YYYY-MM-DD », un champ dateTime un ISO complet. Midi local pour
   * le premier, meme raison que shiftYmd : un changement d'heure ne doit pas decaler le jour. */
  const auMoment = (iso) => new Date(String(iso).length <= 10 ? String(iso) + 'T12:00:00' : String(iso));

  // Le jour local d'une horloge, en YYYY-MM-DD. Comparer deux de ces chaines repond a
  // « est-ce un jour plus tard ? » sans se soucier de l'heure ni du fuseau.
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  /* ---- Chronologie ----
   * Aucune table d'evenements. Tout se deduit des champs de date qui existent deja, ce qui
   * est exactement ce qui la fait marcher sur les onze locations historiques : une table
   * d'evenements serait vide pour elles, et le restera pour toute location anterieure a
   * sa creation. Le prix a payer est qu'un evenement sans champ de date est invisible.
   *
   * L'ordre du tableau ci-dessous ne sert qu'a departager deux evenements du meme jour. */
  const JALONS = [
    ['Signature envoyée le', 'Contrat envoyé à signer'],
    ['Date envoi colis', 'Colis expédié'],
    ['Signature signée le', 'Contrat signé'],
    ['Date début', 'Début de location'],
    ['Date fin prévue', 'Fin prévue'],
    ['Date dépôt retour', 'Retour déposé'],
    ['Date retour effective', 'Retour reçu'],
    ['Date remboursement', 'Caution remboursée'],
  ];

  function detailJalon(loc, champ) {
    if (champ === 'Date envoi colis') return loc['N° suivi aller'] ? 'suivi ' + loc['N° suivi aller'] : '';
    if (champ === 'Date dépôt retour') return loc['N° suivi retour'] ? 'suivi ' + loc['N° suivi retour'] : (loc['Point relais'] || '');
    if (champ === 'Date remboursement') {
      const m = loc['Montant remboursé'];
      return (m || m === 0) ? m + ' €' : (loc['Caution remboursée'] || '');
    }
    return '';
  }

  function chronologie(loc, db) {
    const locs = (db && db.locations) || [];
    const comms = (db && db.communications) || [];
    const ctrls = (db && db.controles) || [];
    const ev = [];
    const push = (iso, label, detail, type, rang, extra) => {
      if (iso) ev.push(Object.assign({ iso: String(iso), label, detail: detail || '', type, rang }, extra || {}));
    };

    JALONS.forEach(([champ, label], i) => push(loc[champ], label, detailJalon(loc, champ), 'jalon', i));

    for (const r of rallonges(loc, locs)) {
      push(r['Date début'] || r['Date fin prévue'], 'Rallonge ' + (r['Référence'] || ''),
        r['Date fin prévue'] ? "jusqu'au " + dateFr(r['Date fin prévue']) : '', 'rallonge', 20);
    }
    for (const m of comms) {
      if (!(m['Location'] || []).includes(loc.id)) continue;
      /* Une ligne Canal=Action est un geste d'operateur (etiquette creee, carton
       * prepare...), pas un message : type a part pour l'affichage, et « par qui »
       * en detail. C'est la regle 2 du pipeline V11 : template, canal, horodatage,
       * statut — et le contenu emporte pour le voir en un clic. */
      const action = m['Canal'] === 'Action';
      push(m['Date'], m['Titre'] || m['Canal'] || 'Message',
        action ? [m['Statut'], m['Par'] ? 'par ' + m['Par'] : ''].filter(Boolean).join(' · ')
               : [m['Canal'], m['Statut']].filter(Boolean).join(' · '),
        action ? 'action' : 'message', 30,
        { contenu: m['Contenu'] || '', canal: m['Canal'] || '', statut: m['Statut'] || '', par: m['Par'] || '' });
    }
    for (const k of ctrls) {
      if (!(k['Location'] || []).includes(loc.id)) continue;
      const incident = k['Type'] === 'Incident';
      push(k['Date'], incident ? 'Incident' : (k['Type'] || 'Contrôle'),
        k['Statut global'] || k['Statut'] || '', incident ? 'incident' : 'controle', 40);
    }

    return ev.sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : a.rang - b.rang));
  }

  /* La derniere chose qui s'est REELLEMENT passee. Un jalon date dans le futur, comme
   * « Fin prévue », n'est pas une action : c'est une prevision, et l'afficher comme
   * derniere action ferait croire que la location est finie alors qu'elle court. */
  function derniereAction(loc, db, maintenant) {
    const now = maintenant || new Date();
    const passes = chronologie(loc, db).filter(e => auMoment(e.iso) <= now);
    return passes.length ? passes[passes.length - 1] : null;
  }

  /* Ce qui attend quelqu'un. C'est cette liste qui colore une carte du pipeline en alerte.
   * Volontairement muette sur une location close : relancer sur un dossier termine est le
   * meilleur moyen de faire ignorer les alertes qui comptent. */
  function enAttente(loc, db, maintenant) {
    const now = maintenant || new Date();
    const out = [];
    const clos = CLOSED.includes(loc['Étape'] || '');

    const files = ((db && db.communications) || [])
      .filter(m => (m['Location'] || []).includes(loc.id) && m['Statut'] === 'À envoyer');
    if (files.length) out.push(files.length + (files.length > 1 ? ' messages en attente' : ' message en attente'));

    if (!clos) {
      const fin = finEffective(loc, (db && db.locations) || []);
      // En retard seulement a partir du LENDEMAIN, comme les paliers du planificateur qui
      // partent a J+1. Une location qui finit aujourd'hui n'est pas en retard : le client a
      // sa journee pour deposer, et l'afficher en alerte des le matin ferait crier au loup
      // sur toutes les locations qui se terminent normalement.
      if (fin && encoreDehors(loc) && ymd(now) > String(fin).slice(0, 10)) {
        out.push('Échéance dépassée le ' + dateFr(fin));
      }
      // La signature ne se reclame que tant que l'appareil est dehors. Une fois rendu,
      // personne ne fera signer le contrat retroactivement : ce serait du bruit permanent
      // sur des dossiers que rien ne peut plus faire avancer.
      if (encoreDehors(loc) && signatureEtat(loc) !== 'Signé') out.push('Contrat non signé');
      if (!(loc['Machine envoyée'] || []).length) out.push('Machine non attribuée');
    }
    if (loc['Étape'] === '9. Clôturée' && !loc['Caution remboursée']) out.push('Caution non remboursée');
    return out;
  }

  /* ---- Regularisation : ce qui est du, et par quel chemin le recuperer ----
   *
   * Regles posees par Lukas le 23/08, dans cet ordre precis :
   *   1. envoyer un LIEN DE PAIEMENT pour ce qui est du
   *   2. si le client ne le paie pas, prelever sur la CAUTION
   *
   * L ordre inverse etait ma suggestion, la sienne est meilleure : elle laisse la caution
   * intacte pour les gens qui paient simplement. Ne pas l inverser.
   *
   * Fait admis et non contournable : Shopify ne conserve pas la carte, donc debiter un
   * jour supplementaire est impossible tel que le contrat le decrit. D ou le plafond,
   * qui est la vraie limite du montage et pas un detail.
   */
  /* Un paiement Shopify accepte. Meme liste que le planificateur, qui ne relance que des
   * locations payees : la definition de « payee » ne doit exister qu'a un seul endroit. */
  const PAIEMENTS_VALIDES = ['PAID', 'PARTIALLY_PAID', 'PARTIALLY_REFUNDED'];
  const estPaye = (l) => PAIEMENTS_VALIDES.includes(l['Statut paiement'] || '');

  /* Ce que le client doit ENCORE.
   *
   * NE PAS comparer a « Prix total ». Verifie sur les onze locations le 24/08 :
   * Prix total = Prix location + Caution, sur les onze sans exception. Il contient donc la
   * caution, qui n'est pas un loyer. Comparer le loyer a ce champ faisait apparaitre un
   * trop-percu sur CHAQUE location, jusqu'a 600 euros, et une premiere version de ce
   * calcul le faisait. Le test ne l'avait pas vu parce que sa location fictive portait
   * Prix total = Prix location, ce qui n'arrive jamais en vrai.
   *
   * Le vrai modele : chaque ligne, la location d'origine comme chacune de ses rallonges,
   * est une commande Shopify payee d'avance. Ce qui reste du est donc la somme des lignes
   * NON payees, plus la penalite de retard, qui n'est facturee nulle part. */
  function montantDu(loc, locations) {
    const f = loyerFinal(loc, locations);
    const impaye = (l) => (estPaye(l) ? 0 : (Number(l['Prix location']) || 0));
    const lignes = impaye(loc) + rallonges(loc, locations).reduce((s, r) => s + impaye(r), 0);
    const brut = lignes + f.retard;
    return {
      du: Math.round(Math.max(0, brut) * 100) / 100,
      lignesImpayees: Math.round(lignes * 100) / 100,
      retard: Math.round(f.retard * 100) / 100,
      detail: f,
      // Sans tarif connu pour le modele, la part « retard » vaut zero et le total est
      // sous-evalue. Le dire, plutot que de reclamer un montant faux en silence.
      fiable: f.tarifConnu,
    };
  }

  /* Le plafond. La caution borne ce qui peut etre recupere SANS action du client.
   * Au-dela, le lien de paiement est la seule route, et si le client ne clique pas, il n'y
   * a aucun recours automatique. C'est la limite reelle du montage, elle doit etre affichee
   * et pas decouverte le jour ou un client doit 400 euros pour une caution de 300. */
  function plafond(loc) {
    const caution = Number(loc['Caution']) || 0;
    const dejaRembourse = Number(loc['Montant remboursé']) || 0;
    return Math.max(0, Math.round((caution - dejaRembourse) * 100) / 100);
  }

  /* Le plan de recuperation, dans l'ordre de Lukas. Rend une liste d'etapes a suivre, pas
   * une action : c'est un humain qui declenche, et la seconde etape n'existe que si la
   * premiere a echoue. */
  function planRecuperation(loc, locations) {
    const m = montantDu(loc, locations);
    const cap = plafond(loc);

    if (m.du === 0) {
      return { montant: 0, plafond: cap, decouvert: 0, fiable: m.fiable, etapes: [],
        note: 'Rien à régulariser.' };
    }

    const etapes = [{
      ordre: 1,
      action: 'lien-paiement',
      montant: m.du,
      libelle: `Envoyer un lien de paiement de ${m.du} €`,
    }, {
      ordre: 2,
      action: 'retenue-caution',
      montant: Math.min(m.du, cap),
      libelle: cap > 0
        ? `Si non payé sous délai, retenir ${Math.min(m.du, cap)} € sur la caution`
        : 'Aucune caution disponible pour une retenue',
      conditionnel: true,
    }];

    const decouvert = Math.round(Math.max(0, m.du - cap) * 100) / 100;
    return {
      montant: m.du,
      plafond: cap,
      decouvert,
      fiable: m.fiable,
      etapes,
      // Le seul cas vraiment dangereux : au-dessus de la caution, rien ne garantit le
      // recouvrement. Il faut que ce soit dit avant, pas apres.
      note: decouvert > 0
        ? `${decouvert} € au-dessus de la caution : ce montant dépend entièrement du client, aucun recours automatique.`
        : 'Couvert par la caution si le lien reste impayé.',
    };
  }

  /* ---- Attribution d'une machine (25/08) ----
   * Shopify vend un MODELE, pas un numero de serie : quelle unite physique part dans le
   * carton n'existe dans aucune de ses donnees. La regle ici choisit pour le CRM :
   * une unite du modele facture, ni vendue ni en SAV, libre sur la fenetre logistique
   * (envoi J-3 -> retour attendu J+2), la moins utilisee d'abord pour repartir l'usure.
   * C'est une REGLE DE CALENDRIER, pas la verite physique : si Lumecav met l'autre
   * unite dans le carton, on corrige dans le volet location. */
  function fenetreLoc(l) {
    const s = l['Date début'], e = l['Date retour effective'] || l['Date fin prévue'];
    return s && e ? [shiftYmd(s, -3), shiftYmd(e, 2)] : null;
  }

  function machineOccupee(mid, loc, locations) {
    const w = fenetreLoc(loc);
    if (!w) return false;
    return (locations || []).some(l => {
      if (l.id === loc.id || CLOSED.includes(l['Étape'] || '')) return false;
      if ((l['Machine envoyée'] || [])[0] !== mid) return false;
      const v = fenetreLoc(l);
      return v && v[0] <= w[1] && w[0] <= v[1];
    });
  }

  function machineProposee(loc, flotte, locations, estIndisponible) {
    const modele = loc['Modèle commandé'];
    if (!modele) return null; // sans modele on ne peut rien proposer d'honnete
    const indispo = estIndisponible || (m => ['Vendu', 'SAV / Réparation'].includes(m['Statut']));
    const cands = (flotte || []).filter(m => m['Type'] === 'Exosquelette' && m['Modèle'] === modele
      && !indispo(m) && !machineOccupee(m.id, loc, locations));
    if (!cands.length) return null;
    const usage = id => (locations || []).filter(l => (l['Machine envoyée'] || [])[0] === id).length;
    cands.sort((a, b) => usage(a.id) - usage(b.id) || (a['Nom'] || '').localeCompare(b['Nom'] || ''));
    return cands[0];
  }

  /* Le parcours d'une location a travers les jalons V11, calcule uniquement depuis ce que
   * les donnees prouvent. C'est la reponse a Lukas (25/08) : « for pipeline I want it
   * visible for all actions... so we know for every rent where we are and what happen ».
   * Etats : ok (fait) / file (attend quelqu'un ou un envoi) / absent (le systeme qui
   * produirait cet evenement n'existe pas encore) / futur (pas encore atteint).
   * Fonction pure : ctx = { locs, comms, controles, aujourdHui } — testable sans DOM. */
  function jalons(loc, ctx) {
    const j = [];
    const jjmm = s => s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) : '';
    const etapeV11 = VERS_V11[loc['Étape'] || ''] || '';
    const num = etapeV11 === 'Annulée' ? -1 : parseInt(etapeV11, 10) || 0;
    const rendu = !!loc['Date retour effective'] || num >= 8;
    const fin = finEffective(loc, ctx.locs) || '';
    const today = ctx.aujourdHui;
    const depasse = fin && fin < today
      ? Math.round((auMoment(today) - auMoment(fin)) / 86400000) : 0;
    const push = (t, s, d) => j.push({ t, s, d: d || '' });

    push('Commande créée', 'ok', jjmm((loc.createdTime || '').slice(0, 10)));

    const conf = (ctx.comms || []).find(m => /Confirmation de commande|Bienvenue commande/.test(m['Titre'] || ''));
    if (conf && conf['Statut'] === 'Envoyé') push('Confirmation client', 'ok', 'envoyée ' + jjmm(conf['Date']));
    else if (conf) push('Confirmation client', 'file', 'en file, jamais partie (pas de fournisseur branché)');
    else push('Confirmation client', 'absent', 'jamais mise en file');

    if (signatureEtat(loc) === 'Signé') push('Contrat signé', 'ok', jjmm(loc['Signature signée le']));
    else push('Contrat', 'absent', 'jamais envoyé — système de signature à construire');

    if (loc['N° suivi aller']) push('Étiquette Chronopost', 'ok', 'suivi ' + loc['N° suivi aller']);
    else if (num >= 3) push('Étiquette Chronopost', 'absent', 'aucune — API Chronopost à construire');
    else if (num >= 0) push('Étiquette Chronopost', 'futur');

    if (loc['Date envoi colis']) push('Expédition', 'ok', jjmm(loc['Date envoi colis']));
    else if (num >= 4) push('Expédition', 'ok', 'faite, date non tracée');
    else if (num >= 0) push('Expédition', 'futur');

    if (num >= 5) push('Livraison au relais', 'absent', 'aucun signal — webhook Chronopost absent');
    else if (num >= 0) push('Livraison au relais', 'futur');

    const rappel = (ctx.comms || []).find(m => /Rappel J-24h|Rappel fin/.test(m['Titre'] || ''));
    if (rappel) push('Rappel J-24h', rappel['Statut'] === 'Envoyé' ? 'ok' : 'file',
      rappel['Statut'] === 'Envoyé' ? jjmm(rappel['Date']) : 'en file');
    else if (num >= 4 && !rendu && fin >= today) push('Rappel J-24h', 'futur', 'attendu le ' + jjmm(shiftYmd(fin, -1)));
    else if (num >= 4) push('Rappel J-24h', 'absent', 'jamais parti');

    const nbRal = rallonges(loc, ctx.locs).length;
    if (nbRal) push('Prolongation', 'ok', nbRal + ' rallonge' + (nbRal > 1 ? 's' : ''));

    /* Le depot arrete le compteur de retard : un colis depose n'est plus en retard,
     * meme s'il n'est pas encore arrive a Lumecav (meme regle que RENDUES). */
    const depose = !!loc['Date dépôt retour'] || loc['Étape'] === '7. Retour déposé';
    if (depose) push('Dépôt retour', 'ok',
      loc['Date dépôt retour'] ? jjmm(loc['Date dépôt retour']) : 'déposé, date non tracée');

    if (loc['Date retour effective']) push('Retour reçu', 'ok', jjmm(loc['Date retour effective']));
    else if (num >= 8) push('Retour reçu', 'ok', loc['Issue'] === 'Rachat par le client'
      ? 'rachat par le client, pas de retour' : 'clôturée, date non tracée');
    else if (depose) push('Retour reçu', 'futur', 'en transit vers Lumecav');
    else if (num >= 4 && depasse > 0) push('Retour', 'file', 'attendu le ' + jjmm(fin) + ' — dépassé J+' + depasse + ', escalade en file');
    else if (num >= 4) push('Retour', 'futur', fin ? 'attendu le ' + jjmm(fin) : '');

    /* Une ligne CONTROLES datee avant l'echeance est une inspection de depart, pas le
     * controle retour (cas reel : 1013, inspection le jour de l'expedition). */
    const ctrl = (ctx.controles || []).find(c => (c['Location'] || []).includes(loc.id)
      && (!fin || String(c['Date'] || '').slice(0, 10) >= fin || !!loc['Date retour effective']));
    if (ctrl && rendu) push('Contrôle retour', 'ok', jjmm(String(ctrl['Date'] || '').slice(0, 10)));
    else if (rendu && num !== -1) push('Contrôle retour', 'file', 'à saisir dans Entretien');

    if (['Oui', 'Partielle'].includes(loc['Caution remboursée'] || ''))
      push('Caution remboursée', 'ok', loc['Montant remboursé'] ? loc['Montant remboursé'] + ' €' : '');
    else if (rendu && num !== -1) push('Caution', 'file', 'à rembourser');
    else if (num >= 0) push('Caution', 'futur');

    if (num === 9 || rendu) push('Facture', 'absent', 'aucune — génération à construire');
    return j;
  }

  return {
    STEPS, CLOSED, ALERT_STEPS, RENDUES, TARIFS,
    ETAPES_V11, VERS_V11, CLOSED_V11, jalons,
    fenetreLoc, machineOccupee, machineProposee,
    shiftYmd, rallonges, finEffective, joursRetard, loyerFinal, encoreDehors,
    remplir, dateFr, signatureEtat, auMoment, PAIEMENTS_VALIDES, estPaye,
    montantDu, plafond, planRecuperation,
    chronologie, derniereAction, enAttente,
  };
}));
