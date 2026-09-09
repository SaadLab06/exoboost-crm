/* Generateur de PDF texte, ecrit a la main.
 *
 * Pourquoi pas une bibliotheque : le projet n'a que `express` et `dotenv`. Les documents
 * que le CRM doit produire (etat des lieux, contrat, facture) sont du texte mis en page,
 * pas de la typographie. Un PDF texte est un format simple et fige depuis 1993 ; tirer
 * une dependance de plusieurs Mo dans l'image Docker pour tracer des lignes de texte
 * couterait plus cher a maintenir que ces deux cents lignes.
 *
 * Le piege reel de ce format n'est pas la structure, c'est l'encodage. Une chaine PDF est
 * une suite d'OCTETS, pas de l'UTF-8 : « é » ecrit tel quel donne deux caracteres parasites
 * dans le document final. D'ou WinAnsiEncoding sur les polices et l'echappement octal
 * `\351` cote texte. Consequence pratique : tout le fichier reste de l'ASCII pur, donc
 * `chaine.length` vaut le nombre d'octets, et c'est ce qui rend la table xref juste sans
 * aucun calcul sur des Buffer.
 *
 * Verifie par test-pdf.js, qui relit les PDF produits avec pdftotext : un PDF qui s'ouvre
 * n'est pas un PDF qui se lit.
 */
'use strict';

// A4 en points typographiques (72 par pouce). Marge de 2 cm.
const PAGE = { l: 595, h: 842 };
const MARGE = 56;
const LARGEUR = PAGE.l - 2 * MARGE;
const COL_CLE = 150; // largeur de la colonne de gauche des lignes « cle : valeur »
// Trois colonnes (point de controle / valeur A / valeur B), pour les fiches qui
// confrontent deux etats sur une meme ligne (depart / retour). Colonne de gauche plus
// large : les libelles de points de controle sont des phrases, les etats sont courts.
const COL3_LABEL = 230;
const COL3_VAL = (LARGEUR - COL3_LABEL) / 2;

/* Largeurs des glyphes Helvetica, en millemes de la taille de police. Table AFM d'Adobe
 * pour les codes 32 a 126, recopiee telle quelle. C'est de la donnee, pas une estimation :
 * sans elle le retour a la ligne est approximatif et le texte deborde de la page. */
const W_NORMAL = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const W_GRAS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/* Les caracteres au-dela de l'ASCII, ramenes a une lettre de base pour la mesure. Dans
 * les polices standard PostScript un « é » avance exactement comme un « e » : ce repli
 * est exact, pas une approximation, sauf pour les quelques ligatures signalees plus bas. */
const REPLI = {};
{
  const hauts = 'ÀÁÂÃÄÅÇÈÉÊË'
    + 'ÌÍÎÏÐÑÒÓÔÕÖØ'
    + 'ÙÚÛÜÝÞß'
    + 'àáâãäåçèéêë'
    + 'ìíîïðñòóôõöø'
    + 'ùúûüýþÿ'
    + '×÷ ';
  const bases = 'AAAAAACEEEE'
    + 'IIIIDNOOOOOO'
    + 'UUUUYPT'
    + 'aaaaaaceeee'
    + 'iiiidnooooo'
    + 'uuuuypy'
    + '++ ';
  for (let i = 0; i < hauts.length; i++) REPLI[hauts[i]] = bases[i];
  // Ligatures et signes sans equivalent ASCII : mesure approchee a quelques unites pres,
  // sans consequence sur un retour a la ligne qui garde une marge de securite.
  Object.assign(REPLI, {
    'Æ': 'W', 'æ': '%', 'Œ': 'W', 'œ': 'm', // AE ae OE oe
    '°': ')', '«': 'n', '»': 'n', '€': '0', // degre guillemets euro
    '’': "'", '‘': "'", '“': '"', '”': '"',
    '–': '0', '…': 'M', '•': '*',
  });
}

/* Vers WinAnsi (cp1252). Au-dela de latin-1, seuls ces caracteres existent dans la
 * police ; les modeles de messages et les textes du questionnaire melangent apostrophes
 * droites et typographiques, celle-ci doit passer. Tout le reste devient « ? » plutot
 * qu'un octet arbitraire : un point d'interrogation se voit et se corrige. */
const WINANSI = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85,
  '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8A,
  '‹': 0x8B, 'Œ': 0x8C, 'Ž': 0x8E, '‘': 0x91, '’': 0x92,
  '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B, 'œ': 0x9C,
  'ž': 0x9E, 'Ÿ': 0x9F,
};

