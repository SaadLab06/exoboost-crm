/* Saisie sequentielle d'un etat des lieux : preparation du carton (etape 4) et controle
 * au retour (etape 10).
 *
 * Ce fichier ne definit AUCUN point de controle. Le questionnaire vient de
 * etat-des-lieux.js (PREPARATION, RETOUR), qui reste la seule definition, partagee avec
 * le rendu PDF. Ici on ne fait que naviguer, valider et enregistrer : c'est ce qui
 * garantit qu'un PDF ne peut pas afficher une section que l'operateur n'a jamais vue.
 *
 * Ce que la saisie produit est exactement l'objet documente au-dessus de blocs() dans
 * etat-des-lieux.js. C'est le contrat entre le formulaire et le document.
 *
 * Photos : des LIENS, pas des fichiers. Le CRM ne stocke aucun media, meme choix que le
 * registre des incidents (« Lien photos (groupe Signal) »). L'operateur colle l'URL.
 *
 * Enregistrement : la fiche Airtable est creee des le depart en « Brouillon », puis
 * re-ecrite a chaque section validee. Une saisie interrompue survit donc au navigateur
 * ferme, et surtout un brouillon ne sera jamais repris comme « dernier etat valide » du
 * numero de serie au controle suivant (c'est la raison d'etre de la colonne Statut).
 *
 * L'interface se construit en DOM, jamais par innerHTML : elle affiche des libelles
 * Airtable, un nom de technicien et des commentaires libres, c'est-a-dire du texte saisi
 * a la main. textContent et setAttribute echappent par construction, une concatenation
 * de chaines non.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./etat-des-lieux.js'));
  else root.EdlForm = factory(root.EtatDesLieux);
}(typeof self !== 'undefined' ? self : this, function (EDL) {
  'use strict';

  const cle = (sectionId, pointId) => `${sectionId}.${pointId}`;

  /* Un etat vide. Les points ne sont volontairement PAS pre-remplis : un point absent
   * vaut son defaut, regle deja posee par blocs() et par fiche(). Les reponses aux
   * questions le sont, elles, parce que le document leur donne un defaut explicite. */
  function etatInitial(questionnaire, contexte) {
    const reponses = {};
    for (const s of EDL.sections(questionnaire, contexte)) {
      if (s.question && s.question.defaut) reponses[s.question.id] = s.question.defaut;
    }
    return {
      points: {}, saisies: {}, precisions: {}, commentaires: {},
      reponses, photos: {}, horodatages: {},
    };
  }

  /* Ce qui manque pour valider une section. Rend des messages ; tableau vide = on avance.
   * Les trois regles viennent du questionnaire du 30/08 :
   *   - un point passe a « À signaler » exige une photo,
   *   - dans une section qui porte `precision`, il exige aussi ce choix (le bareme ne
   *     facture pas pareil un accessoire manquant et un accessoire endommage),
   *   - la section photos exige les onze prises de vue, sans exception.
   * Un point laisse a « À valider » ne bloque pas : nettoyage_fait se coche apres le
   * controle, l'exiger ici ferait signer un nettoyage qui n'a pas eu lieu. */
  function manquePourValider(section, etat) {
    const manques = [];
    for (const p of section.points || []) {
      const k = cle(section.id, p.id);
      if ((etat.points || {})[k] !== 'signale') continue;
      if (!(etat.photos || {})[k]) manques.push(`Photo obligatoire : ${p.libelle}`);
      if (section.precision && !(etat.precisions || {})[k]) manques.push(`Précision attendue : ${p.libelle}`);
    }
    for (const nom of section.photos || []) {
      if (!(etat.photos || {})[nom]) manques.push(`Photo manquante : ${nom}`);
    }
    return manques;
  }

  /* Ou reprendre la serie de prises de vue d'une section. Les onze photos se prennent
   * « une par ecran » (etat-des-lieux.js), donc il faut savoir sur laquelle atterrir :
   * la premiere qui manque, sinon la derniere. Une seule regle pour les trois cas :
   * entree dans la section, retour par « Précédent », et reprise d'un brouillon
   * interrompu au milieu de la serie. */
  function photoDepart(section, etat) {
    const photos = (section || {}).photos || [];
    if (!photos.length) return 0;
    const manquante = photos.findIndex(nom => !(etat.photos || {})[nom]);
    return manquante === -1 ? photos.length - 1 : manquante;
  }

  const pointsSignales = (etat) =>
    Object.keys(etat.points || {}).filter(k => etat.points[k] === 'signale');

  /* Total PROPOSE par le bareme. Le document dit noir sur blanc que l'operateur peut le
   * modifier : le montant saisi a la main part dans « Retenue validée », celui-ci ne
   * bouge pas. Ecraser la proposition rendrait la retenue indefendable apres coup. */
  const retenueProposee = (lignes) => (lignes || [])
    .reduce((t, id) => t + ((EDL.BAREME.find(b => b.id === id) || {}).montant || 0), 0);

  /* « EDL-2026-014-R ». Le prefixe LOC- de la reference de location saute : le garder
   * donnerait « EDL-LOC-2026-014-R », lisible mais bruyant sur une colonne principale. */
  const reference = (refLocation, sens) =>
    `EDL-${String(refLocation || '').replace(/^LOC-/, '') || 'SANS-REF'}-${sens === 'aller' ? 'A' : 'R'}`;

  /* L'etat vers les colonnes Airtable. Les colonnes servent au filtrage et aux requetes
   * (reprise de l'etat precedent, pipeline) ; le detail point par point reste dans le
   * JSON `Réponses`. Les deux doivent rester d'accord, d'ou une seule fonction ici. */
  function champsAirtable(etat, meta) {
    const champs = {
      'Référence': meta.reference || reference(meta.refLocation, etat.sens),
      'Sens': etat.sens === 'aller' ? 'Aller' : 'Retour',
      'Statut': meta.statut || 'Brouillon',
      'N° de série': etat.serie || '',
      'Contrôlé par': etat.controleur || '',
      'Modèle': etat.modele || '',
      'Motorisé': etat.motorise !== false,
      'Réponses': JSON.stringify({
        points: etat.points || {}, saisies: etat.saisies || {},
        precisions: etat.precisions || {}, commentaires: etat.commentaires || {},
        reponses: etat.reponses || {}, photos: etat.photos || {},
        horodatages: etat.horodatages || {}, retenue: etat.retenue,
      }),
    };
    if (etat.date) champs['Date du contrôle'] = etat.date;
    if (meta.locationId) champs['Location'] = [meta.locationId];
    if (meta.machineId) champs['Machine'] = [meta.machineId];
    const niveau = (etat.saisies || {}).niveau_batterie;
    if (niveau != null && niveau !== '') champs['Niveau batterie'] = Number(niveau);
    if (etat.conclusion) champs['Conclusion'] = etat.conclusion;
    if (etat.sens !== 'aller') champs['Nouveau dommage'] = (etat.reponses || {}).nouveau_dommage === 'Oui';
    if (etat.retenue && etat.retenue.total != null) champs['Retenue proposée'] = etat.retenue.total;
    if (etat.retenueValidee != null && etat.retenueValidee !== '') {
      champs['Retenue validée'] = Number(etat.retenueValidee);
    }
    return champs;
  }

  /* Relit un `Réponses` enregistre pour reprendre un brouillon la ou il s'est arrete.
   * Un JSON casse ne doit pas empecher de rouvrir la saisie : on repart d'un etat vide
   * plutot que de planter sur une fiche qu'on ne pourrait alors plus jamais ouvrir. */
  function reprendre(record, questionnaire, contexte) {
    const base = etatInitial(questionnaire, contexte);
    let json = {};
    try { json = JSON.parse(record['Réponses'] || '{}'); } catch (e) { json = {}; }
    return {
      ...base,
      ...json,
      reponses: { ...base.reponses, ...(json.reponses || {}) },
      serie: record['N° de série'] || '',
      modele: record['Modèle'] || '',
      controleur: record['Contrôlé par'] || '',
      motorise: record['Motorisé'] !== false,
      sens: record['Sens'] === 'Aller' ? 'aller' : 'retour',
      conclusion: record['Conclusion'] || '',
    };
  }

  // ---------------------------------------------------------------- rendu (navigateur)

  /* Fabrique d'elements. `texte` passe par textContent et les attributs par setAttribute :
   * tout ce qui vient d'Airtable ou du clavier de l'operateur est donc inerte, sans
   * fonction d'echappement a se rappeler d'appeler au bon endroit. */
  function h(tag, attrs, ...enfants) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'texte') el.textContent = v;
      else if (k === 'valeur') el.value = v;
      else if (k === 'coche') el.checked = !!v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of enfants.flat()) {
      if (c == null || c === false) continue;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
  }

  const champ = (libelle, controle, note) =>
    h('div', { class: 'field' },
      h('label', {}, libelle, note ? h('span', { class: 'mut', texte: ` ${note}` }) : null),
      controle);

  /* Ouvre le parcours. `opts` :
   *   { loc, machine, sens, api, upload, dejaEnCours, onFini }
   * `api` est passe par app.js plutot que d'appeler fetch ici : c'est lui qui sait
   * rediriger vers la page de connexion sur un 401. `upload` est le meme genre de
   * fonction, dediee a l'envoi d'une photo (voir champPhoto ci-dessous). */
  function ouvrir(opts) {
    const sens = opts.sens === 'aller' ? 'aller' : 'retour';
    const questionnaire = sens === 'aller' ? EDL.PREPARATION : EDL.RETOUR;
    const loc = opts.loc || {};
    const machine = opts.machine || null;
    const api = opts.api;
    const upload = opts.upload;

    /* Un champ photo = le lien (modifiable a la main, colle depuis Signal/Drive comme
     * avant) + deux boutons qui automatisent ce collage. « Prendre la photo » (Lukas,
     * 12/09 : « comme les applications : un bouton prendre photo, l'utilisateur prend la
     * photo directement dans le crm ») porte l'attribut capture : le telephone ouvre
     * l'appareil photo arriere, pas la galerie, et rend le cliche a la page, qui l'envoie
     * a Drive sans que l'operateur ait rien a coller. « Importer » garde l'ancien
     * selecteur de fichiers, pour une photo deja prise et pour un poste fixe (capture y
     * est ignore par le navigateur, qui retombe sur le selecteur : rien a detecter
     * nous-memes). Les trois chemins ecrivent le MEME champ, etat.photos[cle] :
     * blocs()/fiche() continuent de lire une simple URL.
     *
     * L'apercu vient du fichier local (URL.createObjectURL) et non de l'URL rendue :
     * Drive repond un webViewLink, c'est-a-dire une page de visionneuse, qui ne s'affiche
     * pas dans une balise img. Il disparait donc au changement d'ecran, la ou le lien,
     * lui, reste. */
    function champPhoto(cle, libelle, note) {
      const zone = h('div', { class: 'edl-photo' });
      const lien = h('input', {
        type: 'url', valeur: etat.photos[cle] || '', placeholder: 'https://…',
        oninput: (e) => { etat.photos[cle] = e.target.value.trim(); },
      });
      const statut = h('span', {
        class: 'mut edl-photo-statut',
        texte: etat.photos[cle] ? 'Photo déjà enregistrée.' : '',
      });
      const apercu = h('img', { class: 'edl-photo-apercu', alt: '' });
      apercu.hidden = true;

      const prendre = h('button', { type: 'button', class: 'btn primary', texte: 'Prendre la photo' });
      const importer = h('button', { type: 'button', class: 'btn', texte: 'Importer' });
      const appareil = h('input', {
        type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none',
      });
      const galerie = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });

      async function envoyer(input) {
        const f = input.files[0];
        input.value = '';
        if (!f || !upload) return;
        prendre.disabled = true;
        importer.disabled = true;
        statut.textContent = 'Envoi…';
        const local = URL.createObjectURL(f);
        apercu.src = local;
        apercu.hidden = false;
        try {
          const url = await upload(f);
          etat.photos[cle] = url;
          lien.value = url;
          statut.textContent = 'Photo enregistrée.';
        } catch (e) {
          apercu.hidden = true;
          URL.revokeObjectURL(local);
          statut.textContent = `Échec : ${e.message}`;
        } finally {
          prendre.disabled = false;
          importer.disabled = false;
        }
      }

      prendre.addEventListener('click', () => appareil.click());
      importer.addEventListener('click', () => galerie.click());
      appareil.addEventListener('change', () => envoyer(appareil));
      galerie.addEventListener('change', () => envoyer(galerie));

      zone.append(
        h('div', { class: 'edl-photo-bouton' }, prendre, importer, statut),
        appareil, galerie, apercu, lien);
      return champ(libelle, zone, note);
    }

    const meta = {
      refLocation: loc['Référence'] || '',
      locationId: loc.id,
      machineId: machine ? machine.id : null,
      recordId: opts.dejaEnCours ? opts.dejaEnCours.id : null,
    };
    meta.reference = reference(meta.refLocation, sens);

    const motoriseDefaut = !(machine && machine['Motorisé'] === false);

    let etat;
    if (opts.dejaEnCours) {
      etat = reprendre(opts.dejaEnCours, questionnaire, { motorise: motoriseDefaut, sens });
    } else {
      etat = etatInitial(questionnaire, { motorise: motoriseDefaut, sens });
      etat.sens = sens;
      etat.serie = (machine && machine['N° série']) || '';
      etat.modele = (machine && machine['Modèle']) || loc['Modèle commandé'] || '';
      etat.controleur = '';
      etat.motorise = motoriseDefaut;
    }

    const sectionsVisibles = () => EDL.sections(questionnaire, { motorise: etat.motorise !== false, sens });
    let etape = 0; // 0 = intro, 1..n = sections, n+1 = conclusion
    let photoIndex = 0; // prise de vue en cours dans une section a photos
    let message = '';
    let termine = false;

    const backdrop = h('div', { class: 'edl-backdrop' });
    const panneau = h('section', { class: 'edl', role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
    document.body.appendChild(backdrop);
    document.body.appendChild(panneau);

    const fermer = () => {
      backdrop.remove();
      panneau.remove();
      document.removeEventListener('keydown', surEchap);
      if (opts.onFini) opts.onFini(meta.recordId);
    };
    const surEchap = (e) => { if (e.key === 'Escape') fermer(); };
    document.addEventListener('keydown', surEchap);

    async function sauver(statut) {
      if (!api) return null;
      const champs = champsAirtable(etat, { ...meta, statut });
      message = 'Enregistrement…';
      rendre();
      try {
        const rec = meta.recordId
          ? await api(`/api/records/EDL/${meta.recordId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: champs }),
          })
          : await api('/api/records/EDL', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: champs }),
          });
        meta.recordId = rec.id;
        message = `Enregistré · ${statut}`;
        return rec;
      } catch (e) {
        message = `Échec de l'enregistrement : ${e.message}`;
        throw e;
      } finally {
        rendre();
      }
    }

    // ---- ecrans

    function ecranIntro() {
      return h('div', { class: 'edl-card' },
        h('h3', { texte: questionnaire.titre }),
        h('div', { class: 'field-grid' },
          champ('Location', h('input', { type: 'text', valeur: meta.refLocation || '(sans référence)', readonly: true })),
          champ('N° de série', h('input', {
            type: 'text', valeur: etat.serie,
            oninput: (e) => { etat.serie = e.target.value; },
          })),
          champ('Modèle', h('input', {
            type: 'text', valeur: etat.modele,
            oninput: (e) => { etat.modele = e.target.value; },
          })),
          champ('Contrôlé par', h('input', {
            type: 'text', valeur: etat.controleur, placeholder: 'Nom du technicien',
            oninput: (e) => { etat.controleur = e.target.value; },
          }))),
        h('label', { class: 'check-label', style: 'margin-top:10px' },
          h('input', {
            type: 'checkbox', coche: etat.motorise !== false,
            onchange: (e) => { etat.motorise = e.target.checked; rendre(); },
          }),
          ' Modèle motorisé ',
          h('span', { class: 'mut', texte: '(affiche la section batterie)' })));
    }

    function ligneMotif(q, r) {
      const coches = etat.reponses[`${q.id}_raisons`] || [];
      return h('label', { class: 'check-label' },
        h('input', {
          type: 'checkbox', coche: coches.includes(r),
          onchange: (e) => {
            const liste = new Set(etat.reponses[`${q.id}_raisons`] || []);
            if (e.target.checked) liste.add(r); else liste.delete(r);
            etat.reponses[`${q.id}_raisons`] = [...liste];
          },
        }), ` ${r}`);
    }

    function boutonEtat(k, valeur, libelle, actif, classe) {
      return h('button', {
        type: 'button',
        class: `edl-etat${classe ? ` ${classe}` : ''}${actif ? ' on' : ''}`,
        texte: libelle,
        onclick: () => { etat.points[k] = valeur; rendre(); },
      });
    }

    function blocPoint(section, p) {
      const k = cle(section.id, p.id);
      const val = etat.points[k] || p.defaut;
      const signale = val === 'signale';
      const detail = signale
        ? h('div', { class: 'edl-signale' },
          champPhoto(k, 'Photo', 'obligatoire'),
          section.precision
            ? champ('Précision', h('div', { class: 'edl-choix' },
              section.precision.map(c => h('label', { class: 'check-label' },
                h('input', {
                  type: 'radio', name: `prec-${k}`, coche: etat.precisions[k] === c,
                  onchange: () => { etat.precisions[k] = c; },
                }), ` ${c}`))), 'obligatoire')
            : null,
          champ(EDL.COMMENTAIRE.libelle, h('input', {
            type: 'text', valeur: etat.commentaires[k] || '',
            placeholder: 'Ce texte apparaît en Observations sur la fiche',
            oninput: (e) => { etat.commentaires[k] = e.target.value; },
          }), 'facultatif'))
        : null;

      return h('div', { class: `edl-point${signale ? ' sig' : ''}` },
        h('div', { class: 'edl-point-haut' },
          h('span', { class: 'edl-point-lib', texte: p.libelle }),
          h('span', { class: 'edl-etats' },
            boutonEtat(k, EDL.OK, 'OK', val === EDL.OK),
            boutonEtat(k, 'signale', 'À signaler', signale, 'rouge'),
            p.defaut === EDL.ATTENTE ? boutonEtat(k, EDL.ATTENTE, 'À valider', val === EDL.ATTENTE) : null)),
        detail);
    }

    function ecranSection(section) {
      const q = section.question;
      const rep = q ? (etat.reponses[q.id] || q.defaut) : null;
      return h('div', { class: 'edl-card' },
        h('h3', { texte: section.titre }),
        (section.points || []).map(p => blocPoint(section, p)),
        section.saisie
          ? h('div', { style: 'max-width:260px;margin-top:12px' },
            champ(`${section.saisie.libelle} (${section.saisie.unite})`, h('input', {
              type: 'number', min: section.saisie.min, max: section.saisie.max,
              valeur: etat.saisies[section.saisie.id] ?? '',
              oninput: (e) => { etat.saisies[section.saisie.id] = e.target.value; },
            })))
          : null,
        (section.photos || []).length
          ? h('p', {
            class: 'edl-note',
            texte: "Les onze prises de vue sont obligatoires : elles deviennent l'état de référence "
              + 'du prochain contrôle de ce numéro de série.',
          })
          : null,
        (section.photos || []).length
          /* Une seule prise de vue affichee a la fois, pas les onze en grille : l'operateur
           * a les mains prises et suit une consigne a l'ecran, il ne choisit pas dans une
           * liste. Le compteur dit ou il en est, « Photo suivante » (voir avancer())
           * enchaine la suivante. */
          ? (() => {
            const total = section.photos.length;
            const i = Math.min(Math.max(photoIndex, 0), total - 1);
            const faites = section.photos.filter(nom => etat.photos[nom]).length;
            return h('div', { class: 'edl-photo-serie' },
              h('div', { class: 'edl-photo-compteur' },
                h('strong', { texte: `Prise de vue ${i + 1} / ${total}` }),
                h('span', { class: 'mut', texte: ` · ${faites} enregistrée${faites > 1 ? 's' : ''}` })),
              champPhoto(section.photos[i], section.photos[i]));
          })()
          : null,
        q
          ? h('div', { class: 'edl-question' },
            h('div', { class: 'edl-question-lib', texte: q.libelle }),
            h('div', { class: 'edl-choix' }, q.options.map(o => h('label', { class: 'check-label' },
              h('input', {
                type: 'radio', name: `q-${q.id}`, coche: rep === o,
                onchange: () => { etat.reponses[q.id] = o; rendre(); },
              }), ` ${o}`))),
            q.siNon && rep === 'Non'
              ? h('div', { class: 'edl-sinon' },
                h('div', { class: 'cell-sub', texte: 'Motifs' }),
                q.siNon.map(r => ligneMotif(q, r)))
              : null)
          : null);
    }

    function ecranConclusion() {
      const signales = pointsSignales(etat);
      const montrerBareme = signales.length > 0 || etat.reponses.nouveau_dommage === 'Oui';
      const lignes = (etat.retenue && etat.retenue.lignes) || [];
      const total = retenueProposee(lignes);

      const carteConclusion = h('div', { class: 'edl-card' },
        h('h3', { texte: 'Conclusion du contrôle' }),
        h('div', { class: 'edl-choix col' }, questionnaire.conclusion.options.map(o =>
          h('label', { class: 'check-label' },
            h('input', {
              type: 'radio', name: 'conclusion', coche: etat.conclusion === o,
              onchange: () => { etat.conclusion = o; },
            }), ` ${o}`))),
        h('p', {
          class: 'edl-note',
          texte: signales.length
            ? `${signales.length} point(s) signalé(s) pendant ce contrôle.`
            : 'Aucun point signalé pendant ce contrôle.',
        }));

      if (!montrerBareme) return [carteConclusion];

      const carteBareme = h('div', { class: 'edl-card' },
        h('h3', {}, 'Retenue sur caution ', h('span', { class: 'mut', texte: "barème de l'article 12" })),
        h('div', { class: 'edl-choix col' }, EDL.BAREME.map(b => h('label', { class: 'check-label' },
          h('input', {
            type: 'checkbox', coche: lignes.includes(b.id),
            onchange: (e) => {
              const liste = new Set(((etat.retenue || {}).lignes) || []);
              if (e.target.checked) liste.add(b.id); else liste.delete(b.id);
              const l = [...liste];
              etat.retenue = { lignes: l, total: retenueProposee(l) };
              rendre();
            },
          }), ` ${b.libelle} `, h('strong', { texte: `${b.montant} €` })))),
        h('div', { class: 'edl-total' }, 'Total proposé par le barème : ', h('strong', { texte: `${total} €` })),
        h('div', { style: 'max-width:280px' },
          champ('Montant réellement retenu', h('input', {
            type: 'number', step: '0.01', valeur: etat.retenueValidee ?? '',
            placeholder: 'vide = proposition acceptée',
            oninput: (e) => { etat.retenueValidee = e.target.value; },
          }), 'si différent')),
        h('p', {
          class: 'edl-note',
          texte: "Le montant proposé n'est jamais écrasé : ce qui est saisi ici part dans "
            + '« Retenue validée », et c\'est ce montant-là qui prime dans les mails de clôture.',
        }));

      return [carteConclusion, carteBareme];
    }

    function ecranFin() {
      const msgPdf = h('div', { class: 'cell-sub' });
      return h('div', { class: 'edl-card' },
        h('h3', { texte: 'État des lieux terminé' }),
        h('p', {
          class: 'edl-note',
          texte: 'Données enregistrées. Vous pouvez fermer la fenêtre.',
        }),
        h('p', {
          class: 'edl-note',
          texte: "La fiche est validée dans Airtable. Elle servira d'état de référence « AU DÉPART » "
            + 'au prochain contrôle de ce numéro de série.',
        }),
        h('div', { class: 'sms-actions' }, h('button', {
          class: 'btn primary', texte: 'Générer le PDF de la fiche',
          onclick: async () => {
            msgPdf.textContent = 'Génération…';
            try {
              await api(`/api/etat-des-lieux/${meta.recordId}/generer-pdf`, { method: 'POST' });
              msgPdf.textContent = 'PDF généré et attaché à la fiche Airtable.';
            } catch (e) { msgPdf.textContent = `Échec : ${e.message}`; }
          },
        })),
        msgPdf);
    }

    function rendre() {
      const sections = sectionsVisibles();
      const aConclusion = !!questionnaire.conclusion;
      const derniere = sections.length + (aConclusion ? 1 : 0);

      let corps;
      let titreEtape;
      if (termine) { corps = [ecranFin()]; titreEtape = 'Terminé'; }
      else if (etape === 0) { corps = [ecranIntro()]; titreEtape = 'Avant de commencer'; }
      else if (etape <= sections.length) {
        corps = [ecranSection(sections[etape - 1])];
        titreEtape = `Section ${etape}/${sections.length}`;
      } else { corps = ecranConclusion(); titreEtape = 'Conclusion'; }

      const sectionCourante = etape >= 1 && etape <= sections.length ? sections[etape - 1] : null;
      const photosSection = (sectionCourante || {}).photos || [];
      const encorePhoto = photoIndex < photosSection.length - 1;

      const libelleSuivant = termine ? null
        : etape === 0 ? 'Commencer'
          : encorePhoto ? 'Photo suivante'
            : etape < derniere ? 'Valider la section'
              : 'Terminer et enregistrer';

      panneau.replaceChildren(
        h('header', { class: 'edl-head' },
          h('div', {},
            h('strong', { texte: questionnaire.titre }),
            h('span', {
              class: 'edl-sub',
              texte: (meta.refLocation || 'sans référence') + (etat.serie ? ` · ${etat.serie}` : ''),
            })),
          h('div', { class: 'edl-etape mono', texte: titreEtape }),
          h('button', { class: 'btn ghost', texte: 'Fermer', onclick: fermer })),
        h('div', { class: 'edl-body' }, corps),
        h('footer', { class: 'edl-foot' },
          h('button', {
            class: 'btn ghost', texte: 'Précédent',
            disabled: etape === 0 || termine,
            /* Reculer d'une prise de vue avant de reculer d'une section : sortir des
             * photos parce qu'on veut refaire la precedente ferait tout reprendre. */
            onclick: () => {
              if (etape === 0 || termine) return;
              if (photoIndex > 0 && (sectionCourante || {}).photos) photoIndex--;
              else { etape--; photoIndex = photoDepart(sections[etape - 1], etat); }
              message = '';
              rendre();
            },
          }),
          h('span', { class: 'edl-msg', texte: message }),
          libelleSuivant ? h('button', { class: 'btn primary', texte: libelleSuivant, onclick: avancer }) : null));
    }

    async function avancer() {
      const sections = sectionsVisibles();
      const aConclusion = !!questionnaire.conclusion;
      const derniere = sections.length + (aConclusion ? 1 : 0);

      if (etape === 0) {
        if (!etat.controleur) { message = 'Renseigne « Contrôlé par » avant de commencer.'; rendre(); return; }
        etat.date = new Date().toISOString();
        try { await sauver('Brouillon'); } catch (e) { return; }
        etape = 1; photoIndex = photoDepart(sections[0], etat); message = ''; rendre();
        return;
      }

      if (etape <= sections.length) {
        const section = sections[etape - 1];

        /* Serie de prises de vue : chaque photo est une etape a part entiere. On exige
         * celle qui est a l'ecran puis on passe a la suivante, sans enregistrer entre
         * deux (la photo est deja sur Drive, seul son lien attend la fin de section).
         * manquePourValider() reste le garde-fou final, y compris pour des liens colles
         * a la main sans passer par ce parcours. */
        const photos = section.photos || [];
        if (photoIndex < photos.length - 1) {
          if (!etat.photos[photos[photoIndex]]) {
            message = `Photo manquante : ${photos[photoIndex]}`;
            rendre();
            return;
          }
          photoIndex++; message = ''; rendre();
          return;
        }

        const manques = manquePourValider(section, etat);
        if (manques.length) { message = manques.join(' · '); rendre(); return; }
        etat.horodatages[section.id] = new Date().toISOString();
        try { await sauver('Brouillon'); } catch (e) { return; }
        etape++; photoIndex = photoDepart(sections[etape - 1], etat); message = ''; rendre();
        return;
      }

      if (etape === derniere) {
        if (aConclusion && !etat.conclusion) { message = 'Choisis une conclusion.'; rendre(); return; }
        try { await sauver('Validé'); } catch (e) { return; }
        termine = true; rendre();
      }
    }

    rendre();
    panneau.focus();
    return { fermer };
  }

  return {
    ouvrir, etatInitial, manquePourValider, pointsSignales, photoDepart,
    retenueProposee, reference, champsAirtable, reprendre,
  };
}));
