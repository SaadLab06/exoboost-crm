/* Verifie les questionnaires d'etat des lieux.
 *
 * Le risque ici n'est pas un plantage, c'est une DERIVE : un libelle reformule, un point
 * perdu en refactorant, une section qui apparait quand elle ne devrait pas. Rien de tout
 * cela ne casse quoi que ce soit a l'execution, et le PDF produit deviendrait faux sans
 * bruit alors qu'il peut servir de piece dans un litige sur une caution.
 *
 * D'ou le test central : chaque libelle est cherche VERBATIM dans le markdown source,
 * lui-meme transcription du docx du 30/08. Un libelle reformule fait echouer ce fichier.
 *
 * Usage : node test-etat-des-lieux.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const EDL = require('./public/etat-des-lieux.js');
const { PREPARATION, RETOUR, BAREME, COMMENTAIRE, sections, points, OK, ATTENTE } = EDL;

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

const MD = fs.readFileSync(path.join(__dirname, 'docs', 'sources', 'questionnaire-etat-des-lieux-retour.md'), 'utf8');

console.log('# les libelles sont ceux du document, mot pour mot');
for (const s of RETOUR.sections) {
  for (const p of s.points || []) check(`${s.id} · « ${p.libelle} »`, MD.includes(p.libelle));
  for (const ph of s.photos || []) check(`${s.id} · photo « ${ph} »`, MD.includes(ph));
  /* Les deux questions sont ecrites en minuscule dans le document parce qu'elles y
   * suivent « Question : ». Le module les stocke avec leur majuscule, elles s'affichent
   * seules. Seule la capitale initiale est toleree ici : la formulation, elle, doit
   * rester mot pour mot. */
  if (s.question) check(`${s.id} · question « ${s.question.libelle} »`,
    MD.toLowerCase().includes(s.question.libelle.toLowerCase()));
}
for (const o of RETOUR.conclusion.options) check(`conclusion · « ${o} »`, MD.includes(o));
for (const b of BAREME) check(`barème · « ${b.libelle} » ${b.montant} €`, MD.includes(`${b.libelle} : ${b.montant} €`));

console.log('\n# structure du questionnaire retour');
check('8 sections', RETOUR.sections.length === 8);
// Les comptes du document, section par section. Un point perdu ne se verrait pas
// autrement : le formulaire afficherait juste une ligne de moins.
const attendus = { structure: 5, sangles: 5, batterie: 9, accessoires: 5, proprete: 3, photos: 0, comparaison: 0, pret: 4 };
for (const [id, n] of Object.entries(attendus)) {
  const s = RETOUR.sections.find(x => x.id === id);
  check(`section ${id} existe`, !!s);
  check(`section ${id} : ${n} point(s)`, (s.points || []).length === n);
}
check('11 photos generales obligatoires',
  RETOUR.sections.find(s => s.id === 'photos').photos.length === 11);
check('les identifiants de section sont uniques',
  new Set(RETOUR.sections.map(s => s.id)).size === RETOUR.sections.length);
for (const s of RETOUR.sections) {
  const ids = (s.points || []).map(p => p.id);
  check(`identifiants uniques dans ${s.id}`, new Set(ids).size === ids.length);
}

console.log('\n# valeurs par defaut');
// La regle generale du document : OK coche d'office. La seule exception est le nettoyage,
// qui se valide APRES le controle. Le passer a OK d'office ferait signer un nettoyage
// qui n'a pas eu lieu.
const nettoyage = RETOUR.sections.find(s => s.id === 'proprete').points.find(p => p.id === 'nettoyage_fait');
check('le nettoyage n\'est pas coche d\'office', nettoyage.defaut === ATTENTE);
const autres = points(RETOUR, { motorise: true }).filter(p => p.id !== 'nettoyage_fait');
check('tous les autres points sont OK par defaut', autres.every(p => p.defaut === OK));
check('aucun point ne demande de texte libre',
  points(RETOUR, {}).every(p => !('texte' in p) && !('commentaire' in p)));

console.log('\n# conditions d\'affichage');
const motorise = sections(RETOUR, { motorise: true, sens: 'retour' }).map(s => s.id);
const sansMoteur = sections(RETOUR, { motorise: false, sens: 'retour' }).map(s => s.id);
const aAller = sections(RETOUR, { motorise: true, sens: 'aller' }).map(s => s.id);
check('modele motorise : la section batterie apparait', motorise.includes('batterie'));
check('modele non motorise : la section batterie disparait', !sansMoteur.includes('batterie'));
check('a l\'aller : la section proprete disparait', !aAller.includes('proprete'));
check('au retour : la section proprete apparait', motorise.includes('proprete'));
check('les sections sans condition sont toujours la',
  ['structure', 'sangles', 'accessoires', 'photos', 'comparaison', 'pret'].every(id => sansMoteur.includes(id)));
