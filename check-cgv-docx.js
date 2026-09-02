/* Controle automatique d'un .docx de CGV, AVANT publication.
 *
 * Pourquoi : le 02/09 Gauthier a reconnu que l'article 12 (mediateur) et l'encadre des
 * garanties legales avaient ete inseres automatiquement a son insu, et il renvoie « un
 * fichier propre ». Le piege est la : « propre » doit vouloir dire REMPLI, pas SUPPRIME.
 * Un mediateur est obligatoire en B2C, l'encadre du modele A aussi. Effacer le
 * marqueur au lieu de le remplir aggrave le probleme au lieu de le regler, et ca ne se
 * voit pas a la lecture rapide d'un document de 40 pages.
 *
 * Ce script relit le .docx et refuse tout ce qui bloque la publication, plus il compare
 * les montants au code (rental.js). Il ne remplace pas une relecture juridique, il
 * attrape ce qui est mecaniquement verifiable.
 *
 * Usage : node check-cgv-docx.js "chemin/vers/CGV.docx"
 * Sortie : 0 si publiable, 1 sinon.
 *
 * Aucune dependance : un .docx est un ZIP, et `word/document.xml` y est en deflate brut,
 * que zlib sait defaire. Ajouter une librairie pour trente lignes n'en vaut pas la peine.
 */
'use strict';
const fs = require('fs');
const zlib = require('zlib');
const R = require('./public/rental');

/* ---- lecture du .docx sans dependance ----
 * On ne parse pas tout le ZIP : on cherche l'entete local du seul fichier qui nous
 * interesse, on lit sa taille compressee et on inflate. Suffisant pour un .docx produit
 * par Word ou Google Docs, ou document.xml n'est jamais scinde. */
function texteDocx(chemin) {
  const buf = fs.readFileSync(chemin);
  const cible = Buffer.from('word/document.xml');
  let i = -1;
  // entete local : "PK\x03\x04", nom de fichier a l'offset 30
  for (let p = 0; p + 30 < buf.length; p++) {
    if (buf.readUInt32LE(p) !== 0x04034b50) continue;
    const lenNom = buf.readUInt16LE(p + 26);
    if (lenNom !== cible.length) continue;
    if (buf.slice(p + 30, p + 30 + lenNom).equals(cible)) { i = p; break; }
  }
  if (i < 0) throw new Error('word/document.xml introuvable : est-ce bien un .docx ?');
  const methode = buf.readUInt16LE(i + 8);
  const tailleComp = buf.readUInt32LE(i + 18);
  const lenNom = buf.readUInt16LE(i + 26);
  const lenExtra = buf.readUInt16LE(i + 28);
  const debut = i + 30 + lenNom + lenExtra;
  // taille 0 dans l'entete = descripteur differe : on inflate jusqu'au bout du buffer
  const brut = tailleComp ? buf.slice(debut, debut + tailleComp) : buf.slice(debut);
  const xml = methode === 0 ? brut.toString('utf8') : zlib.inflateRawSync(brut).toString('utf8');

  return xml
    .replace(/<w:p[ >]/g, '\n<w:p ')
    .replace(/<w:br\s*\/>/g, '\n')
    .replace(/<w:tab\s*\/>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/ /g, ' ');
}

// ---- harnais ----
let ko = 0;
const check = (nom, ok, detail) => {
  console.log(`${ok ? '  ok  ' : '  KO  '}${nom}${!ok && detail ? ` · ${detail}` : ''}`);
  if (!ok) ko++;
};
// les montants peuvent porter une espace fine ou insecable : 1 200 €, 1200 €
const contient = (t, n) => new RegExp(String(n).replace(/(\d)(?=(\d{3})+$)/g, '$1[\\s ]?')).test(t);

const chemin = process.argv[2];
if (!chemin) { console.error('Usage : node check-cgv-docx.js "chemin/CGV.docx"'); process.exit(2); }
const texte = texteDocx(chemin);
console.log(`Fichier : ${chemin}\n${texte.split('\n').filter(Boolean).length} paragraphes lus\n`);

/* 1. Les marqueurs qui bloquent la publication. Ils doivent avoir disparu PARCE QUE le
 *    contenu a ete ecrit, ce que les controles 2 et 3 verifient ensuite. */
console.log('# marqueurs de brouillon');
const marqueurs = [
  ['placeholder {{...}}', /\{\{[^}]+\}\}/],
  ['« À COMPLÉTER »', /[ÀA]\s*COMPL[ÉE]TER/i],
  ['« À INSÉRER »', /[ÀA]\s*INS[ÉE]RER/i],
  ['« AVANT PUBLICATION »', /AVANT\s+PUBLICATION/i],
];
for (const [nom, re] of marqueurs) {
  const m = texte.match(re);
  check(`aucun ${nom}`, !m, m ? `trouvé : « ${m[0].slice(0, 60)} »` : '');
}

/* 2. Mediateur de la consommation : obligatoire en B2C (art. L.612-1 du Code de la
 *    consommation). Le placeholder efface sans nom, c'est pire qu'avant. */
