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

console.log(`\n${ok} verifications OK.`);