check('le contexte vide n\'efface rien', sections(RETOUR).length === RETOUR.sections.length);

console.log('\n# saisies et precisions');
const batt = RETOUR.sections.find(s => s.id === 'batterie');
check('le niveau de batterie est le seul champ de saisie',
  RETOUR.sections.filter(s => s.saisie).length === 1 && batt.saisie.id === 'niveau_batterie');
check('le niveau de batterie est borne 0-100', batt.saisie.min === 0 && batt.saisie.max === 100);
const acc = RETOUR.sections.find(s => s.id === 'accessoires');
check('un accessoire signale demande Manquant ou Endommage',
  acc.precision.length === 2 && acc.precision.includes('Manquant'));
const pret = RETOUR.sections.find(s => s.id === 'pret');
check('« pas prêt » propose 5 raisons, sans texte libre', pret.question.siNon.length === 5);

console.log('\n# barème');
check('6 lignes au barème', BAREME.length === 6);
check('des montants positifs en euros', BAREME.every(b => Number.isFinite(b.montant) && b.montant > 0));
check('la structure est la ligne la plus chère',
  Math.max(...BAREME.map(b => b.montant)) === BAREME.find(b => b.id === 'structure').montant);

console.log('\n# preparation du carton (etape 4)');
/* Ce bloc n'est PAS un etat des lieux, c'est la liste d'emballage de Lumecav. Gauthier,
 * 09/09 : « les 9 points c'est une liste pour l'emballage, ils n'ont pas d'incidence dans
 * l'état des lieux ». Le nom du symbole porte cette distinction, le test la garde. */
check('9 points a la preparation du carton', PREPARATION.sections[0].points.length === 9);
check('le bloc ne se presente plus comme un etat des lieux',
  !/état des lieux/i.test(PREPARATION.titre) && PREPARATION.id === 'preparation');
// Ces neuf libelles etaient en dur dans la chronologie de public/app.js. Le test garde
// les deux en phase : si app.js cesse de lire le module, la ligne disparait de la liste.
const appjs = fs.readFileSync(path.join(__dirname, 'public', 'app.js'), 'utf8');
check('app.js ne redeclare plus les 9 points en dur',
  !appjs.includes("'Batterie chargée à 100 %', 'Appareil fonctionnel"));
for (const p of PREPARATION.sections[0].points) {
  check(`préparation · « ${p.libelle} »`, typeof p.libelle === 'string' && p.libelle.length > 3);
}

console.log('\n# l\'anomalie de la source est signalee, pas bouchee');
// Le docx saute de la section 8 + Conclusion a « 10. Retenue sur caution ». Inventer une
// section 9 serait ecrire a la place de Lukas.
const src = fs.readFileSync(path.join(__dirname, 'public', 'etat-des-lieux.js'), 'utf8');
check('pas de section 9 inventee', !RETOUR.sections.some(s => /^9\./.test(s.titre)));
check('le trou de numerotation est documente dans le module', /pas de section 9/i.test(src));

console.log('\n# rendu en blocs, puis en PDF');
/* Le vrai test des deux modules ensemble : un etat des lieux rempli doit traverser
 * blocs() puis pdf() et se relire. Chacun des deux est vert de son cote, ce qui ne dit
 * rien de leur rencontre. */
