/* Verifie le generateur de PDF.
 *
 * Le risque de ce module n'est pas de planter, c'est de produire un fichier qui s'ouvre
 * et dont le texte est faux : accents transformes en carres, lignes qui debordent de la
 * page, table xref decalee que certains lecteurs rattrapent en silence et d'autres non.
 * Un PDF joint a un mail client ne se relit pas avant d'etre envoye.
 *
 * D'ou le test central : produire un PDF, le RELIRE avec pdftotext et comparer le texte.
 * pdftotext est present en local (poppler, /mingw64/bin) ; s'il manque, les verifications
 * de structure tournent quand meme et la relecture est annoncee comme sautee, jamais
 * consideree comme reussie.
 *
 * Usage : node test-pdf.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pdf, largeur, couper, litteral, LARGEUR, COL_CLE, COL3_LABEL, COL3_VAL } = require('./pdf.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

console.log('# mesure du texte');
// Helvetica 12 : « i » (222/1000) est plus etroit que « m » (833/1000). Une mesure qui
// rendrait la meme largeur pour les deux serait une largeur moyenne deguisee, et le
// retour a la ligne redeviendrait du hasard.
check('« i » plus etroit que « m »', largeur('i', 12) < largeur('m', 12));
check('la largeur suit la taille', Math.abs(largeur('abc', 20) - 2 * largeur('abc', 10)) < 0.01);
// Le repli des accentues sur leur lettre de base : exact dans les polices PostScript
// standard. Si ce repli tombait, tout texte francais serait mesure trop court et
// deborderait de la page.
check('« é » mesure comme « e »', largeur('é', 10) === largeur('e', 10));
check('« ç » mesure comme « c »', largeur('ç', 10) === largeur('c', 10));
check('le gras est plus large', largeur('Structure', 10, true) > largeur('Structure', 10, false));

console.log('\n# retour a la ligne');
const long = 'Structure et chassis : pas de fissure, deformation ou casse visible sur '
  + "l'ensemble de la piece, y compris aux points de fixation des articulations.";
const lignes = couper(long, LARGEUR, 9.5, false);
check('un texte long est coupe en plusieurs lignes', lignes.length > 1);
check('aucune ligne ne depasse la largeur utile',
  lignes.every(l => largeur(l, 9.5, false) <= LARGEUR));
check('aucun mot perdu au passage',
  lignes.join(' ').replace(/ +/g, ' ') === long.replace(/ +/g, ' '));
check('les sauts de ligne explicites sont gardes', couper('a\nb\nc', LARGEUR, 10).length === 3);

console.log('\n# echappement des chaines');
// Une parenthese non echappee ferme la chaine PDF en avance : le document devient
// illisible pour le lecteur, ou pire, s'ouvre en affichant n'importe quoi.
check('les parentheses sont echappees', litteral('a (b) c') === '(a \\(b\\) c)');
check('la barre oblique inverse est echappee', litteral('a\\b') === '(a\\\\b)');
// « é » = 0xE9 = \351 en octal. C'est CE point qui decide si les accents survivent.
check('« é » part en octal WinAnsi', litteral('é') === '(\\351)');
check("l'apostrophe typographique existe en WinAnsi", litteral('’') === '(\\222)');
check('un caractere hors WinAnsi devient « ? »', litteral('中') === '(?)');
check('le litteral reste de l\'ASCII pur', /^[\x20-\x7E]*$/.test(litteral('éàü « œ » €')));

console.log('\n# structure du fichier');
const doc = pdf([
  ['titre', 'État des lieux retour'],
  ['cle', 'Location', 'LOC-2026-014'],
  ['cle', 'N° de série', 'HS-X-0042'],
  ['section', '1. Structure et mécanique'],
  ['cle', 'OK', 'Structure / châssis : pas de fissure, déformation ou casse'],
  ['espace'],
  ['ligne', long],
], { titre: 'État des lieux' });

check('c\'est un Buffer', Buffer.isBuffer(doc));
check('en-tete %PDF', doc.subarray(0, 5).toString('latin1') === '%PDF-');
check('fin de fichier %%EOF', doc.toString('latin1').trimEnd().endsWith('%%EOF'));

// La table xref doit pointer sur le debut reel de chaque objet. Un decalage d'un seul
// octet et le fichier devient invalide, avec des lecteurs qui le rattrapent en silence
// et d'autres qui refusent de l'ouvrir : un bug qui ne se voit pas sur ma machine.
const brut = doc.toString('latin1');
const debutXref = Number(brut.slice(brut.lastIndexOf('startxref')).split('\n')[1]);
check('startxref pointe sur la table xref', brut.startsWith('xref', debutXref));
const entrees = brut.slice(debutXref).split('\n').slice(2)
  .filter(l => / 00000 n *$/.test(l)).map(l => Number(l.slice(0, 10)));
check('la table xref est peuplee', entrees.length >= 6);
entrees.forEach((off, i) => {
  check(`objet ${i + 1} : xref pointe sur « ${i + 1} 0 obj »`, brut.startsWith(`${i + 1} 0 obj`, off));
});

// /Length doit valoir la taille exacte du flux. Trop court, le texte est tronque ; trop
// long, le lecteur lit dans l'objet suivant.
for (const m of brut.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
  const debut = m.index + m[0].length;
  check(`/Length ${m[1]} correspond au flux`, brut.startsWith('endstream', debut + Number(m[1])));
}

console.log('\n# alignement des deux colonnes');
/* La cle et sa valeur doivent partager la MEME ligne de base. Un decalage d'un cran
 * accolerait chaque « OK » au libelle du point suivant : le document resterait lisible
 * en apparence et dirait le contraire de la verite sur un point de controle.
 * pdftotext -layout ne tranche pas cette question, il reconstruit les colonnes a sa
 * facon. Les coordonnees du flux, elles, ne s'interpretent pas. */