/* Couleurs. #307CF9 est le bleu de marque Exoboost (deja utilise sur le site et les
 * mails, voir memoire projet « typographie et coherence des couleurs ») ; le reprendre
 * ici, c'est le seul choix qui ne demandait pas d'inventer une nouvelle teinte. */
const hexRGB = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const BLEU = hexRGB('#307CF9');
const BLEU_CLAIR = hexRGB('#EAF1FE');
const GRIS_TRAIT = hexRGB('#B0B0B0');
const GRIS_ENTETE = hexRGB('#F0F0F0');
const NOIR = [0, 0, 0];
const BLANC = [1, 1, 1];

const indice = (ch) => {
  const c = (REPLI[ch] || ch).charCodeAt(0);
  return c >= 32 && c <= 126 ? c - 32 : 'n'.charCodeAt(0) - 32;
};

/* Largeur d'un texte, en points, pour une taille donnee. */
function largeur(texte, taille, gras) {
  const W = gras ? W_GRAS : W_NORMAL;
  let total = 0;
  for (const ch of texte) total += W[indice(ch)];
  return (total * taille) / 1000;
}

/* Une chaine litterale PDF. Les octets au-dela de l'ASCII partent en echappement octal :
 * le fichier entier reste ASCII, donc son nombre de caracteres EST son nombre d'octets,
 * ce dont depend la table xref. */
function litteral(texte) {
  let out = '(';
  for (const ch of texte) {
    if (ch === '\\' || ch === '(' || ch === ')') { out += '\\' + ch; continue; }
    const c = ch.charCodeAt(0);
    const b = c < 128 ? c : (WINANSI[ch] !== undefined ? WINANSI[ch] : (c <= 0xFF ? c : 0x3F));
    // String.fromCharCode(b) et pas `ch` : pour un caractere hors WinAnsi, b vaut deja
    // le « ? » de remplacement, et reecrire `ch` le laisserait passer intact.
    out += b < 128 ? String.fromCharCode(b) : '\\' + b.toString(8).padStart(3, '0');
  }
  return out + ')';
}

/* Decoupe un texte pour qu'il tienne dans une largeur. Les sauts de ligne explicites
 * sont respectes. Un mot plus large que la colonne n'est pas coupe : il deborde, ce qui
 * se voit, plutot que de disparaitre en silence. */
function couper(texte, max, taille, gras) {
  const lignes = [];
  for (const para of String(texte).split('\n')) {
    let courante = '';
    for (const mot of para.split(/ +/)) {
      const essai = courante ? courante + ' ' + mot : mot;
      if (courante && largeur(essai, taille, gras) > max) { lignes.push(courante); courante = mot; }
      else courante = essai;
    }
    lignes.push(courante);
  }
  return lignes;
}

/* Styles des blocs. Un bloc = un type et son texte ; le PDF ne connait rien du metier.
 *   ['titre', t]        titre du document, centre
 *   ['section', t]      intertitre
 *   ['ligne', t]        paragraphe
 *   ['cle', c, v]       deux colonnes, cle en gras a gauche
 *   ['cle3', c, va, vb] trois colonnes, cle en gras a gauche, deux valeurs cote a cote
 *                       (une fiche qui compare deux etats sur une meme ligne : depart/retour)
 *   ['soustitre', t]    sous-titre, plus discret qu'une section (« AU DÉPART », « AU RETOUR »)
 *   ['espace']          demi-interligne
 *   ['bandeau', t]      bande pleine largeur, fond bleu, texte blanc gras (titre de section
 *                       visuel : le formulaire papier de reference en a une par section)
 *   ['sousbandeau', t]  meme idee, plus discrete (fond bleu clair, texte fonce), pour
 *                       « AU DÉPART » / « AU RETOUR »
 *   ['tableau', cfg, lignes]
 *                       grille avec bordures. `cfg = { colonnes: [l1, l2, ...], entetes?,
 *                       aligne? }` ; `lignes` un tableau de rangees, chaque rangee un
 *                       tableau de cellules alignees sur `colonnes`. Une cellule est soit
 *                       du texte (string/number, se coupe automatiquement dans sa colonne),
 *                       soit `{ texte, gras }` pour forcer le gras (ex. une ligne TOTAL),
 *                       soit `{ case: bool }` pour une case a cocher, cochee ou non.
 */