const etat = {
  sens: 'retour', reference: 'LOC-2026-014', serie: 'HS-X-0042',
  modele: 'Hypershell X Pro', controleur: 'Lumecav', date: '09/09/2026 14:32', motorise: true,
  points: { 'structure.coques': 'signale', 'accessoires.chargeur_cable': 'signale', 'proprete.nettoyage_fait': 'ok' },
  saisies: { niveau_batterie: 62 },
  precisions: { 'accessoires.chargeur_cable': 'Manquant', 'accessoires.sac': 'Endommagé' },
  reponses: { nouveau_dommage: 'Oui', pret_relocation: 'Non', pret_relocation_raisons: ['Réparation nécessaire'] },
  photos: { 'structure.coques': 'https://exemple.test/p1.jpg', 'Vue générale — face': 'https://exemple.test/g1.jpg' },
  horodatages: { structure: '09/09/2026 14:35' },
  conclusion: 'Réserves — dommage ou élément manquant constaté',
  retenue: { lignes: ['rayure'], total: 60 },
};
const bl = EDL.blocs(etat);
check('le rendu commence par le titre du questionnaire', bl[0][0] === 'titre' && bl[0][1] === RETOUR.titre);
// 8 sections du questionnaire + conclusion + annexe photos + retenue sur caution.
check('les 8 sections sont rendues', bl.filter(b => b[0] === 'section').length === 8 + 3);
const plat = JSON.stringify(bl);
check('un point signale porte « À signaler »', plat.includes('À signaler'));
check('un point non renseigne prend sa valeur par defaut',
  bl.some(b => b[0] === 'cle' && b[1] === 'OK' && String(b[2]).startsWith('Structure / châssis')));
check('la photo du point signale est citee', plat.includes('https://exemple.test/p1.jpg'));
// Le decompte remplace l'ancienne liste des 11 vues : la fiche dit combien de photos de
// reference existent, sans les enumerer (Gauthier, 09/09).
check('le decompte des photos de reference est exact (1 sur 11 dans ce jeu)',
  plat.includes('1 / 11 prises'));
check('le niveau de batterie releve apparait', plat.includes('62 %'));
check('la precision « Manquant » suit son accessoire signale', plat.includes('Manquant'));
/* Le piege attrape en ecrivant ce test : un operateur qui coche « Endommagé » puis
 * repasse le point a OK. La precision ne doit PAS survivre dans le document. */
check('une precision sur un point repasse a OK ne sort pas', !plat.includes('Endommagé'));
check('la raison du « pas prêt » est rendue', plat.includes('Réparation nécessaire'));
check('la retenue proposee apparait', plat.includes('Total proposé') && plat.includes('60 €'));
// Sans dommage, aucune section retenue : « Retenue : 0 € » sur un retour propre inquiete
// un client pour rien.
check('pas de section retenue quand il n\'y a rien a retenir',
  !JSON.stringify(EDL.blocs({ ...etat, retenue: null })).includes('Retenue sur caution'));
check('modele non motorise : la batterie ne figure pas au document',
  !JSON.stringify(EDL.blocs({ ...etat, motorise: false })).includes('Niveau de batterie'));

const { pdf } = require('./pdf.js');
const doc = pdf(bl, { titre: 'État des lieux retour' });
check('le PDF se genere sans exception', Buffer.isBuffer(doc) && doc.length > 1000);
const tmp = path.join(require('os').tmpdir(), `exo-edl-${process.pid}.pdf`);
fs.writeFileSync(tmp, doc);
try {
  const texte = require('child_process').execFileSync('pdftotext', ['-enc', 'UTF-8', tmp, '-'], { encoding: 'utf8' });
  check('la reference se relit dans le PDF', texte.includes('LOC-2026-014'));
  check('le point signale se relit', texte.includes('À signaler'));
  check('« châssis » se relit avec ses accents', texte.includes('châssis'));
  check('la conclusion se relit', texte.includes('Réserves'));
  check('le total de retenue se relit', /60 €/.test(texte));
} catch (e) {
  if (e.code === 'ENOENT') console.log('  SAUTE : pdftotext indisponible, relecture non faite.');
  else throw e;
}
fs.rmSync(tmp, { force: true });

console.log('\n# etape Commentaire (Gauthier + Lukasz, 09/09)');
/* Le compromis entre les deux documents : le questionnaire du 30/08 interdit tout texte,
 * la fiche papier porte une colonne « Observations ». Le commentaire n'existe donc QUE
 * sur un point signale, et n'est jamais obligatoire. Un retour sans defaut ne demande
 * toujours aucun texte nulle part, ce qui etait la consigne d'origine. */
check('le libelle est celui demande', COMMENTAIRE.libelle === 'Un commentaire ?');
check('le commentaire n\'est jamais obligatoire', COMMENTAIRE.obligatoire === false);

const avecCommentaire = EDL.blocs({
  ...etat,
  commentaires: {
    'structure.coques': 'Rayure de 3 cm sur la coque droite, déjà présente ?',
    'sangles.harnais': 'commentaire sur un point OK, ne doit pas sortir',
  },
});
const platCom = JSON.stringify(avecCommentaire);
check('le commentaire d\'un point signale figure au document', platCom.includes('Rayure de 3 cm'));
// Meme garde que la precision : un operateur qui commente puis repasse le point a OK ne
// doit pas laisser son commentaire dans une fiche qui peut justifier une retenue.
check('un commentaire sur un point OK ne sort pas', !platCom.includes('ne doit pas sortir'));
check('sans commentaire, rien ne change',
  JSON.stringify(EDL.blocs({ ...etat, commentaires: {} })) === JSON.stringify(EDL.blocs(etat)));