const positions = [...doc.toString('latin1').matchAll(
  /BT \/(F\d) ([\d.]+) Tf 1 0 0 1 ([\d.]+) ([\d.]+) Tm \((.*?)\) Tj ET/g)]
  .map(m => ({ police: m[1], taille: Number(m[2]), x: Number(m[3]), y: Number(m[4]), texte: m[5] }));
// Les titres de section sont aussi en gras a x=56 ; c'est leur taille qui les distingue
// d'une cle, et eux n'ont pas de valeur en face.
const cles = positions.filter(p => p.x === 56 && p.police === 'F2' && p.taille === 9.5);
const valeurs = positions.filter(p => p.x === 56 + COL_CLE);
check('des lignes cle/valeur ont ete produites', cles.length >= 2 && valeurs.length >= 2);
for (const c of cles) {
  check(`« ${c.texte} » a sa valeur sur la meme ligne de base`,
    valeurs.some(v => Math.abs(v.y - c.y) < 0.01));
}
check('la cle est en gras, la valeur en normal', valeurs.every(v => v.police === 'F1'));
check('rien ne deborde de la page', positions.every(p => p.x >= 0 && p.x < 595 && p.y > 0 && p.y < 842));

console.log('\n# cle3 (trois colonnes : point de controle / depart / retour)');
/* La fiche etat des lieux confronte deux etats sur chaque ligne. Le piege reel, trouve en
 * construisant la fiche : un libelle de point mesure souvent plus de 280pt a lui seul
 * (« Structure / châssis : absence de fissure, déformation ou casse ») contre 230pt de
 * colonne. Sans decouper le libelle LUI AUSSI, il deborde tel quel sur les colonnes de
 * valeurs. */
const long3 = 'Articulations et charnières : mouvement fluide, sans jeu anormal ni blocage';
const doc3 = pdf([
  ['titre', 'Test'],
  ['cle3', long3, 'OK', 'OK'],
  ['cle3', 'Court', 'OK', 'À signaler'],
], { titre: 'Test' });
const pos3 = [...doc3.toString('latin1').matchAll(
  /BT \/(F\d) ([\d.]+) Tf 1 0 0 1 ([\d.]+) ([\d.]+) Tm \((.*?)\) Tj ET/g)]
  .map(m => ({ police: m[1], taille: Number(m[2]), x: Number(m[3]), y: Number(m[4]), texte: m[5] }));
check('le libelle long est coupe sur plusieurs lignes (pas un debordement)',
  pos3.filter(p => p.x === 56).length > 2); // 56 = MARGE dans pdf.js, non exportee individuellement
