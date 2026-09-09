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
 *   ['espace']          demi-interligne
 */
const STYLES = {
  titre: { taille: 15, gras: true, avant: 0, apres: 14 },
  section: { taille: 11, gras: true, avant: 12, apres: 4 },
  ligne: { taille: 9.5, gras: false, avant: 0, apres: 2 },
  cle: { taille: 9.5, gras: false, avant: 0, apres: 2 },
};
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
  };
  const ecrire = (texte, x, taille, gras) => {
    if (!texte) return;
    flux += `BT /${gras ? 'F2' : 'F1'} ${taille} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm ${litteral(texte)} Tj ET\n`;
  };
  const place = (hauteur) => { if (y - hauteur < MARGE + 24) nouvellePage(); };

  nouvellePage();

  for (const bloc of blocs) {
    const [type, a, b] = bloc;
    if (type === 'espace') { y -= STYLES.ligne.taille * INTERLIGNE * 0.5; continue; }
    const st = STYLES[type];
    if (!st) throw new Error(`Type de bloc inconnu : ${type}`);
    const pas = st.taille * INTERLIGNE;
    y -= st.avant;

    if (type === 'cle') {
      const valeurs = couper(b == null || b === '' ? '-' : String(b), LARGEUR - COL_CLE, st.taille, false);
      place(pas * valeurs.length);
      const yDepart = y;
      ecrire(String(a), MARGE, st.taille, true);
      y = yDepart;
      for (const l of valeurs) { ecrire(l, MARGE + COL_CLE, st.taille, false); y -= pas; }
      y += pas; // la derniere ligne a deja consomme son pas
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
    pages[i] = f + `BT /F1 8 Tf 1 0 0 1 ${x.toFixed(2)} ${(MARGE - 18).toFixed(2)} Tm ${litteral(t)} Tj ET\n`;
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

module.exports = { pdf, largeur, couper, litteral, LARGEUR, COL_CLE };