console.log('\n# photos : annexe des points signales uniquement');
/* Gauthier, 09/09 : « Les photos n'ont pas besoin d'être incluses dans le cas d'un retour
 * ok. On peut inclure en annexe les photos prises dans le "à signaler" ». Les 11 photos
 * generales restent prises et conservees (elles deviennent la reference du prochain
 * controle), elles n'entrent simplement pas dans la fiche. */
check('les 11 vues generales ne sont plus listees une par une',
  !plat.includes('Jambe droite — face intérieure'));
check('le document dit seulement combien de photos de reference existent',
  plat.includes('Photos de référence'));
check('l\'annexe reprend la photo du point signale',
  plat.includes('Annexe photos') && plat.includes('https://exemple.test/p1.jpg'));

// Retour sans le moindre defaut : aucune annexe, la section n'existe pas du tout.
const toutOk = EDL.blocs({
  sens: 'retour', reference: 'LOC-2026-020', serie: 'HS-X-0050', motorise: true,
  conclusion: 'Matériel conforme — aucun nouveau dommage',
});
check('retour sans defaut : aucune annexe photos', !JSON.stringify(toutOk).includes('Annexe photos'));
check('retour sans defaut : aucune retenue', !JSON.stringify(toutOk).includes('Retenue sur caution'));

console.log('\n# depuisEnregistrement : traduit un enregistrement Airtable en objet blocs()');
/* La fonction que la route serveur appelle vraiment (server.js, rendreEtatDesLieux). Rien
 * ne saisit encore dans cette table, donc aucun test bout-en-bout contre un enregistrement
 * REEL n'existe : ceci verifie la traduction en isolation, avec des enregistrements
 * fabriques au format exact de create-etats-des-lieux-table.js. */
const enr = (f) => ({ 'Sens': 'Retour', 'N° de série': 'HS-X-0042', 'Modèle': 'Hypershell X Pro', ...f });

let d = EDL.depuisEnregistrement(enr({ 'Réponses': '' }), 'LOC-2026-014');
check('Réponses vide ou absent ne fait pas planter', d.sens === 'retour');
check('la reference vient de l\'appelant (Location liee), pas de la colonne', d.reference === 'LOC-2026-014');
check('sans reference passee, repli sur la colonne', EDL.depuisEnregistrement(enr({ 'Référence': 'X' })).reference === 'X');

d = EDL.depuisEnregistrement(enr({ 'Réponses': '{n\'est pas du json' }));
check('un JSON casse dans Réponses ne fait pas planter la traduction (rend un objet vide)', d.serie === 'HS-X-0042');

d = EDL.depuisEnregistrement(enr({ 'Sens': 'Aller' }));
check('« Aller » devient « aller »', d.sens === 'aller');
d = EDL.depuisEnregistrement(enr({}));
check('tout ce qui n\'est pas explicitement « Aller » est un retour', d.sens === 'retour');

console.log('\n# depuisEnregistrement : la retenue suit la meme regle que MAIL 8/9');
// Meme principe que varsCaution (rental.js, test-caution-vars.js) : le VALIDE prime sur
// le PROPOSE. Deux sources de la meme regle qui divergeraient serait pire que l'une des
// deux fautive seule, un operateur les croirait forcement d'accord.
d = EDL.depuisEnregistrement(enr({}));
check('aucune retenue : le bloc retenue est absent, pas a zero', d.retenue === null);
d = EDL.depuisEnregistrement(enr({ 'Retenue proposée': 170 }));
check('propose seul : le total est celui propose', d.retenue.total === 170);
check('propose seul : le libelle dit « non validée »', /non validée/.test(d.retenue.libelle));
d = EDL.depuisEnregistrement(enr({ 'Retenue proposée': 170, 'Retenue validée': 60 }));
check('les deux presents : le valide gagne', d.retenue.total === 60);
check('les deux presents : le libelle dit « validée »', d.retenue.libelle === 'Retenue validée');
d = EDL.depuisEnregistrement(enr({ 'Retenue proposée': 170, 'Retenue validée': 0 }));
check('une validation a 0 est prise en compte, ce n\'est pas une absence', d.retenue.total === 0);

