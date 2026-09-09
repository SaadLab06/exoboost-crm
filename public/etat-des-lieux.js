/* Les questionnaires d'etat des lieux, en donnees pures.
 *
 * Source : docs/sources/questionnaire-etat-des-lieux-retour.md, transcription verbatim
 * du docx du 30/08. Les libelles sont ceux de Lukas, recopies sans reformulation : ils
 * finissent dans un PDF qui peut servir de piece dans un litige sur une caution.
 *
 * Meme enveloppe que rental.js : le navigateur le charge par <script>, le serveur par
 * require(), aucune etape de build. La raison est la meme aussi : la saisie se fait dans
 * le navigateur et le PDF se rend cote serveur, et ces deux-la doivent voir EXACTEMENT
 * la meme liste de points. Une liste recopiee des deux cotes produirait un PDF qui ne
 * correspond plus au formulaire des la premiere correction de libelle.
 *
 * Aucune logique metier ici en dehors de sections(), qui applique les deux conditions
 * d'affichage du document. Ni DOM, ni reseau, ni Airtable.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EtatDesLieux = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Etat par defaut d'un point de controle :
   *   'ok'      coche OK d'office, c'est la regle generale du document
   *   'attente' non coche, le point se valide plus tard (nettoyage fait apres controle)
   * L'operateur peut passer n'importe quel point a « À signaler », ce qui rend une photo
   * obligatoire et ouvre un incident. Aucun texte libre n'est jamais demande. */
  const OK = 'ok';
  const ATTENTE = 'attente';

  /* L'etape Commentaire, ajoutee le 09/09 (Gauthier, puis retour de Lukasz : « à faire »).
   *
   * Elle resout une contradiction entre les deux documents. Le questionnaire du 30/08 dit
   * « Aucun commentaire ou texte n'est demandé », la fiche papier porte une colonne
   * « Observations » sur chaque section. Gauthier a tranche : « la consigne était
   * d'alléger le questionnaire au maximum et de ne pas mettre de champs à remplir, mais le
   * doc en dispose ».
   *
   * La sortie est un compromis exact : le commentaire n'apparait QUE sur un point passe a
   * « À signaler », juste apres la photo obligatoire, et il n'est jamais obligatoire. Le
   * questionnaire reste donc aussi leger qu'avant pour un retour sans defaut, ou aucun
   * commentaire n'est demande nulle part. Quand il est rempli, il alimente la case
   * « Observations » du point concerne dans la fiche. */
  const COMMENTAIRE = { libelle: 'Un commentaire ?', obligatoire: false };

  /* ---- Preparation du carton (etape 4) ----
   *
   * CE N'EST PAS UN ETAT DES LIEUX. C'est la liste d'emballage de Lumecav, et le nom
   * compte : jusqu'au 09/09 ce bloc s'appelait « État des lieux aller », ce qui laissait
   * croire que la colonne « AU DÉPART » de la fiche papier se remplissait ici.
   *
   * Deux sources concordantes le disent. Gauthier, 09/09 : « les 9 points c'est une liste
   * pour l'emballage, ils n'ont pas d'incidence dans l'état des lieux. Il s'agit de la TO
   * DO de lumecav ». Et le document V15 (etape 4) l'appelle « questionnaire Préparation du
   * carton », a cote et distinct de « l'etat de reference de l'exosquelette », lui repris
   * du dernier etat des lieux RETOUR valide du meme numero de serie.
   *
   * La colonne « AU DÉPART » de la fiche ne se saisit donc JAMAIS : elle est recopiee du
   * retour precedent. Rien a construire ici pour elle.
   *
   * Note sur le 5e point : « État des lieux papier ajouté » decrit le process ACTUEL,
   * qui glisse la fiche papier Fiche_Etat_Lieux_Exoboost_V11.pdf dans le carton. Le jour
   * ou l'etat des lieux numerique le remplace, ce libelle change de sens. Il n'est pas
   * modifie ici de notre propre chef : c'est une decision de Lukas, pas une correction. */
  const PREPARATION = {
    id: 'preparation',
    titre: 'Préparation du carton',
    sections: [{
      id: 'carton',
      titre: 'Carton à préparer',
      points: [
        { id: 'batterie_100', libelle: 'Batterie chargée à 100 %', defaut: OK },
        { id: 'fonctionnel', libelle: 'Appareil fonctionnel (voyant bleu fixe)', defaut: OK },
        { id: 'exo_carton', libelle: 'Exosquelette dans le carton', defaut: OK },
        { id: 'chargeur_cable', libelle: 'Chargeur + câble ajoutés', defaut: OK },
        { id: 'edl_papier', libelle: 'État des lieux papier ajouté', defaut: OK },
        { id: 'etiquette_retour', libelle: 'Étiquette retour prépayée dans le carton', defaut: OK },
        { id: 'carton_ferme', libelle: 'Carton fermé', defaut: OK },
        { id: 'etiquette_envoi', libelle: "Étiquette d'envoi collée", defaut: OK },
        { id: 'photo_carton', libelle: 'Photo du carton fermé, étiquette lisible', defaut: OK },
      ],
    }],
  };

  /* ---- Etat des lieux RETOUR (etape 10, reception chez Lumecav) ----
   *
   * Huit sections, puis la conclusion et la retenue sur caution. Sequentiel : une section
   * a la fois, bouton « Valider » qui horodate.
   *
   * `si` porte les deux seules conditions d'affichage du document :
   *   'motorise' section reservee aux modeles motorises
   *   'retour'   section affichee au retour seulement (pas a l'aller)
   * Une section sans `si` est toujours affichee. */
  const RETOUR = {
    id: 'retour',
    titre: 'État des lieux retour',
    sections: [
      {
        id: 'structure',
        titre: '1. Structure et mécanique',
        points: [
          { id: 'chassis', libelle: 'Structure / châssis : pas de fissure, déformation ou casse', defaut: OK },
          { id: 'articulations', libelle: 'Articulations / charnières : mouvement fluide, sans jeu ni blocage', defaut: OK },
          { id: 'visserie', libelle: 'Visserie / fixations : complètes, serrées, aucune pièce manquante', defaut: OK },
          { id: 'coques', libelle: 'Coques / plastiques : pas de casse ni rayure profonde', defaut: OK },
          { id: 'reglages', libelle: 'Réglages de taille / ajustements : fonctionnels sur toute la plage', defaut: OK },
        ],
      },
      {
        id: 'sangles',
        titre: '2. Sangles, textiles et éléments de confort',
        points: [
          { id: 'harnais', libelle: 'Sangles / harnais : présents, non effilochés, non coupés', defaut: OK },
          { id: 'boucles', libelle: 'Boucles / clips / attaches : présents et fonctionnels', defaut: OK },
          { id: 'velcros', libelle: 'Velcros / scratchs : bonne adhérence', defaut: OK },
          { id: 'mousses', libelle: 'Mousses / rembourrages / coussinets : présents, non déchirés, non tassés', defaut: OK },
          { id: 'textiles', libelle: "Parties textiles : pas de déchirure ni d'usure excessive", defaut: OK },
        ],
      },
      {
        id: 'batterie',
        titre: '3. Batterie et fonctionnement',
        si: 'motorise',
        points: [
          { id: 'batterie_etat', libelle: 'Batterie présente, sans gonflement ni dommage visible', defaut: OK },
          { id: 'chargeur', libelle: 'Chargeur présent et non endommagé', defaut: OK },
          { id: 'cable', libelle: 'Câble présent et non endommagé', defaut: OK },
          { id: 'connecteurs', libelle: 'Connecteurs / ports propres et sans dommage', defaut: OK },
          { id: 'marche_arret', libelle: 'Mise en marche / arrêt normale', defaut: OK },
          { id: 'assistance', libelle: 'Assistance moteur fonctionnelle, sans bruit ni vibration anormale', defaut: OK },
          { id: 'modes', libelle: "Tous les modes d'assistance fonctionnent", defaut: OK },
          { id: 'bluetooth', libelle: 'Connexion application / Bluetooth fonctionnelle', defaut: OK },
          { id: 'donnees_effacees', libelle: 'Données utilisateur précédentes effacées / réinitialisées', defaut: OK },
        ],
        /* Le seul champ de saisie libre du questionnaire, et il est numerique. Aucun
         * niveau minimal n'est exige du client au retour : c'est un releve, pas un
         * critere de conformite. */
        saisie: { id: 'niveau_batterie', libelle: 'Niveau de batterie au retour', unite: '%', min: 0, max: 100 },
      },
      {
        id: 'accessoires',
        titre: '4. Accessoires et emballage',
        points: [
          { id: 'sac', libelle: 'Sac / étui / mallette présent et en bon état', defaut: OK },
          { id: 'notice', libelle: 'Notice / documents présents', defaut: OK },
          { id: 'accessoires_contrat', libelle: 'Tous les accessoires prévus au contrat sont présents', defaut: OK },
          { id: 'carton', libelle: 'Carton / emballage présent et utilisable, si prévu', defaut: OK },
          { id: 'chargeur_cable', libelle: 'Chargeur et câble présents', defaut: OK },
        ],
        /* Precision demandee en plus de la photo quand un accessoire est signale. Deux
         * cases, pas de texte : « Manquant » et « Endommagé » ne coutent pas la meme
         * chose au bareme (10 € pour un cable manquant, 140 € pour une batterie perdue). */
        precision: ['Manquant', 'Endommagé'],
      },
      {
        id: 'proprete',
        titre: '5. Propreté',
        si: 'retour',
        points: [
          { id: 'salissures', libelle: 'Matériel sans boue, poussière importante ou taches', defaut: OK },
          { id: 'odeur', libelle: 'Absence d\'odeur nécessitant un traitement particulier', defaut: OK },
          // Volontairement NON coche au depart : il se valide apres le nettoyage, donc
          // apres le controle. Le mettre a OK d'office ferait signer un nettoyage qui
          // n'a pas encore eu lieu.
          { id: 'nettoyage_fait', libelle: 'Nettoyage et désinfection effectués par Exoboost', defaut: ATTENTE },
        ],
      },
      {
        id: 'photos',
        titre: '6. Photos générales',
        /* Pas de points OK / À signaler ici : onze prises de vue, une par ecran, et
         * impossible de continuer sans les onze. Elles deviennent la reference du
         * prochain etat des lieux du meme numero de serie. */
        photos: [
          'Vue générale — face',
          'Vue générale — dos',
          'Vue générale — côté gauche',
          'Vue générale — côté droit',
          'Ceinture — face avant',
          'Ceinture — face arrière',
          'Batterie et zone de connexion',
          'Jambe gauche — face extérieure',
          'Jambe gauche — face intérieure',
          'Jambe droite — face extérieure',
          'Jambe droite — face intérieure',
        ],
      },
      {
        id: 'comparaison',
        titre: '7. Comparaison avec l\'état précédent',
        /* Les defauts deja connus restent attaches a l'exosquelette avec leur photo
         * precedente. Seuls les points passes a « À signaler » pendant CE controle
         * peuvent devenir un nouveau dommage. */
        question: {
          id: 'nouveau_dommage',
          libelle: 'Un nouveau dommage a-t-il été constaté pendant ce contrôle ?',
          options: ['Non', 'Oui'],
          defaut: 'Non',
        },
      },
      {
        id: 'pret',
        titre: '8. Prêt pour la prochaine location',
        points: [
          { id: 'propre', libelle: 'Matériel propre et désinfecté', defaut: OK },
          { id: 'recharge', libelle: 'Batterie remise en charge', defaut: OK },
          { id: 'accessoires_presents', libelle: 'Tous les accessoires sont présents', defaut: OK },
          { id: 'sans_reparation', libelle: 'Aucun défaut ne nécessite une réparation avant la prochaine location', defaut: OK },
        ],
        question: {
          id: 'pret_relocation',
          libelle: 'Matériel prêt pour une nouvelle location ?',
          options: ['Oui', 'Non'],
          defaut: 'Oui',
          // Si Non : cases a cocher, plusieurs possibles, aucun texte libre.
          siNon: ['Nettoyage nécessaire', 'Recharge nécessaire', 'Réparation nécessaire',
            'Accessoire / pièce manquante', 'Contrôle complémentaire nécessaire'],
        },
      },
    ],
    conclusion: {
      id: 'conclusion',
      libelle: 'Conclusion',
      options: [
        'Matériel conforme — aucun nouveau dommage',
        'Réserves — dommage ou élément manquant constaté',
        'Non conforme — réparation / contrôle nécessaire',
      ],
    },
  };

  /* Bareme de retenue sur caution. N'apparait que si un nouveau dommage ou un element
   * manquant a ete constate. Le total est PROPOSE, l'operateur peut le modifier : c'est
   * ecrit noir sur blanc dans le document, et une retenue automatique non revisable sur
   * la caution d'un client ne serait de toute facon pas defendable.
   *
   * Le bareme de l'article 12 du contrat vit deja dans rental.js (BAREME_ART12). Celui-ci
   * est celui du questionnaire du 30/08. Les deux sont a rapprocher avec Lukas avant
   * qu'un montant ne soit retenu pour de vrai. */
  const BAREME = [
    { id: 'rayure', libelle: "Rayure superficielle / marque d'usage", montant: 60 },
    { id: 'textile', libelle: 'Dommage sangle ou textile', montant: 100 },
    { id: 'mecanique', libelle: 'Dommage mécanique', montant: 180 },
    { id: 'structure', libelle: 'Dommage structure / articulation', montant: 400 },
    { id: 'cable', libelle: 'Câble ou chargeur manquant', montant: 10 },
    { id: 'batterie', libelle: 'Batterie perdue', montant: 140 },
  ];

  /* NOTE DE TRANSCRIPTION : la numerotation du docx saute de la section 8 et de la
   * « Conclusion » a « 10. Retenue sur caution ». Il n'y a pas de section 9 dans la
   * source. Question ouverte pour Lukas, aucune section n'est inventee ici pour
   * boucher le trou. */

  /* Les sections a afficher pour un contexte donne.
   *   { motorise: true, sens: 'retour' }
   * Seule logique du module, et elle est ici parce que le formulaire et le PDF doivent
   * repondre la meme chose : un PDF qui listerait une section que l'operateur n'a jamais
   * vue serait un document faux. */
  function sections(questionnaire, contexte = {}) {
    const { motorise = true, sens = 'retour' } = contexte;
    return questionnaire.sections.filter(s => {
      if (s.si === 'motorise') return motorise;
      if (s.si === 'retour') return sens === 'retour';
      return true;
    });
  }

  /* Tous les points d'un questionnaire, a plat, dans l'ordre de saisie. Sert au calcul
   * « tout est OK » et au rendu du PDF. */
  const points = (questionnaire, contexte) =>
    sections(questionnaire, contexte).flatMap(s => (s.points || []).map(p => ({ ...p, section: s.id })));

  /* ---- Rendu d'un etat des lieux enregistre ----
   *
   * Rend des BLOCS, pas un PDF : pdf.js reste un ecrivain generique qui ne sait rien du
   * metier, et cette fonction reste chargeable dans le navigateur (elle sert aussi a
   * l'apercu avant validation). Le serveur fait pdf(EDL.blocs(etat)).
   *
   * Forme attendue de `etat`, qui est aussi le contrat de la saisie :
   *   { sens, reference, serie, modele, controleur, date, motorise,
   *     points: { 'structure.chassis': 'ok' | 'signale' | 'attente', ... },
   *     saisies: { niveau_batterie: 62 },
   *     precisions: { 'accessoires.cable': 'Manquant' },
   *     reponses: { nouveau_dommage: 'Non', pret_relocation: 'Oui', pret_relocation_raisons: [] },
   *     photos: { 'Vue générale — face': url, 'structure.chassis': url },
   *     horodatages: { structure: '2026-09-09T14:32:00Z' },
   *     conclusion, retenue: { lignes: ['rayure'], total: 60 } }
   *
   * Un point absent de `points` est rendu tel qu'il sera reellement enregistre : sa
   * valeur par defaut. Ne rien afficher laisserait croire que le point n'a pas ete
   * controle, ce qui est faux, et l'inverse serait pire. */
  const LIBELLE_ETAT = { ok: 'OK', signale: 'À signaler', attente: 'À valider' };

  function blocs(etat, questionnaire) {
    const q = questionnaire || (etat.sens === 'aller' ? PREPARATION : RETOUR);
    const ctx = { motorise: etat.motorise !== false, sens: etat.sens || 'retour' };
    const out = [['titre', q.titre]];

    const entete = [
      ['Location', etat.reference], ['N° de série', etat.serie], ['Modèle', etat.modele],
      ['Contrôlé par', etat.controleur], ['Date du contrôle', etat.date],
    ].filter(([, v]) => v != null && v !== '');
    for (const [c, v] of entete) out.push(['cle', c, String(v)]);

    for (const s of sections(q, ctx)) {
      out.push(['section', s.titre]);
      for (const p of s.points || []) {
        const cle = `${s.id}.${p.id}`;
        const valeur = etat.points?.[cle] || p.defaut;
        // Le libelle du point est la VALEUR, pas la cle : c'est l'etat (« À signaler »)
        // qui doit sauter aux yeux quand on parcourt le document.
        //
        // Precision, commentaire et photo ne sortent que sur un point SIGNALE. Un
        // operateur qui coche « Manquant » puis se ravise et repasse le point a OK
        // laisserait sinon un « Manquant » dans un document qui peut servir a retenir
        // une caution.
        const signale = valeur === 'signale';
        const suite = [p.libelle,
          signale ? etat.precisions?.[cle] : '',
          signale ? etat.commentaires?.[cle] : '',
          signale && etat.photos?.[cle] ? `Photo : ${etat.photos[cle]}` : '',
        ].filter(Boolean).join('\n');
        out.push(['cle', LIBELLE_ETAT[valeur] || String(valeur), suite]);
      }
      if (s.saisie) out.push(['cle', s.saisie.libelle,
        etat.saisies?.[s.saisie.id] == null ? 'non relevé' : `${etat.saisies[s.saisie.id]} ${s.saisie.unite}`]);
      if (s.question) {
        const rep = etat.reponses?.[s.question.id] || s.question.defaut;
        const raisons = etat.reponses?.[`${s.question.id}_raisons`] || [];
        out.push(['cle', s.question.libelle, raisons.length ? `${rep} : ${raisons.join(', ')}` : rep]);
      }
      /* Les 11 photos generales ne figurent PAS dans le document. Gauthier, 09/09 : « Les
       * photos n'ont pas besoin d'être incluses dans le cas d'un retour ok. On peut
       * inclure en annexe les photos prises dans le "à signaler" ». Elles restent prises
       * et conservees, c'est leur role : devenir la reference du prochain etat des lieux
       * du meme numero de serie. Elles n'ont juste rien a faire dans une fiche qu'un
       * client peut recevoir. Le document dit combien ont ete prises, pas leur liste. */
      if (s.photos) {
        const prises = s.photos.filter(v => etat.photos?.[v]).length;
        out.push(['cle', 'Photos de référence', `${prises} / ${s.photos.length} prises`]);
      }
      if (etat.horodatages?.[s.id]) out.push(['cle', 'Validé le', etat.horodatages[s.id]]);
    }

    if (q.conclusion) {
      out.push(['section', q.conclusion.libelle]);
      out.push(['ligne', etat.conclusion || '(non renseignée)']);
    }

    /* Annexe photos : uniquement les points « À signaler ». Sur un retour sans defaut il
     * n'y en a aucun, la section n'apparait pas, et c'est exactement la demande de
     * Gauthier. Regroupees ici plutot que laissees seulement sous leur point : ce sont
     * elles qui justifient une retenue, celui qui relit la fiche doit les trouver
     * ensemble sans reparcourir huit sections. */
    const annexe = [];
    for (const s of sections(q, ctx)) {
      for (const p of s.points || []) {
        const cle = `${s.id}.${p.id}`;
        if ((etat.points?.[cle] || p.defaut) !== 'signale') continue;
        if (etat.photos?.[cle]) annexe.push([p.libelle, etat.photos[cle]]);
      }
    }
    if (annexe.length) {
      out.push(['section', 'Annexe photos · points signalés']);
      for (const [libelle, url] of annexe) out.push(['cle', libelle, url]);
    }
    // La retenue n'apparait que si elle existe : une section « Retenue : 0 € » sur un
    // retour sans dommage inquiete un client pour rien.
    if (etat.retenue?.total) {
      out.push(['section', 'Retenue sur caution']);
      for (const id of etat.retenue.lignes || []) {
        const b = BAREME.find(x => x.id === id);
        if (b) out.push(['cle', `${b.montant} €`, b.libelle]);
      }
      out.push(['cle', etat.retenue.libelle || 'Total proposé', `${etat.retenue.total} €`]);
    }
    return out;
  }

  /* Traduit un enregistrement Airtable de la table ETATS DES LIEUX vers l'objet que
   * blocs() attend. Existe pour une seule raison : le detail point par point vit dans le
   * champ « Réponses » (JSON), mais les colonnes filtrables de la table (voir
   * create-etats-des-lieux-table.js) restent la source AUTORITAIRE pour tout ce qui doit
   * pouvoir se chercher ou se comparer — la reference, le numero de serie, la conclusion,
   * la retenue. Si les deux se contredisent un jour (bug d'ecriture, ligne modifiee a la
   * main dans Airtable), les colonnes gagnent : c'est sur elles que se fait la reprise de
   * l'etat precedent d'un numero de serie, une valeur fausse la` serait pire qu'une valeur
   * fausse dans un JSON que personne ne consulte directement.
   *
   * `referenceLocation` est passe a part : ce module ne parle a aucune base, la reference
   * de la Location liee doit venir de l'appelant qui, lui, a lu LOCATIONS. */
  function depuisEnregistrement(record, referenceLocation) {
    let reponses = {};
    try { reponses = JSON.parse(record['Réponses'] || '{}'); } catch { reponses = {}; }

    const valide = record['Retenue validée'];
    const proposee = record['Retenue proposée'];
    const total = (valide !== undefined && valide !== null && valide !== '') ? valide
      : (proposee !== undefined && proposee !== null && proposee !== '' ? proposee : null);

    return {
      ...reponses,
      sens: record['Sens'] === 'Aller' ? 'aller' : 'retour',
      reference: referenceLocation || record['Référence'] || '',
      serie: record['N° de série'] || '',
      modele: record['Modèle'] || '',
      controleur: record['Contrôlé par'] || '',
      date: record['Date du contrôle'] || '',
      motorise: record['Motorisé'] !== false,
      conclusion: record['Conclusion'] || '',
      saisies: { ...(reponses.saisies || {}), niveau_batterie: record['Niveau batterie'] ?? reponses.saisies?.niveau_batterie },
      /* La retenue n'apparait que si un montant existe. Le libelle dit lequel des deux
       * c'est : « proposée » quand rien n'est valide encore, ce document reste une piece
       * de suivi interne et ne doit jamais laisser croire qu'un chiffre non tranche est
       * definitif. `lignes` (le detail par categorie du bareme) reste dans Réponses, la
       * table n'a pas de colonne dediee pour un detail multi-lignes. */
      retenue: total == null ? null : {
        lignes: reponses.retenue?.lignes || [],
        total,
        libelle: (valide !== undefined && valide !== null && valide !== '') ? 'Retenue validée' : 'Retenue proposée (non validée)',
      },
    };
  }

  return {
    PREPARATION, RETOUR, BAREME, COMMENTAIRE, sections, points, blocs, depuisEnregistrement,
    LIBELLE_ETAT, OK, ATTENTE,
  };
}));
