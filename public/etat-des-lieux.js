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

  /* ---- Le document genere : docs/sources/fiche-etat-des-lieux-papier.md ----
   *
   * blocs() (au-dessus) est un rendu generique du questionnaire RETOUR seul, une colonne.
   * Ce n'est PAS le document demande. Gauthier, 09/09, a envoye la fiche papier actuelle
   * (Fiche_Etat_Lieux_Exoboost.pdf) comme reference du fichier a produire : 11 sections
   * numerotees, une colonne AU DÉPART et une colonne AU RETOUR par point de controle, un
   * bloc d'informations location a 13 champs. blocs() n'a ni les deux colonnes, ni cet
   * en-tete, ni la numerotation : ce n'etait pas la forme demandee. Correction de Saad
   * le 09/09.
   *
   * Le questionnaire sequentiel du 30/08 (RETOUR ci-dessus) reste la reference pour la
   * SAISIE, confirme par Gauthier le meme jour (« n'a pas été modifié il reste la
   * référence »). fiche() ne redefinit donc aucun point de controle : elle reprend ceux
   * de RETOUR et les rearrange dans le plan de la fiche papier, avec le LIBELLE de la
   * fiche papier quand il differe legerement du questionnaire (les deux documents ont
   * ete rediges independamment). Une seule liste de points continue d'exister, ici comme
   * ailleurs dans ce fichier ; ce module ne fait que la relire deux fois.
   *
   * La colonne AU DÉPART est alimentee par `etat.depart` (meme forme que le retour :
   * points/precisions/photos), recopiee de l'etat des lieux RETOUR precedent du meme
   * numero de serie. Absente (premiere location, ou pas encore recopiee), chaque point
   * s'affiche « - » plutot qu'un « OK » qui n'aurait jamais ete verifie.
   */

  /* Les 13 champs de la section 1 « Informations location » de la fiche, dans son ordre.
   * Cle : le champ attendu dans `etat`. Libelle : le texte exact de la fiche papier. */
  const FICHE_ENTETE = [
    ['telephone', 'Téléphone'], ['email', 'E-mail'],
    ['modele', "Modèle d'exosquelette"], ['serie', 'N° de série'],
    ['client', 'Client (nom / société)'],
    ['dateDepartEffective', 'Date départ effective'], ['controleParDepart', 'Contrôlé par (départ)'],
    ['contratCommande', 'N° de contrat / commande'],
    ['dateRetourEffective', 'Date retour effective'], ['controleParRetour', 'Contrôlé par (retour)'],
    ['dateDepartPrevue', 'Date départ prévue'], ['dateRetourPrevue', 'Date retour prévue'],
    ['dureeJours', 'Durée (jours)'],
  ];

  /* Les sections 2 a 5 : memes points des deux cotes (depart/retour), donc `cle3`. La cle
   * de recherche dans etat.points / etat.depart.points reste `${section.id}.${pointId}`,
   * IDENTIQUE a celle de RETOUR : rien n'est redefini, seul le libelle imprime change
   * quand la fiche papier dit la chose autrement que le questionnaire du 30/08. Un point
   * absent d'ici garde son libelle RETOUR tel quel (aucune des deux sources ne s'en ecarte
   * pour lui). */
  const FICHE_SECTIONS = [
    {
      titre: '2. Contrôle général : structure et mécanique',
      section: 'structure',
      libelles: {
        chassis: 'Structure / châssis : absence de fissure, déformation ou casse',
        articulations: 'Articulations et charnières : mouvement fluide, sans jeu anormal ni blocage',
        visserie: 'Visserie et fixations : complètes, serrées, aucune pièce manquante',
        coques: 'Pièces plastiques et coques : intactes, sans casse ni rayure profonde',
        reglages: 'Réglages de taille / ajustements : fonctionnels sur toute la plage',
      },
    },
    {
      titre: '3. Sangles, textiles et confort',
      section: 'sangles',
      libelles: {
        harnais: 'Sangles et harnais : présents, non effilochés, non coupés',
        boucles: 'Boucles, clips et attaches : fonctionnels, verrouillage correct',
        velcros: 'Velcros / scratchs : adhérence correcte',
        mousses: 'Mousses, rembourrages et coussinets : présents, non déchirés, non tassés',
        textiles: 'Parties textiles : propres, sans déchirure ni usure excessive',
      },
    },
    {
      titre: '4. Partie électrique et motorisation (modèles motorisés uniquement)',
      section: 'batterie',
      motoriseSeulement: true,
      libelles: {
        batterie_etat: 'Batterie : présente, sans gonflement ni dommage visible',
        connecteurs: 'Connecteurs et ports : propres, broches intactes',
        marche_arret: 'Mise en marche / arrêt : fonctionnement normal',
        assistance: 'Moteurs : assistance fonctionnelle, sans bruit ni vibration anormale',
        modes: "Test de tous les modes d'assistance : OK",
        bluetooth: 'Connexion application / Bluetooth : appairage fonctionnel',
        donnees_effacees: 'Données utilisateur du client : réinitialisées / effacées',
      },
      /* La fiche fusionne « Chargeur présent » et « Câble présent » (deux points du
       * questionnaire) en une seule ligne « Chargeur et câble ». Signale des que l'un
       * des deux l'est : une ligne fusionnee ne peut pas dire « a moitie a signaler ». */
      fusions: [{ points: ['chargeur', 'cable'], libelle: 'Chargeur et câble : présents, fonctionnels, non endommagés' }],
      saisieNiveau: true,
      noteApres: 'Pas de recharge exigée du client au retour — la batterie est remise à '
        + 'charger par Exoboost avant la réexpédition suivante.',
    },
    {
      titre: '5. Accessoires et emballage',
      section: 'accessoires',
      libelles: {
        sac: 'Sac / étui / mallette de transport : présent et en bon état',
        notice: "Notice d'utilisation et documents : restitués",
        accessoires_contrat: 'Tous les accessoires listés au contrat : restitués (adaptateurs, sangles de rechange…)',
        carton: "Emballage / carton d'origine : restitué (si prévu)",
      },
      // « Chargeur et câble » n'apparait pas ici : deja couvert section 4, une fiche qui
      // le redemanderait ferait cocher le meme point deux fois pour deux resultats
      // possibles.
      omettre: ['chargeur_cable'],
    },
  ];

  /* Section 6, retour uniquement, aucune colonne depart : rien a comparer, la fiche
   * papier n'en a pas non plus (elle n'a que la colonne « OK / À signaler »). */
  const FICHE_HYGIENE = {
    titre: '6. Hygiène et propreté (contrôle au retour uniquement)',
    points: [
      { section: 'proprete', id: 'salissures', libelle: 'Matériel restitué propre (absence de boue, poussière, taches)' },
      { section: 'proprete', id: 'odeur', libelle: "Absence d'odeur nécessitant un traitement particulier" },
      { section: 'proprete', id: 'nettoyage_fait', libelle: 'Nettoyage et désinfection effectués par Exoboost après contrôle' },
    ],
    // Question, pas un point OK/À signaler : Oui devient OK, Non devient À signaler avec
    // ses raisons, meme convention que le rendu des points.
    question: { section: 'pret', id: 'pret_relocation', libelle: 'Matériel prêt pour une nouvelle location' },
  };

  const val = (v) => (v == null || v === '' ? '-' : String(v));

  /* Colonnes des tableaux « point de controle », en points (LARGEUR de pdf.js = 483pt) :
   * libelle large (les points sont des phrases), deux cases a cocher etroites, le reste
   * en observations. Reprises telles quelles pour les sections 2 a 6 : meme forme de
   * tableau partout dans la fiche papier de reference. */
  const COLS_CONTROLE = { colonnes: [260, 55, 68, 100], aligne: ['gauche', 'centre', 'centre', 'gauche'] };
  const ENTETES_CONTROLE = ['Point de contrôle', 'OK', 'À signaler', 'Observations'];

  /* `opts.marque` a passer a pdf() pour que la fiche porte l'en-tete EXOBOOST sur chaque
   * page (voir pdf.js) : `pdf(fiche(etat), { titre, marque: MARQUE_FICHE })`. A part pour
   * cette seule fiche, aucun autre document rendu par ce projet n'en a besoin pour
   * l'instant, d'ou une constante ici plutot qu'un reglage global dans pdf.js. */
  const MARQUE_FICHE = {
    droite: "FICHE D'ÉTAT DES LIEUX",
    sousGauche: 'exoboost.fr · Vente et location',
    sousDroite: 'Contrôle aller-retour du matériel',
    pied: "Exoboost · exoboost.fr · Fiche d'état des lieux",
  };

  function fiche(etat) {
    const motorise = etat.motorise !== false;
    const out = [['titre', "Fiche d'état des lieux"]];

    out.push(['bandeau', '1. Informations location']);
    out.push(['tableau', { colonnes: [180, 303] },
      FICHE_ENTETE.map(([c, libelle]) => [{ texte: libelle, gras: true }, val(etat[c])])]);

    const etatPoint = (source, cle) => {
      const brut = source?.points?.[cle];
      if (!brut) return source ? OK : null; // source presente sans entree explicite = OK par defaut (regle generale du questionnaire) ; source absente = jamais controle
      return brut;
    };
    const libelleEtat = (e) => (e == null ? '-' : (LIBELLE_ETAT[e] || String(e)));

    /* Observations d'un point (ou d'une fusion de points) pour UNE source donnee (le
     * retour courant, ou le depart = le retour de la location precedente) : precisions,
     * commentaire libre, photo, dans cet ordre, sans doublon. Vide si rien n'est signale
     * sur cette source : un point OK n'a jamais d'observation a montrer. */
    const observationsPour = (source, cles) => {
      if (!source) return '';
      const morceaux = [];
      for (const c of cles) {
        if (etatPoint(source, c) !== 'signale') continue;
        for (const v of [source.precisions?.[c], source.commentaires?.[c],
          source.photos?.[c] ? `Photo : ${source.photos[c]}` : '']) {
          if (v && !morceaux.includes(v)) morceaux.push(v);
        }
      }
      return morceaux.join(' · ');
    };

    /* Les lignes REELLEMENT affichees pour une section de fiche, apres omissions et
     * fusions. Une seule fonction pour ce calcul : la comparer separement dans la boucle
     * principale et dans le comparatif de la section 7 avait fait vivre deux versions
     * legerement differentes, et le comparatif retombait sur le libelle du questionnaire
     * (pas celui de la fiche) pour un point fusionne — trouve en relisant le PDF genere,
     * pas a la lecture du code. Chaque ligne porte `cles`, un tableau : un seul element
     * pour un point normal, plusieurs pour une fusion (signale si UN SEUL des elements
     * l'est, cote depart comme cote retour). */
    function lignesFiche(fs) {
      const points = RETOUR.sections.find(s => s.id === fs.section)?.points || [];
      const fusionnes = new Set((fs.fusions || []).flatMap(f => f.points));
      const lignes = points
        .filter(p => !(fs.omettre || []).includes(p.id) && !fusionnes.has(p.id))
        .map(p => ({ cles: [`${fs.section}.${p.id}`], libelle: fs.libelles[p.id] || p.libelle }));
      for (const f of fs.fusions || []) {
        lignes.push({ cles: f.points.map(id => `${fs.section}.${id}`), libelle: f.libelle });
      }
      return lignes;
    }
    // Signale si UN SEUL des points de la ligne l'est (une fusion ne peut pas dire
    // « a moitie a signaler ») ; un seul point se comporte alors comme cet unique cas.
    const etatLigne = (source, cles) =>
      cles.some(c => etatPoint(source, c) === 'signale') ? 'signale' : (source ? OK : null);

    // Une rangee de tableau ['tableau'] par point : case OK / case A signaler / observations
    // (jamais les deux cases cochees, jamais aucune sur un point jamais controle : `source`
    // absent laisse `e` a `null`, donc les deux cases restent vides plutot que de mentir).
    const rangeesControle = (source, lignes) => lignes.map(({ cles, libelle }) => {
      const e = etatLigne(source, cles);
      const signale = e === 'signale';
      return [libelle, { case: e === OK }, { case: signale }, signale ? observationsPour(source, cles) : ''];
    });

    for (const fs of FICHE_SECTIONS) {
      if (fs.motoriseSeulement && !motorise) continue;
      out.push(['bandeau', fs.titre]);
      const lignes = lignesFiche(fs);

      out.push(['sousbandeau', 'AU DÉPART']);
      out.push(['tableau', { ...COLS_CONTROLE, entetes: ENTETES_CONTROLE }, rangeesControle(etat.depart, lignes)]);
      if (fs.saisieNiveau) {
        const nDepart = etat.depart?.saisies?.niveau_batterie;
        out.push(['ligne', `Niveau de charge (départ) : ${nDepart == null ? '-' : nDepart + ' %'}`]);
      }

      out.push(['sousbandeau', 'AU RETOUR']);
      out.push(['tableau', { ...COLS_CONTROLE, entetes: ENTETES_CONTROLE }, rangeesControle(etat, lignes)]);
      if (fs.saisieNiveau) {
        const nRetour = etat.saisies?.niveau_batterie;
        out.push(['ligne', `Niveau de charge (retour) : ${nRetour == null ? '-' : nRetour + ' %'}`]);
      }
      if (fs.noteApres) out.push(['ligne', fs.noteApres]);
    }

    out.push(['bandeau', FICHE_HYGIENE.titre]);
    const q = FICHE_HYGIENE.question;
    const repPret = etat.reponses?.[q.id] || 'Oui';
    const raisonsPret = etat.reponses?.[`${q.id}_raisons`] || [];
    const lignesHygiene = FICHE_HYGIENE.points.map((p) => {
      const cle = `${p.section}.${p.id}`;
      const e = etatPoint(etat, cle);
      const signale = e === 'signale';
      return [p.libelle, { case: e === OK }, { case: signale }, signale ? observationsPour(etat, [cle]) : ''];
    });
    lignesHygiene.push([q.libelle, { case: repPret === 'Oui' }, { case: repPret !== 'Oui' },
      repPret !== 'Oui' ? raisonsPret.join(' · ') : '']);
    out.push(['tableau', { ...COLS_CONTROLE, entetes: ENTETES_CONTROLE }, lignesHygiene]);

    /* Section 7 : uniquement les points effectivement signales au retour, memes donnees
     * que l'annexe photos de blocs() mais reformees en comparatif depart/retour, forme
     * demandee par la fiche. Vide sur un retour sans defaut, comme partout ailleurs dans
     * ce module : une section de comparaison sans rien a comparer n'inquiete personne
     * pour rien. */
    const zones = [];
    for (const fsx of FICHE_SECTIONS) {
      if (fsx.motoriseSeulement && !motorise) continue;
      for (const { cles, libelle } of lignesFiche(fsx)) {
        if (etatLigne(etat, cles) !== 'signale') continue;
        const eDepart = etatLigne(etat.depart, cles);
        zones.push({
          zone: libelle,
          depart: libelleEtat(eDepart),
          nouveau: eDepart !== 'signale', // deja signale au depart = pas un NOUVEAU dommage
          photo: cles.some(c => etat.photos?.[c]),
        });
      }
    }
    if (zones.length) {
      out.push(['bandeau', '7. État visuel : comparatif départ / retour']);
      out.push(['tableau', {
        colonnes: [150, 70, 70, 90, 103],
        aligne: ['gauche', 'centre', 'centre', 'centre', 'centre'],
        entetes: ['Zone concernée', 'État au départ', 'État au retour', 'Nouveau dommage', 'Photo prise'],
      }, zones.map(z => [z.zone, z.depart, 'À signaler', { case: z.nouveau }, { case: z.photo }])]);
    }

    out.push(['bandeau', '8. Barème de dommages : rappel contractuel (art. 12)']);
    out.push(['tableau', { colonnes: [350, 133], aligne: ['gauche', 'centre'], entetes: ['Type de dommage', 'Montant retenu'] },
      BAREME.map(b => [b.libelle, `${b.montant} €`])]);

    if (etat.retenue?.total) {
      out.push(['bandeau', '9. Frais de remise en état / retenue sur caution']);
      const lignesFrais = (etat.retenue.lignes || [])
        .map(id => BAREME.find(x => x.id === id))
        .filter(Boolean)
        .map(b => [b.libelle, `${b.montant} €`]);
      lignesFrais.push([
        { texte: 'TOTAL' + (etat.retenue.libelle ? ` (${etat.retenue.libelle.toLowerCase()})` : ''), gras: true },
        { texte: `${etat.retenue.total} €`, gras: true },
      ]);
      out.push(['tableau', { colonnes: [350, 133], aligne: ['gauche', 'centre'] }, lignesFrais]);
    }

    // Les choix possibles vivent deja a un seul endroit : RETOUR.conclusion.options (la
    // meme liste alimente le champ Airtable singleSelect « Conclusion », voir
    // create-etats-des-lieux-table.js). etat.conclusion en est la valeur brute, une
    // comparaison de chaine echoue en silence au moindre ecart entre les deux.
    const CONCLUSIONS = RETOUR.conclusion.options;
    out.push(['bandeau', '10. Conclusion du contrôle']);
    out.push(['tableau', { colonnes: [24, 459] },
      CONCLUSIONS.map(texte => [{ case: etat.conclusion === texte }, texte])]);
    if (etat.conclusion && !CONCLUSIONS.includes(etat.conclusion)) {
      out.push(['ligne', `Conclusion : ${etat.conclusion}`]);
    }

    /* Section 11 de la fiche papier (« Traçabilité et signatures ») ne se retrouve pas
     * ici. Decision Gauthier + Lukasz, 09/09 : la signature CLIENT est retiree, le
     * contrat prevoit deja l'accord tacite a 72h. Les deux signatures techniciens sont
     * remplacees par « Contrôlé par (départ) / (retour) » de la section 1, deja
     * present dans l'en-tete et deja horodate par construction. Rien a ajouter de plus
     * n'a ete demande : une section de signatures vide serait pire qu'absente. */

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
  /* `contexte` : soit une chaine (retro-compatible avec le premier appel de ce module,
   * traitee comme `referenceLocation`), soit un objet
   *   { referenceLocation, location, client, machine, depart }
   * `location`/`client`/`machine` sont les enregistrements Airtable LOCATIONS/CLIENTS/
   * FLOTTE lies, lus par l'appelant : ce module ne parle a aucune base. Sans eux, les
   * champs d'en-tete de fiche() (telephone, email, dates...) restent vides plutot que
   * d'empecher tout rendu — utile tant qu'aucune saisie n'existe encore.
   *
   * `depart` est l'enregistrement ETATS DES LIEUX qui sert de colonne AU DÉPART. Ce
   * n'est PAS un enregistrement Sens=Aller de CETTE location : Gauthier, 09/09,
   * « la partie état des lieux aller est remplie par les données de l'état des lieux
   * retour de la location précédente ». C'est donc le dernier RETOUR Validé du MEME
   * numero de serie, sur une location differente — a l'appelant de le trouver (requete
   * Airtable), ce module se contente de le traduire par le meme depuisEnregistrement(),
   * recursivement : un retour se lit pareil, qu'il serve de reference a un futur depart
   * ou de compte-rendu du jour. */
  function depuisEnregistrement(record, contexte) {
    const ctx = typeof contexte === 'string' ? { referenceLocation: contexte } : (contexte || {});
    const { referenceLocation, location, client, machine, depart } = ctx;

    let reponses = {};
    try { reponses = JSON.parse(record['Réponses'] || '{}'); } catch { reponses = {}; }

    const valide = record['Retenue validée'];
    const proposee = record['Retenue proposée'];
    const total = (valide !== undefined && valide !== null && valide !== '') ? valide
      : (proposee !== undefined && proposee !== null && proposee !== '' ? proposee : null);

    return {
      ...reponses,
      sens: record['Sens'] === 'Aller' ? 'aller' : 'retour',
      reference: referenceLocation || location?.['Référence'] || record['Référence'] || '',
      serie: record['N° de série'] || machine?.['N° série'] || '',
      modele: record['Modèle'] || location?.['Modèle commandé'] || '',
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

      // ---- Section 1 de la fiche papier, alimentee par LOCATIONS/CLIENTS quand fournis ----
      telephone: client?.['Téléphone'] || '',
      email: client?.['Email'] || '',
      client: client?.['Nom'] || '',
      contratCommande: location?.['N° commande'] || '',
      // LOCATIONS n'a qu'UNE date de depart (« Date début »), pas de distinction
      // prevue/effective : les deux champs de la fiche pointent donc sur la meme valeur,
      // ce n'est pas un oubli de ce module mais une limite reelle du schema actuel.
      dateDepartPrevue: location?.['Date début'] || '',
      dateDepartEffective: location?.['Date début'] || '',
      dateRetourPrevue: location?.['Date fin prévue'] || '',
      dateRetourEffective: location?.['Date retour effective'] || '',
      dureeJours: location?.['Durée (jours)'] ?? '',
      // « Contrôlé par (départ) » est celui qui a valide l'etat de l'appareil au retour
      // de la location PRECEDENTE (voir le commentaire de la fonction) ; « (retour) »
      // n'a de sens que si CET enregistrement est bien lui-meme un retour.
      controleParDepart: depart ? (depart['Contrôlé par'] || '') : '',
      controleParRetour: record['Sens'] !== 'Aller' ? (record['Contrôlé par'] || '') : '',
      depart: depart ? depuisEnregistrement(depart, {}) : undefined,
    };
  }

  /* {{liste_dommages_barème}} de MAIL 9 : les lignes du bareme cochees au retour, lues dans
   * le meme JSON « Réponses » que depuisEnregistrement(). Chaine vide sans etat des lieux
   * ou sans ligne cochee : a l'appelant de dire ce qu'il affiche a la place. */
  function listeDommages(record) {
    let reponses = {};
    try { reponses = JSON.parse((record && record['Réponses']) || '{}'); } catch { reponses = {}; }
    return ((reponses.retenue && reponses.retenue.lignes) || [])
      .map(id => BAREME.find(b => b.id === id)).filter(Boolean)
      .map(b => `${b.libelle} (${b.montant} €)`).join(', ');
  }

  return {
    PREPARATION, RETOUR, BAREME, COMMENTAIRE, sections, points, blocs, fiche, depuisEnregistrement,
    listeDommages,
    LIBELLE_ETAT, OK, ATTENTE, MARQUE_FICHE,
  };
}));