console.log('\n# depuisEnregistrement : les colonnes priment sur Réponses en cas de conflit');
/* Les colonnes sont la source AUTORITAIRE (filtrable, comparable). Un JSON Réponses qui
 * contredirait la colonne — ligne modifiee a la main dans Airtable, bug d'ecriture futur —
 * ne doit pas gagner : une reference fausse casserait la reprise de l'etat precedent du
 * meme numero de serie. */
d = EDL.depuisEnregistrement(enr({
  'N° de série': 'HS-X-0042',
  'Réponses': JSON.stringify({ serie: 'HS-X-FAUX', points: { 'structure.coques': 'signale' } }),
}));
check('la colonne N° de série gagne sur celle du JSON', d.serie === 'HS-X-0042');
check('le detail du JSON (points) traverse quand meme', d.points['structure.coques'] === 'signale');

console.log('\n# rendu bout en bout : enregistrement Airtable -> blocs -> PDF');
const enrComplet = enr({
  'Référence': 'LOC-2026-014', 'Statut': 'Validé', 'Contrôlé par': 'Lumecav',
  'Date du contrôle': '09/09/2026 14:32', 'Motorisé': true, 'Niveau batterie': 61,
  'Conclusion': 'Réserves — dommage ou élément manquant constaté',
  'Retenue validée': 170,
  'Réponses': JSON.stringify({
    points: { 'structure.coques': 'signale' },
    photos: { 'structure.coques': 'https://exemple.test/p1.jpg' },
    retenue: { lignes: ['rayure'] },
  }),
});
const docEnr = require('./pdf.js').pdf(EDL.blocs(EDL.depuisEnregistrement(enrComplet, 'LOC-2026-014')), { titre: 'Test' });
check('le PDF se genere depuis un enregistrement Airtable sans exception', Buffer.isBuffer(docEnr) && docEnr.length > 500);
const tmpEnr = path.join(require('os').tmpdir(), `exo-edl-enr-${process.pid}.pdf`);
fs.writeFileSync(tmpEnr, docEnr);
try {
  const texteEnr = require('child_process').execFileSync(
    'pdftotext', ['-enc', 'UTF-8', tmpEnr, '-'], { encoding: 'utf8' });
  check('la reference (colonne, pas Réponses) se relit dans le PDF final', texteEnr.includes('LOC-2026-014'));
  check('le niveau de batterie de la colonne se relit', texteEnr.includes('61 %'));
  check('la retenue validee se relit (170, pas une proposition)', /Retenue validée[\s\S]*170 €/.test(texteEnr));
} catch (e) {
  if (e.code === 'ENOENT') console.log('  SAUTE : pdftotext indisponible.');
  else throw e;
}
fs.rmSync(tmpEnr, { force: true });

console.log('\n# fiche() : le document dans le PLAN de la fiche papier (09/09, correction Saad)');
/* blocs() (teste plus haut) n'est pas le document demande : Gauthier a envoye sa fiche
 * papier comme reference du fichier a produire, et le premier rendu de fiche() ne la
 * suivait pas. fiche() est la fonction qui compte a partir d'ici. Source verbatim :
 * docs/sources/fiche-etat-des-lieux-papier.md. */
const MDF = fs.readFileSync(path.join(__dirname, 'docs', 'sources', 'fiche-etat-des-lieux-papier.md'), 'utf8');

const etatFiche = {
  reference: 'LOC-2026-014', serie: 'HS-X-0042', modele: 'Hypershell X Pro',
  client: 'Isabelle Yung Serac', telephone: '06 12 34 56 78', email: 'isabelle@exemple.test',
  contratCommande: '#1019', dateDepartEffective: '01/09/2026', dateRetourEffective: '08/09/2026',
  dateDepartPrevue: '01/09/2026', dateRetourPrevue: '08/09/2026', dureeJours: 7,
  controleParRetour: 'Lumecav', date: '09/09/2026 14:32', motorise: true,
  points: {
    'structure.coques': 'signale',
    'batterie.chargeur': 'signale', 'batterie.cable': 'signale',
    'proprete.nettoyage_fait': 'ok',
  },
  precisions: { 'batterie.chargeur': 'Manquant' },
  photos: { 'structure.coques': 'https://exemple.test/coques.jpg', 'batterie.cable': 'https://exemple.test/cable.jpg' },
  saisies: { niveau_batterie: 61 },
  reponses: { pret_relocation: 'Non', pret_relocation_raisons: ['Accessoire / pièce manquante'] },
  // Doit matcher MOT POUR MOT une option de RETOUR.conclusion.options (voir fiche()) :
  // c'est une comparaison de chaine, pas une recherche floue.
  conclusion: 'Réserves — dommage ou élément manquant constaté',
  retenue: { lignes: ['rayure', 'cable'], total: 70, libelle: 'Retenue proposée (non validée)' },
  depart: { points: {}, saisies: { niveau_batterie: 88 } },
};
const flat = EDL.fiche(etatFiche);