const STYLES = {
  titre: { taille: 15, gras: true, avant: 0, apres: 14 },
  section: { taille: 11, gras: true, avant: 12, apres: 4 },
  soustitre: { taille: 9.5, gras: true, avant: 6, apres: 2 },
  ligne: { taille: 9.5, gras: false, avant: 0, apres: 2 },
  cle: { taille: 9.5, gras: false, avant: 0, apres: 2 },
  cle3: { taille: 9.5, gras: false, avant: 0, apres: 2 },
};
const TAILLE_CELLULE = 8.5;
const INTERLIGNE = 1.35;

/* Rend les blocs en un PDF. `titre` alimente les metadonnees du document (ce que le
 * lecteur PDF affiche dans sa barre de fenetre), il est independant du bloc 'titre'. */
function pdf(blocs, opts = {}) {
  const pages = [];
  let flux = '';
  let y = 0;

  const nouvellePage = () => {
    if (flux) pages.push(flux);
    flux = '';
    y = PAGE.h - MARGE;
    if (opts.marque) dessinerEntete();
  };
  const ecrire = (texte, x, taille, gras) => {
    if (!texte) return;
    flux += `BT /${gras ? 'F2' : 'F1'} ${taille} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm ${litteral(texte)} Tj ET\n`;
  };
  const place = (hauteur) => { if (y - hauteur < MARGE + 24) nouvellePage(); };

  /* Primitives graphiques. `rg`/`RG` (couleur de remplissage / de trait) sont des etats
   * PDF qui restent actifs jusqu'au prochain changement : `couleurTexte` doit donc etre
   * rappelee pour revenir au noir apres tout texte blanc ou tout remplissage colore, sans
   * quoi le texte SUIVANT herite de la derniere couleur posee, piege verifie en ecrivant
   * cette fonction, pas une precaution en l'air. */
  const couleurTexte = (c) => { flux += `${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(3)} rg\n`; };
  const rect = (x, yHaut, w, h, { remplir, trait } = {}) => {
    let s = '';
    if (remplir) s += `${remplir[0].toFixed(3)} ${remplir[1].toFixed(3)} ${remplir[2].toFixed(3)} rg\n`;
    if (trait) s += `${trait[0].toFixed(3)} ${trait[1].toFixed(3)} ${trait[2].toFixed(3)} RG\n0.5 w\n`;
    s += `${x.toFixed(2)} ${(yHaut - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re `;
    s += remplir && trait ? 'B\n' : remplir ? 'f\n' : 'S\n';
    flux += s;
  };
  const ligneH = (x1, x2, yy, coul = GRIS_TRAIT) => {
    flux += `${coul[0].toFixed(3)} ${coul[1].toFixed(3)} ${coul[2].toFixed(3)} RG\n0.5 w\n`
      + `${x1.toFixed(2)} ${yy.toFixed(2)} m ${x2.toFixed(2)} ${yy.toFixed(2)} l S\n`;
  };
  const ligneV = (xx, y1, y2, coul = GRIS_TRAIT) => {
    flux += `${coul[0].toFixed(3)} ${coul[1].toFixed(3)} ${coul[2].toFixed(3)} RG\n0.5 w\n`
      + `${xx.toFixed(2)} ${y1.toFixed(2)} m ${xx.toFixed(2)} ${y2.toFixed(2)} l S\n`;
  };
  const dessinerCase = (xCentre, yCentre, coche) => {
    const t = 7;
    rect(xCentre - t / 2, yCentre + t / 2, t, t, { trait: NOIR });
    if (coche) rect(xCentre - t / 2 + 1.5, yCentre + t / 2 - 1.5, t - 3, t - 3, { remplir: NOIR });
  };

  const dessinerBandeau = (texte) => {
    const h = 18;
    place(h + 10);
    const yHaut = y;
    rect(MARGE, yHaut, LARGEUR, h, { remplir: BLEU });
    y = yHaut - h + 5.5;
    couleurTexte(BLANC);
    ecrire(texte.toUpperCase(), MARGE + 6, 10, true);
    couleurTexte(NOIR);
    y = yHaut - h - 8;
  };
  const dessinerSousBandeau = (texte) => {
    const h = 14;
    place(h + 6);
    const yHaut = y;
    rect(MARGE, yHaut, LARGEUR, h, { remplir: BLEU_CLAIR });
    y = yHaut - h + 3.5;
    ecrire(texte, MARGE + 6, 9, true);
    y = yHaut - h - 5;
  };

  /* Table generique a bordures. Simplification assumee : une rangee entiere change de
   * page si elle ne tient pas (`place` par rangee), mais l'en-tete ne se redessine pas
   * sur la page suivante si le tableau se coupe en plein milieu (acceptable ici, les
   * tableaux de ce projet tiennent en quelques rangees). A construire si un jour un
   * tableau dépasse vraiment une page. */
  const dessinerTableau = (cfg, lignes) => {
    const { colonnes, entetes, aligne = [] } = cfg;
    const nb = colonnes.length;
    const xs = [MARGE];
    for (let i = 0; i < nb; i++) xs.push(xs[i] + colonnes[i]);
    const padX = 4, padY = 3, interligne = TAILLE_CELLULE * 1.2;

    const preparer = (v, largeurCol) => {
      if (v && typeof v === 'object' && 'case' in v) return { case: !!v.case };
      const gras = !!(v && typeof v === 'object' && v.gras);
      const texte = v && typeof v === 'object' ? (v.texte ?? '') : (v == null ? '' : String(v));
      return { lignes: couper(texte, largeurCol - 2 * padX, TAILLE_CELLULE, gras), gras };
    };

    const dessinerRangee = (cellules, estEntete) => {
      const prep = cellules.map((v, i) => preparer(v, colonnes[i]));
      const nbLignes = Math.max(1, ...prep.map(p => (p.lignes ? p.lignes.length : 1)));
      const hauteur = nbLignes * interligne + 2 * padY;
      place(hauteur);
      const yHaut = y;
      if (estEntete) { rect(MARGE, yHaut, LARGEUR, hauteur, { remplir: GRIS_ENTETE }); couleurTexte(NOIR); }
      for (let i = 0; i < nb; i++) {
        const p = prep[i];
        const xCentre = xs[i] + colonnes[i] / 2;
        if (p.case !== undefined) {
          dessinerCase(xCentre, yHaut - hauteur / 2, p.case);
        } else {
          y = yHaut - padY - TAILLE_CELLULE * 0.85;
          for (const l of p.lignes) {
            const gras = p.gras || estEntete;
            const larg = largeur(l, TAILLE_CELLULE, gras);
            const x = aligne[i] === 'centre' ? xs[i] + (colonnes[i] - larg) / 2 : xs[i] + padX;
            ecrire(l, x, TAILLE_CELLULE, gras);
            y -= interligne;
          }
        }
      }
      ligneH(MARGE, MARGE + LARGEUR, yHaut);
      ligneH(MARGE, MARGE + LARGEUR, yHaut - hauteur);
      for (let i = 0; i <= nb; i++) ligneV(xs[i], yHaut, yHaut - hauteur);
      y = yHaut - hauteur;
    };

    if (entetes) dessinerRangee(entetes, true);
    for (const l of lignes) dessinerRangee(l, false);
    y -= 6;
  };

  /* En-tete de marque (EXOBOOST / titre du document), redessine sur CHAQUE page tant que
   * `opts.marque` est vrai. Optionnel : les autres documents rendus par ce module (aucun
   * pour l'instant en dehors de la fiche d'etat des lieux) n'ont pas a l'herit. */
  const dessinerEntete = () => {
    couleurTexte(BLEU);
    ecrire('EXOBOOST', MARGE, 15, true);
    const droite = opts.marque.droite || '';
    ecrire(droite, PAGE.l - MARGE - largeur(droite, 11, true), 11, true);
    couleurTexte(NOIR);
    y -= 12;
    ecrire(opts.marque.sousGauche || '', MARGE, 8, false);
    const sousDroite = opts.marque.sousDroite || '';
    ecrire(sousDroite, PAGE.l - MARGE - largeur(sousDroite, 8, false), 8, false);
    y -= 7;
    ligneH(MARGE, PAGE.l - MARGE, y, BLEU);
    y -= 16;
  };

  nouvellePage();

  for (const bloc of blocs) {
    const [type, a, b] = bloc;
    if (type === 'espace') { y -= STYLES.ligne.taille * INTERLIGNE * 0.5; continue; }
    if (type === 'bandeau') { dessinerBandeau(a); continue; }
    if (type === 'sousbandeau') { dessinerSousBandeau(a); continue; }
    if (type === 'tableau') { dessinerTableau(a, b); continue; }
    const st = STYLES[type];
    if (!st) throw new Error(`Type de bloc inconnu : ${type}`);
    const pas = st.taille * INTERLIGNE;
    y -= st.avant;

    if (type === 'cle') {
      // Meme piege que cle3 (voir commentaire ci-dessous) : un libelle peut depasser
      // COL_CLE (150pt), ex. le TOTAL de retenue en section 9 de fiche(). Le libelle
      // se coupe aussi, sur ses propres lignes.
      const cL = couper(String(a), COL_CLE, st.taille, true);
      const valeurs = couper(b == null || b === '' ? '-' : String(b), LARGEUR - COL_CLE, st.taille, false);
      const nb = Math.max(cL.length, valeurs.length, 1);
      place(pas * nb);
      for (let i = 0; i < nb; i++) {
        if (cL[i]) ecrire(cL[i], MARGE, st.taille, true);
        if (valeurs[i]) ecrire(valeurs[i], MARGE + COL_CLE, st.taille, false);
        y -= pas;
      }
      y += pas;
    } else if (type === 'cle3') {
      // Les trois colonnes se coupent CHACUNE dans sa propre largeur. Un libelle de
      // point de controle mesure souvent plus de 230pt a lui seul (verifie : 282pt pour
      // « Structure / châssis : absence de fissure, déformation ou casse » en 9.5 gras) :
      // sans ce decoupage il deborderait tel quel sur les colonnes de valeurs.
      const [, , valA, valB] = bloc;
      const cL = couper(String(a), COL3_LABEL, st.taille, true);
      const cA = couper(valA == null || valA === '' ? '-' : String(valA), COL3_VAL, st.taille, false);
      const cB = couper(valB == null || valB === '' ? '-' : String(valB), COL3_VAL, st.taille, false);
      const nb = Math.max(cL.length, cA.length, cB.length, 1);
      place(pas * nb);
      for (let i = 0; i < nb; i++) {
        if (cL[i]) ecrire(cL[i], MARGE, st.taille, true);
        if (cA[i]) ecrire(cA[i], MARGE + COL3_LABEL, st.taille, false);
        if (cB[i]) ecrire(cB[i], MARGE + COL3_LABEL + COL3_VAL, st.taille, false);
        y -= pas;
      }
      y += pas;
    } else {
      const lignes = couper(a, LARGEUR, st.taille, st.gras);
      place(pas * lignes.length);
      for (const l of lignes) {
        const x = type === 'titre' ? (PAGE.l - largeur(l, st.taille, st.gras)) / 2 : MARGE;
        ecrire(l, x, st.taille, st.gras);
        y -= pas;
      }
      y += pas;
    }
    y -= pas + st.apres;
  }
  pages.push(flux);

  // Numero de page, ajoute apres coup : il faut connaitre le total.
  pages.forEach((f, i) => {
    const t = `Page ${i + 1}/${pages.length}`;
    const x = PAGE.l - MARGE - largeur(t, 8, false);
    let g = f + `BT /F1 8 Tf 1 0 0 1 ${x.toFixed(2)} ${(MARGE - 18).toFixed(2)} Tm ${litteral(t)} Tj ET\n`;
    if (opts.marque && opts.marque.pied) {
      const p = opts.marque.pied;
      const xp = MARGE;
      g += `BT /F1 8 Tf 1 0 0 1 ${xp.toFixed(2)} ${(MARGE - 18).toFixed(2)} Tm ${litteral(p)} Tj ET\n`;
    }
    pages[i] = g;
  });

  return assembler(pages, opts.titre || '');
}

