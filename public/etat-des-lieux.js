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

  /* ---- Etat des lieux ALLER (etape 4, preparation du carton) ----
   *
   * Ces neuf points existaient en dur dans la chronologie de public/app.js, en simple
   * texte d'affichage. Ils vivent ici pour que la future saisie et le PDF partent de la
   * meme liste que la chronologie.
   *
   * Note sur le 5e point : « État des lieux papier ajouté » decrit le process ACTUEL,
   * qui glisse la fiche papier Fiche_Etat_Lieux_Exoboost_V11.pdf dans le carton. Le jour
   * ou l'etat des lieux numerique le remplace, ce libelle change de sens. Il n'est pas
   * modifie ici de notre propre chef : c'est une decision de Lukas, pas une correction. */
  const ALLER = {
    id: 'aller',
    titre: 'État des lieux aller · préparation du carton',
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
    const q = questionnaire || (etat.sens === 'aller' ? ALLER : RETOUR);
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
        // Precision et photo ne sortent que sur un point SIGNALE. Un operateur qui coche
        // « Manquant » puis se ravise et repasse le point a OK laisserait sinon un
        // « Manquant » dans un document qui peut servir a retenir une caution.
        const signale = valeur === 'signale';
        const suite = [p.libelle,
          signale ? etat.precisions?.[cle] : '',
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
      for (const vue of s.photos || []) out.push(['cle', vue, etat.photos?.[vue] || 'photo manquante']);
      if (etat.horodatages?.[s.id]) out.push(['cle', 'Validé le', etat.horodatages[s.id]]);
    }

    if (q.conclusion) {
      out.push(['section', q.conclusion.libelle]);
      out.push(['ligne', etat.conclusion || '(non renseignée)']);
    }
    // La retenue n'apparait que si elle existe : une section « Retenue : 0 € » sur un
    // retour sans dommage inquiete un client pour rien.
    if (etat.retenue?.total) {
      out.push(['section', 'Retenue sur caution']);
      for (const id of etat.retenue.lignes || []) {
        const b = BAREME.find(x => x.id === id);
        if (b) out.push(['cle', `${b.montant} €`, b.libelle]);
      }
      out.push(['cle', 'Total proposé', `${etat.retenue.total} €`]);
    }
    return out;
  }

  return { ALLER, RETOUR, BAREME, sections, points, blocs, LIBELLE_ETAT, OK, ATTENTE };
}));