// Aides pour lire la nouvelle forme de bloc (bandeau/sousbandeau/tableau, voir pdf.js) :
// un « tableau » est ['tableau', { colonnes, entetes?, aligne? }, lignes], et une cellule
// est soit du texte, soit { texte, gras }, soit { case: bool } pour une case a cocher.
const tranche = (arr, debut, fin) => {
  const i0 = arr.findIndex(b => b[0] === 'bandeau' && b[1].startsWith(debut));
  const i1 = fin ? arr.findIndex(b => b[0] === 'bandeau' && b[1].startsWith(fin)) : -1;
  return arr.slice(i0, i1 === -1 ? arr.length : i1);
};
const texteCase = (v) => (v && typeof v === 'object' && v.texte !== undefined ? v.texte : v);

console.log('\n# en-tete : les 13 champs de la fiche papier, mot pour mot');
const tabEntete = flat.find(b => b[0] === 'tableau');
for (const [, libelle] of [
  ['telephone', 'Téléphone'], ['email', 'E-mail'], ['modele', "Modèle d'exosquelette"],
  ['serie', 'N° de série'], ['client', 'Client (nom / société)'],
  ['dateDepartEffective', 'Date départ effective'], ['controleParDepart', 'Contrôlé par (départ)'],
  ['contratCommande', 'N° de contrat / commande'], ['dateRetourEffective', 'Date retour effective'],
  ['controleParRetour', 'Contrôlé par (retour)'], ['dateDepartPrevue', 'Date départ prévue'],
  ['dateRetourPrevue', 'Date retour prévue'], ['dureeJours', 'Durée (jours)'],
]) {
  check(`en-tete · « ${libelle} » verbatim de la fiche papier`, MDF.includes(libelle));
  check(`en-tete · « ${libelle} » est bien rendu`, tabEntete[2].some(row => texteCase(row[0]) === libelle));
}

console.log('\n# les 9 sections numerotees de la fiche sont presentes, dans l\'ordre');
const titresBandeaux = flat.filter(b => b[0] === 'bandeau').map(b => b[1]);
const numeros = titresBandeaux.filter(t => /^\d+\./.test(t)).map(t => Number(t.match(/^(\d+)\./)[1]));
check('sections 2 a 10 toutes presentes (motorise=true)',
  [2, 3, 4, 5, 6, 7, 8, 9, 10].every(n => numeros.includes(n)));
check('les numeros de section sont dans l\'ordre croissant',
  numeros.every((n, i) => i === 0 || n >= numeros[i - 1]));
// Le titre rendu utilise « : » (regle globale : jamais d'em dash dans le contenu ecrit),
// la fiche papier source (transcription verbatim) garde son em dash d'origine : le
// verbatim se verifie sur les MOTS, pas sur ce seul signe de ponctuation.
check('section 2 verbatim (mots)', titresBandeaux.includes('2. Contrôle général : structure et mécanique')
  && MDF.includes('Contrôle général') && MDF.includes('structure et mécanique'));
check('section 8 verbatim (barème, art. 12)',
  titresBandeaux.includes('8. Barème de dommages : rappel contractuel (art. 12)'));

console.log('\n# aucune section 11 : la signature client est retiree, decision du 09/09');
check('pas de section 11 « Traçabilité et signatures »', !numeros.includes(11));
const platFiche = JSON.stringify(flat);
check('aucune mention du client qui signe', !/reconnais l.{0,3}état du matériel/i.test(platFiche));
check('« Contrôlé par » remplace les blocs de signature technicien, deja dans l\'en-tete',
  tabEntete[2].some(row => texteCase(row[0]) === 'Contrôlé par (retour)'));