/* Assemble les objets PDF et la table xref. Rien d'astucieux ici : un catalogue, un
 * noeud de pages, deux polices, puis une page et son flux par feuille. */
function assembler(pages, titre) {
  const objets = [];
  const idPages = 2;
  const premierePage = 5;
  const idPage = i => premierePage + i * 2;

  objets[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objets[idPages] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${idPage(i)} 0 R`).join(' ')}] >>`;
  objets[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objets[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((flux, i) => {
    objets[idPage(i)] = `<< /Type /Page /Parent ${idPages} 0 R /MediaBox [0 0 ${PAGE.l} ${PAGE.h}] `
      + `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${idPage(i) + 1} 0 R >>`;
    objets[idPage(i) + 1] = `<< /Length ${flux.length} >>\nstream\n${flux}endstream`;
  });
  objets[idPage(pages.length - 1) + 2] = `<< /Producer ${litteral('CRM Exoboost')} /Title ${litteral(titre)} >>`;
  const idInfo = idPage(pages.length - 1) + 2;

  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let i = 1; i <= idInfo; i++) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objets[i]}\nendobj\n`;
  }
  const debutXref = out.length;
  out += `xref\n0 ${idInfo + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= idInfo; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${idInfo + 1} /Root 1 0 R /Info ${idInfo} 0 R >>\nstartxref\n${debutXref}\n%%EOF\n`;

  return Buffer.from(out, 'latin1');
}

module.exports = { pdf, largeur, couper, litteral, LARGEUR, COL_CLE, COL3_LABEL, COL3_VAL };