console.log('# article 12, médiateur de la consommation');
const blocMed = (texte.match(/M[ée]diateur[\s\S]{0,400}/i) || [''])[0];
/* Un champ est REMPLI seulement si ce qui suit les deux-points n'est ni vide, ni un
 * placeholder, ni un blanc a completer. Sans ce filtre, « Adresse : {{adresse_mediateur}} »
 * passait le controle, ce qui est exactement le faux positif qu'on veut eviter ici. */
const rempli = (bloc, cle) => {
  const m = bloc.match(new RegExp(cle + '\\s*:\\s*([^\\n]*)', 'i'));
  const v = m ? m[1].trim() : '';
  return v.length >= 3 && !/\{\{|_{3,}|\.{3,}|^[ÀA]\s|COMPL[ÉE]TER/i.test(v);
};
check('un article médiation existe', /m[ée]diat/i.test(texte));
check('un nom de médiateur est renseigné', rempli(blocMed, 'M[ée]diateur'),
  'le nom doit être écrit, pas seulement le placeholder retiré');
check('une adresse de médiateur est renseignée', rempli(blocMed, 'Adresse'),
  'placeholder ou champ vide');
check('un site de médiateur est renseigné', rempli(blocMed, 'Site internet'),
  'placeholder ou champ vide');

/* 3. Encadre des garanties legales : reproduction a l'identique du modele A de l'annexe
 *    a l'article D.211-2. On ne peut pas verifier le mot a mot ici, mais on peut exiger
 *    que les articles cles du modele soient cites. */
console.log('# encadré réglementaire des garanties légales');
check('garantie légale de conformité citée', /garantie l[ée]gale de conformit[ée]/i.test(texte));
check('articles L.217-3 et suivants cités', /L\.?\s*217-3/i.test(texte));
check('vices cachés, articles 1641 et suivants cités', /1641/.test(texte));
check('délai de 2 ans de la garantie de conformité mentionné',
  /deux ans|2 ans/i.test(texte), 'le modèle A énonce le délai de deux ans');

/* 4. Les montants doivent rester ceux du code. Si Gauthier corrige le document et touche
 *    un prix au passage, c'est ici que ca se voit, pas trois semaines plus tard. */
console.log('# montants, art. 2.1 à 2.5, contre rental.js');
const LOYERS = { Go: [130, 159, 210], Pro: [170, 219, 259], Carbon: [240, 279, 350], Ultra: [340, 390, 462] };
for (const [court, trio] of Object.entries(LOYERS)) {
  check(`art. 2.1 ${court} : ${trio.join(' / ')}`, trio.every(v => contient(texte, v)));
}
for (const court of ['Go', 'Pro', 'Carbon', 'Ultra']) {
  const m = 'Hypershell X ' + court;
  check(`art. 2.2 ${court} : ${R.TARIFS[m].jour} €/jour de retard`, contient(texte, R.TARIFS[m].jour));
  check(`art. 2.3 ${court} : caution ${R.CAUTIONS[m].pleine} / ${R.CAUTIONS[m].reduite}`,
    contient(texte, R.CAUTIONS[m].pleine) && contient(texte, R.CAUTIONS[m].reduite));
  check(`art. 2.4 ${court} : Option Sérénité ${R.CAUTIONS[m].serenite} €`, contient(texte, R.CAUTIONS[m].serenite));
  check(`art. 2.5 ${court} : remplacement ${R.VALEURS_REMPLACEMENT[m]} €`,
    contient(texte, R.VALEURS_REMPLACEMENT[m]));
}

/* 5. Points arbitres avec Gauthier le 02/09 : ils ne doivent pas repartir en arriere
 *    dans la version corrigee. */
console.log('# arbitrages du 02/09');
check('caution restituée sous 7 jours ouvrés (et non 5)',
  /7\s*jours?\s*ouvr/i.test(texte) && !/restitu[^.]{0,80}5\s*jours?\s*ouvr/i.test(texte));
check('barème d\'annulation art. 5.1 présent', /90\s*%/.test(texte) && /50\s*%/.test(texte));
check('solde de retard payable sous 14 jours', /14\s*jours/i.test(texte));

/* 6. La borne des 48h, question 5 encore ouverte chez Lukas le 02/09. Tant qu'elle n'est
 *    pas levee, le barème d'annulation se recouvre a exactement 2 jours et le
 *    calculateur ne peut pas etre code. Averti, pas bloquant. */
const chevauche = /[Ee]ntre 2 et 7 jours/.test(texte) && /[Mm]oins de 48\s*heures/.test(texte);
if (chevauche) {
  console.log('\n  NOTE  art. 5.1 : « entre 2 et 7 jours » et « moins de 48 heures » se recouvrent');
  console.log('        à exactement 2 jours. Question 5 encore ouverte chez Lukas le 02/09.');
  console.log('        Sans arbitrage, le calculateur d\'annulation reste non codable.');
}

console.log(ko
  ? `\n${ko} point(s) bloquant(s) : NE PAS PUBLIER en l'état.`
  : '\nAucun bloquant mécanique. Relecture juridique toujours nécessaire avant publication.');
process.exit(ko ? 1 : 0);