console.log('\n# les sections 2 a 5 comparent depart et retour, deux tableaux empiles');
const section2 = tranche(flat, '2.', '3.');
const tabsSection2 = section2.filter(b => b[0] === 'tableau');
const entetesAttendus = ['Point de contrôle', 'OK', 'À signaler', 'Observations'];
check('section 2 : deux tableaux (AU DÉPART puis AU RETOUR)', tabsSection2.length === 2);
check('section 2 : sous-bandeaux AU DÉPART / AU RETOUR, dans l\'ordre',
  section2.filter(b => b[0] === 'sousbandeau').map(b => b[1]).join('|') === 'AU DÉPART|AU RETOUR');
check('section 2 : en-tete Point de contrôle / OK / À signaler / Observations',
  tabsSection2.every(t => JSON.stringify(t[1].entetes) === JSON.stringify(entetesAttendus)));
check('section 2 : 5 points par tableau (depart et retour)',
  tabsSection2.every(t => t[2].length === 5));
// etatFiche.depart existe (rappel d'une location precedente) sans rien de signale : chaque
// point y est donc OK par defaut. Seul le point « coques » est signale, au RETOUR seulement.
const [tabDepart2, tabRetour2] = tabsSection2;
const ligneCoquesDepart = tabDepart2[2].find(r => r[0].startsWith('Pièces plastiques et coques'));
const ligneCoquesRetour = tabRetour2[2].find(r => r[0].startsWith('Pièces plastiques et coques'));
check('un point signale au retour se distingue du depart, propre',
  ligneCoquesDepart[1].case === true && ligneCoquesDepart[2].case === false
  && ligneCoquesRetour[1].case === false && ligneCoquesRetour[2].case === true);
check('le point signale porte son observation (photo)',
  ligneCoquesRetour[3].includes('https://exemple.test/coques.jpg'));

console.log('\n# premiere location du numero de serie : pas de rappel possible, aucune case cochee en depart');
const flatSansDepart = EDL.fiche({ ...etatFiche, depart: undefined });
const tabDepartVide = tranche(flatSansDepart, '2.', '3.').filter(b => b[0] === 'tableau')[0];
check('sans depart connu, ni OK ni À signaler ne sont coches (pas de « OK » invente)',
  tabDepartVide[2].every(r => r[1].case === false && r[2].case === false));

console.log('\n# section 4 : motorise uniquement, fusion chargeur+cable, niveau de charge');
const section4 = tranche(flat, '4.', '5.');
const tabsSection4 = section4.filter(b => b[0] === 'tableau');
const [, tabRetour4] = tabsSection4;
const lignesFusionRetour = tabRetour4[2].filter(r => /^Chargeur et câble/.test(r[0]));
check('chargeur + câble : UNE seule ligne fusionnee, pas deux', lignesFusionRetour.length === 1);
check('la fusion est signalee (au moins un des deux points signale l\'est)', lignesFusionRetour[0][2].case === true);
check('niveau de charge : depart et retour affiches separement (88 % / 61 %)',
  section4.some(b => b[0] === 'ligne' && /Niveau de charge \(départ\) : 88 %/.test(b[1]))
  && section4.some(b => b[0] === 'ligne' && /Niveau de charge \(retour\) : 61 %/.test(b[1])));
check('la note sur la recharge est verbatim',
  section4.some(b => b[0] === 'ligne' && /Pas de recharge exigée/.test(b[1]))
  && MDF.includes('Pas de recharge exigée du client au retour'));

const ficheSansMoteur = EDL.fiche({ ...etatFiche, motorise: false });
check('modele non motorise : la section 4 disparait entierement',
  !ficheSansMoteur.some(b => b[0] === 'bandeau' && b[1].startsWith('4.')));

console.log('\n# section 5 : chargeur/cable pas redemande, deja couvert section 4');
const tabsSection5 = tranche(flat, '5.', '6.').filter(b => b[0] === 'tableau');
check('section 5 : 4 points seulement (pas 5), chargeur_cable omis',
  tabsSection5.every(t => t[2].length === 4));
check('aucune mention de "Chargeur" en section 5',
  !tabsSection5.some(t => t[2].some(r => /[Cc]hargeur/.test(r[0] || ''))));

console.log('\n# section 6 : retour uniquement, pas de colonne depart');
const section6 = tranche(flat, '6.', '7.');
const tabsSection6 = section6.filter(b => b[0] === 'tableau');
check('section 6 : un seul tableau (pas de comparaison depart/retour)', tabsSection6.length === 1);
check('section 6 : 4 lignes (3 points + la question pret-relocation)', tabsSection6[0][2].length === 4);
check('« pas prêt » cite sa raison', tabsSection6[0][2].some(r => /Accessoire \/ pièce manquante/.test(r[3] || '')));