const ligneCourte = pos3.filter(p => p.x === 56 && p.texte === 'Court');
check('« Court » a ses deux valeurs sur la meme ligne de base', ligneCourte.length === 1
  && pos3.some(p => Math.abs(p.y - ligneCourte[0].y) < 0.01 && p.x === 56 + COL3_LABEL && p.texte === 'OK')
  && pos3.some(p => Math.abs(p.y - ligneCourte[0].y) < 0.01 && p.x === 56 + COL3_LABEL + COL3_VAL));
check('rien ne deborde de la page pour autant', pos3.every(p => p.x >= 0 && p.x < 595));
const tmp3 = path.join(os.tmpdir(), `exo-cle3-${process.pid}.pdf`);
fs.writeFileSync(tmp3, doc3);
try {
  const texte3 = execFileSync('pdftotext', ['-enc', 'UTF-8', tmp3, '-'], { encoding: 'utf8' });
  /* Pas de recherche de sous-chaine contigue : sur trois colonnes, l'ordre de lecture de
   * pdftotext en mode texte simple zigzague entre la fin d'une ligne de libelle coupee et
   * la valeur assise a la meme hauteur (verifie : « OK » s'intercale entre les deux
   * lignes du libelle). Deja prouve correct par coordonnees plus haut ; ici on verifie
   * seulement qu'aucun MOT du libelle n'a disparu a la coupure. */
  const mots = long3.split(/\s+/);
  check('aucun mot du libelle coupe ne manque a la relecture',
    mots.every(mot => texte3.includes(mot)));
  check('« À signaler » se relit', texte3.includes('signaler'));
} catch (e) {
  if (e.code === 'ENOENT') console.log('  SAUTE : pdftotext indisponible.');
  else throw e;
}
fs.rmSync(tmp3, { force: true });

console.log('\n# pagination');
const beaucoup = [];
for (let i = 1; i <= 120; i++) beaucoup.push(['cle', `Point ${i}`, 'OK, rien à signaler']);
const multi = pdf(beaucoup, { titre: 'Long' });
const nbPages = Number(multi.toString('latin1').match(/\/Count (\d+)/)[1]);
check(`120 lignes tiennent sur plusieurs pages (${nbPages})`, nbPages > 1);
check('autant d\'objets Page que le compteur',
  (multi.toString('latin1').match(/\/Type \/Page[^s]/g) || []).length === nbPages);

console.log('\n# relecture du PDF produit (pdftotext)');
/* Le seul test qui prouve vraiment quelque chose : un tiers relit le fichier. Tout le
 * reste verifie que nous respectons notre propre idee du format. */
const tmp = path.join(os.tmpdir(), `exo-pdf-${process.pid}.pdf`);
fs.writeFileSync(tmp, doc);
let texte = null;
try {
  texte = execFileSync('pdftotext', ['-enc', 'UTF-8', tmp, '-'], { encoding: 'utf8' });
} catch (e) {
  console.log('  SAUTE : pdftotext indisponible (' + e.code + '). Verifications de relecture non faites.');
}
if (texte !== null) {
  check('le titre se relit avec ses accents', texte.includes('État des lieux retour'));
  check('une valeur se relit', texte.includes('LOC-2026-014'));
  check('« N° de série » se relit intact', texte.includes('N° de série'));
  check('« châssis » et « déformation » se relisent', /châssis/.test(texte) && /déformation/.test(texte));
  check('aucun caractere de remplacement', !texte.includes('�') && !texte.includes('?'));
  check('le numero de page est present', /Page 1\/1/.test(texte));

  fs.writeFileSync(tmp, multi);
  const texteMulti = execFileSync('pdftotext', ['-enc', 'UTF-8', tmp, '-'], { encoding: 'utf8' });
  check('le document long se relit en entier',
    texteMulti.includes('Point 1') && texteMulti.includes('Point 120'));
  check(`les ${nbPages} pages sont numerotees`,
    (texteMulti.match(/Page \d+\/\d+/g) || []).length === nbPages);
}
fs.rmSync(tmp, { force: true });

console.log('\n# refus francs');
assert.throws(() => pdf([['inconnu', 'x']]), /Type de bloc inconnu/);
check('un type de bloc inconnu leve au lieu de disparaitre', true);

console.log(`\n${ok} verifications OK.`);
