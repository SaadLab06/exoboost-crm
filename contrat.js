/* Le contrat de location, du HTML vers les blocs de pdf.js.
 *
 * Pourquoi une conversion et pas un rendu HTML : le seul moyen de rendre du vrai HTML en
 * PDF est un navigateur sans interface (Puppeteer et consorts), soit des centaines de Mo
 * dans l'image Docker et un processus Chrome a surveiller sur le VPS, pour un document
 * qui est en realite une suite de titres, de paragraphes et de tableaux. Le gabarit est
 * le notre, sa structure est reguliere et connue : la traduire en blocs coute quelques
 * dizaines de lignes et aucune dependance.
 *
 * CE QUI FAIT FOI RESTE LE HTML. La signature electronique horodate une empreinte SHA-256
 * du HTML rempli (server.js, route /api/signature/:id), pas de ce PDF. Le PDF est la
 * copie lisible et archivable du meme contenu, produite par la MEME fonction de
 * remplissage : s'ils divergeaient un jour, c'est le HTML et son empreinte qui font
 * reference, et cette divergence serait un bug a corriger ici.
 *
 * Verifie par test-contrat-pdf.js : chaque article du gabarit doit se retrouver dans le
 * PDF relu, et aucune variable {{...}} ne doit survivre au remplissage.
 */
'use strict';

const ENTITES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', ccedil: 'ç', ugrave: 'ù',
  euro: '€', laquo: '«', raquo: '»', hellip: '…', rsquo: '’', lsquo: '‘',
  ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', deg: '°', times: '×', middot: '·',
};

function decoder(s) {
  return String(s)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, nom) => (ENTITES[nom] !== undefined ? ENTITES[nom] : m));
}

/* Les commentaires HTML ne font pas partie du document. Celui en tete du gabarit parle
 * justement des « {{variables}} » remplies par Rental.remplir() : sans ce nettoyage, le
 * controle de variables restantes se declenchait sur une phrase de documentation et
 * refusait de produire un contrat pourtant complet (trouve en ecrivant le test). */
const sansCommentaires = (html) => String(html).replace(/<!--[\s\S]*?-->/g, '');

/* Le texte d'un fragment : les balises en ligne (<strong>, <em>, <a>) disparaissent, leur
 * contenu reste. Un <br> devient une espace et non un saut : pdf.js coupe deja les
 * paragraphes a la largeur de la page, et un saut force en plein milieu d'une phrase
 * produirait une ligne courte au hasard. */
function texte(html) {
  return decoder(String(html)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/* Les rangees d'un <table>. Les tableaux du contrat n'ont pas de <th> (le docx d'origine
 * n'en portait pas non plus) : la premiere rangee n'est donc PAS traitee comme un en-tete,
 * elle est rendue comme les autres. En inventer un mettrait en gras une ligne qui n'est
 * pas forcement un intitule. */
function rangees(html) {
  const out = [];
  for (const tr of String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cellules = [];
    for (const td of tr[1].matchAll(/<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi)) cellules.push(texte(td[2]));
    if (cellules.length) out.push(cellules);
  }
  return out;
}

/* Largeurs de colonnes. Deux colonnes = un tableau « intitule / valeur » (identite des
 * parties, coordonnees) : la premiere est plus etroite, les valeurs sont plus longues.
 * Au-dela, largeurs egales, faute d'information sur le contenu. */
function colonnes(nb, largeurTotale) {
  if (nb === 2) {
    const gauche = Math.round(largeurTotale * 0.35);
    return [gauche, largeurTotale - gauche];
  }
  const l = Math.floor(largeurTotale / nb);
  return Array.from({ length: nb }, (_, i) => (i === nb - 1 ? largeurTotale - l * (nb - 1) : l));
}

/* Le gabarit HTML (deja rempli de ses variables) vers les blocs de pdf.js.
 * L'ordre du document est respecte : un seul balayage, de gauche a droite. Les balises
 * conteneur (<ul>, <div>) ne sont pas dans la liste et sont donc traversees sans bruit ;
 * leurs <li> et <p>, eux, sont pris. Un <p> a l'interieur d'un <table> n'est pas repris
 * deux fois : le balayage passe apres la fin du tableau qu'il vient de consommer. */
function blocs(html, largeurTotale) {
  const LARGEUR = largeurTotale || 483;
  const out = [];
  for (const m of sansCommentaires(html).matchAll(/<(h1|h2|h3|h4|p|li|table)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const balise = m[1].toLowerCase();
    const contenu = m[3];
    if (balise === 'table') {
      const lignes = rangees(contenu);
      if (!lignes.length) continue;
      const nb = Math.max(...lignes.map(l => l.length));
      // Une rangee plus courte que les autres est completee : pdf.js aligne les cellules
      // sur les colonnes declarees, une rangee incomplete decalerait la grille.
      const egales = lignes.map(l => [...l, ...Array(nb - l.length).fill('')]);
      out.push(['tableau', { colonnes: colonnes(nb, LARGEUR) }, egales]);
      continue;
    }
    const t = texte(contenu);
    if (!t) continue;
    if (balise === 'h1') out.push(['titre', t]);
    else if (balise === 'h2') out.push(['bandeau', t]);
    else if (balise === 'h3') out.push(['section', t]);
    else if (balise === 'h4') out.push(['soustitre', t]);
    else if (balise === 'li') out.push(['ligne', `· ${t}`]);
    else out.push(['ligne', t]);
  }
  return out;
}

/* Les {{variables}} encore presentes apres remplissage. Un contrat qui part avec un
 * « {{nom_prenom_locataire}} » visible est un incident client, pas un detail de rendu :
 * l'appelant s'en sert pour refuser de produire le document plutot que pour le laisser
 * passer en silence. */
const variablesRestantes = (html) => [...new Set(
  (sansCommentaires(html).match(/\{\{\s*[a-z0-9_]+\s*\}\}/gi) || []).map(v => v.replace(/[{}\s]/g, '')),
)];

const MARQUE_CONTRAT = {
  droite: 'CONTRAT DE LOCATION',
  sousGauche: 'exoboost.fr · Vente et location',
  sousDroite: 'Exosquelette Hypershell X Series',
  pied: 'Exoboost · exoboost.fr · Contrat de location X Series V13',
};

module.exports = { blocs, texte, rangees, colonnes, variablesRestantes, decoder, MARQUE_CONTRAT };