console.log('\n# section 7 : comparatif, uniquement les points signales, sans doublon de fusion');
const tabSection7 = tranche(flat, '7.', '8.').find(b => b[0] === 'tableau');
// 2 points signales dans ce jeu : structure.coques, et la fusion chargeur+cable (1 ligne).
check('section 7 : exactement 2 zones (pas 3, la fusion ne double pas)', tabSection7[2].length === 2);
check('section 7 : le libelle fusionne est celui de la fiche, pas celui du questionnaire',
  tabSection7[2].some(r => /^Chargeur et câble : présents, fonctionnels, non endommagés$/.test(r[0])));
check('section 7 : « Nouveau dommage » et « Photo prise » coches (rien de deja connu au depart)',
  tabSection7[2].every(r => r[3].case === true && r[4].case === true));

const etatPropre = { reference: 'X', serie: 'Y', motorise: true, points: {}, conclusion: 'Matériel conforme — aucun nouveau dommage' };
check('retour sans aucun defaut : section 7 absente',
  !EDL.fiche(etatPropre).some(b => b[0] === 'bandeau' && b[1].startsWith('7.')));

console.log('\n# section 8 (bareme) toujours presente, section 9 (retenue) seulement si due');
const ficheP = EDL.fiche(etatPropre);
const tabBaremeP = tranche(ficheP, '8.', '9.').find(b => b[0] === 'tableau');
check('section 8 : toujours les 6 lignes du bareme, meme sur un retour propre', tabBaremeP[2].length === 6);
check('section 9 absente sur un retour propre',
  !ficheP.some(b => b[0] === 'bandeau' && b[1].startsWith('9.')));
const tabFrais = tranche(flat, '9.', '10.').find(b => b[0] === 'tableau');
check('section 9 presente et totalisee quand une retenue existe',
  !!tabFrais && tabFrais[2].some(r => texteCase(r[0]).startsWith('TOTAL') && texteCase(r[1]) === '70 €'));

console.log('\n# section 10 : conclusion cochee, doit matcher le champ Airtable au caractere pres');
const tabConclusion = tranche(flat, '10.').find(b => b[0] === 'tableau');
check('la case "Réserves" (2e option) est cochee, les deux autres non',
  tabConclusion[2][0][0].case === false
  && tabConclusion[2][1][0].case === true
  && tabConclusion[2][2][0].case === false);

console.log('\n# fiche() se rend en PDF et se relit');
const docFiche = require('./pdf.js').pdf(flat, { titre: 'Fiche', marque: EDL.MARQUE_FICHE });
check('le PDF de la fiche se genere', Buffer.isBuffer(docFiche) && docFiche.length > 2000);
const brutFiche = docFiche.toString('latin1');
check('le PDF contient des bandeaux colores en bleu de marque (remplissage)',
  /0\.188 0\.486 0\.976 rg/.test(brutFiche));
check('le PDF contient des cases a cocher tracees (rectangles)',
  (brutFiche.match(/ re S\n/g) || []).length >= 20);
const tmpFiche = path.join(require('os').tmpdir(), `exo-fiche-${process.pid}.pdf`);
fs.writeFileSync(tmpFiche, docFiche);
try {
  const texteFiche = require('child_process').execFileSync(
    'pdftotext', ['-enc', 'UTF-8', tmpFiche, '-'], { encoding: 'utf8' });
  check('le titre de la fiche se relit', texteFiche.includes("Fiche d'état des lieux"));
  check('la marque EXOBOOST et le titre de document sont dans l\'en-tete de page',
    texteFiche.includes('EXOBOOST') && texteFiche.includes("FICHE D'ÉTAT DES LIEUX"));
  check('le nom du client se relit', texteFiche.includes('Isabelle Yung Serac'));
  check('la section 8 (bareme) se relit avec ses 6 montants',
    ['60 €', '100 €', '180 €', '400 €', '10 €', '140 €'].every(m => texteFiche.includes(m)));
  check('le total de retenue (70 €) se relit', texteFiche.includes('70 €'));
  check('aucune mention de signature client dans le texte final',
    !/reconnais/i.test(texteFiche));
} catch (e) {
  if (e.code === 'ENOENT') console.log('  SAUTE : pdftotext indisponible.');
  else throw e;
}
fs.rmSync(tmpFiche, { force: true });

console.log(`\n${ok} verifications OK.`);
