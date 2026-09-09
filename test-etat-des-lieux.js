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
const { ALLER, RETOUR, BAREME, sections, points, OK, ATTENTE } = EDL;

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

console.log('\n# etat des lieux aller');
check('9 points a la preparation du carton', ALLER.sections[0].points.length === 9);
// Ces neuf libelles etaient en dur dans la chronologie de public/app.js. Le test garde
// les deux en phase : si app.js cesse de lire le module, la ligne disparait de la liste.
const appjs = fs.readFileSync(path.join(__dirname, 'public', 'app.js'), 'utf8');
check('app.js ne redeclare plus les 9 points en dur',
  !appjs.includes("'Batterie chargée à 100 %', 'Appareil fonctionnel"));
for (const p of ALLER.sections[0].points) {
  check(`aller · « ${p.libelle} »`, typeof p.libelle === 'string' && p.libelle.length > 3);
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
check('les 8 sections sont rendues', bl.filter(b => b[0] === 'section').length === 8 + 2); // + conclusion + retenue
const plat = JSON.stringify(bl);
check('un point signale porte « À signaler »', plat.includes('À signaler'));
check('un point non renseigne prend sa valeur par defaut',
  bl.some(b => b[0] === 'cle' && b[1] === 'OK' && String(b[2]).startsWith('Structure / châssis')));
check('la photo du point signale est citee', plat.includes('https://exemple.test/p1.jpg'));
check('les 10 photos generales manquantes sont signalees comme telles',
  (plat.match(/photo manquante/g) || []).length === 10);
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

console.log(`\n${ok} verifications OK.`);
