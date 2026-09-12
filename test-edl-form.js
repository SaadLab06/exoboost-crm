/* Verifie la logique de saisie de l'etat des lieux (public/edl-form.js).
 *
 * Le rendu DOM n'est pas teste ici : il n'y a pas de navigateur dans ce harnais, et le
 * construire n'apprendrait rien. Ce qui est teste est ce qui peut produire un DOCUMENT
 * FAUX : les regles de validation d'une section, le calcul de la retenue, et la
 * traduction vers les colonnes Airtable. Une erreur la-dedans se retrouve telle quelle
 * dans une piece qui peut servir dans un litige sur une caution.
 *
 * Usage : node test-edl-form.js
 */
'use strict';
const assert = require('assert');
const EDL = require('./public/etat-des-lieux.js');
const F = require('./public/edl-form.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

const ctx = { motorise: true, sens: 'retour' };
const section = (id) => EDL.RETOUR.sections.find(s => s.id === id);

console.log('# etat initial : rien de pre-rempli sauf les reponses a defaut explicite');
const vide = F.etatInitial(EDL.RETOUR, ctx);
check('aucun point pre-rempli (un point absent vaut son defaut, regle de blocs())',
  Object.keys(vide.points).length === 0);
check('les questions prennent leur defaut du document',
  vide.reponses.nouveau_dommage === 'Non' && vide.reponses.pret_relocation === 'Oui');
check('les conteneurs existent tous (pas de undefined a la premiere ecriture)',
  ['points', 'saisies', 'precisions', 'commentaires', 'photos', 'horodatages']
    .every(k => vide[k] && typeof vide[k] === 'object'));

console.log('\n# validation : un point signale exige une photo');
const s1 = section('structure');
check('section intacte : rien ne manque', F.manquePourValider(s1, vide).length === 0);
const sansPhoto = { ...vide, points: { 'structure.coques': 'signale' } };
check('point signale sans photo : bloque', F.manquePourValider(s1, sansPhoto).length === 1);
check('le message nomme le point concerne',
  /Pièces|Coques|coques/i.test(F.manquePourValider(s1, sansPhoto)[0]));
const avecPhoto = { ...sansPhoto, photos: { 'structure.coques': 'https://x.test/1.jpg' } };
check('photo fournie : ca passe', F.manquePourValider(s1, avecPhoto).length === 0);

console.log('\n# validation : une section a precision l\'exige en plus de la photo');
const s4 = section('accessoires');
// « chargeur_cable » et pas « cable » : le point « cable » seul vit dans la section
// batterie, celle-ci porte le couple chargeur+cable. La cle est `${section}.${point}`,
// une cle qui ne correspond a aucun point de la section serait ignoree en silence.
check('le point vise existe bien dans cette section',
  s4.points.some(p => p.id === 'chargeur_cable'));
const accSignale = {
  ...vide,
  points: { 'accessoires.chargeur_cable': 'signale' },
  photos: { 'accessoires.chargeur_cable': 'https://x.test/c.jpg' },
};
check('photo seule ne suffit pas quand la section porte `precision`',
  F.manquePourValider(s4, accSignale).some(m => /Précision/.test(m)));
const accComplet = { ...accSignale, precisions: { 'accessoires.chargeur_cable': 'Manquant' } };
check('photo + precision : ca passe', F.manquePourValider(s4, accComplet).length === 0);

console.log('\n# validation : les onze photos generales sont toutes obligatoires');
const sPhotos = section('photos');
check('aucune photo : les onze sont reclamees',
  F.manquePourValider(sPhotos, vide).length === sPhotos.photos.length);
const dixSurOnze = { ...vide, photos: {} };
sPhotos.photos.slice(0, 10).forEach(n => { dixSurOnze.photos[n] = 'https://x.test/p.jpg'; });
check('dix sur onze : bloque encore, et ne nomme que celle qui manque',
  F.manquePourValider(sPhotos, dixSurOnze).length === 1
  && F.manquePourValider(sPhotos, dixSurOnze)[0].includes(sPhotos.photos[10]));

console.log('\n# prises de vue : une par ecran, on reprend la ou ca manque');
// Le parcours affiche UNE photo a la fois (« comme les applications », Lukas 12/09).
// photoDepart dit sur laquelle atterrir : a l'entree, au retour par « Precedent », et
// surtout a la reprise d'un brouillon interrompu au milieu des onze.
check('serie vierge : on demarre a la premiere', F.photoDepart(sPhotos, vide) === 0);
check('brouillon repris : on atterrit sur la premiere qui manque',
  F.photoDepart(sPhotos, dixSurOnze) === 10);
const troisFaites = { ...vide, photos: {} };
sPhotos.photos.slice(0, 3).forEach(n => { troisFaites.photos[n] = 'https://x.test/p.jpg'; });
check('trois faites : on reprend a la quatrieme', F.photoDepart(sPhotos, troisFaites) === 3);
const toutes = { ...vide, photos: {} };
sPhotos.photos.forEach(n => { toutes.photos[n] = 'https://x.test/p.jpg'; });
check('serie complete : on reste sur la derniere, pas hors du tableau',
  F.photoDepart(sPhotos, toutes) === sPhotos.photos.length - 1);
check('section sans photos : index zero', F.photoDepart(section('proprete'), vide) === 0);
check('section absente : index zero, pas de plantage', F.photoDepart(null, vide) === 0);

console.log('\n# validation : un point laisse « À valider » ne bloque pas');
// nettoyage_fait se coche apres le controle : l'exiger ici ferait signer un nettoyage
// qui n'a pas encore eu lieu (commentaire du questionnaire, section proprete).
const sProprete = section('proprete');
check('« À valider » n\'est pas un blocage', F.manquePourValider(sProprete, vide).length === 0);
check('le point concerne a bien ATTENTE pour defaut',
  sProprete.points.find(p => p.id === 'nettoyage_fait').defaut === EDL.ATTENTE);

console.log('\n# retenue : somme du bareme, jamais inventee');
check('aucune ligne : zero', F.retenueProposee([]) === 0);
check('rayure (60) + cable (10) = 70', F.retenueProposee(['rayure', 'cable']) === 70);
check('un id inconnu ne fait pas planter et ne compte pas', F.retenueProposee(['nawak']) === 0);
check('chaque montant vient du bareme partage, pas d\'une copie locale',
  F.retenueProposee(['batterie']) === EDL.BAREME.find(b => b.id === 'batterie').montant);

console.log('\n# reference lisible');
check('prefixe LOC- retire', F.reference('LOC-2026-014', 'retour') === 'EDL-2026-014-R');
check('sens aller marque A', F.reference('LOC-2026-014', 'aller') === 'EDL-2026-014-A');
check('sans reference, un identifiant reste produit', F.reference('', 'retour') === 'EDL-SANS-REF-R');

console.log('\n# champs Airtable : ce que la saisie ecrit reellement');
const plein = {
  ...vide,
  sens: 'retour', serie: 'HS-X-0042', modele: 'Hypershell X Pro', controleur: 'Lumecav',
  motorise: true, date: '2026-09-09T14:32:00.000Z',
  points: { 'structure.coques': 'signale' },
  photos: { 'structure.coques': 'https://x.test/1.jpg' },
  saisies: { niveau_batterie: 61 },
  reponses: { nouveau_dommage: 'Oui', pret_relocation: 'Non', pret_relocation_raisons: ['Réparation nécessaire'] },
  conclusion: 'Réserves — dommage ou élément manquant constaté',
  retenue: { lignes: ['rayure', 'cable'], total: 70 },
};
const champs = F.champsAirtable(plein, {
  refLocation: 'LOC-2026-014', locationId: 'recLOC1', machineId: 'recFLO1', statut: 'Validé',
});
check('Sens et Statut', champs['Sens'] === 'Retour' && champs['Statut'] === 'Validé');
check('les liens Airtable sont des tableaux d\'id',
  Array.isArray(champs['Location']) && champs['Location'][0] === 'recLOC1'
  && champs['Machine'][0] === 'recFLO1');
check('le niveau de batterie part en nombre, pas en chaine', champs['Niveau batterie'] === 61);
check('« Nouveau dommage » est un booleen pour la case Airtable', champs['Nouveau dommage'] === true);
check('la retenue PROPOSEE est celle du bareme', champs['Retenue proposée'] === 70);
check('sans saisie manuelle, aucune « Retenue validée » n\'est ecrite (vide = proposition acceptee)',
  champs['Retenue validée'] === undefined);
check('la conclusion est reprise telle quelle, elle doit matcher le singleSelect',
  EDL.RETOUR.conclusion.options.includes(champs['Conclusion']));

const champsValides = F.champsAirtable({ ...plein, retenueValidee: '40' }, { refLocation: 'X', statut: 'Validé' });
check('un montant saisi a la main part en « Retenue validée », sans ecraser la proposition',
  champsValides['Retenue validée'] === 40 && champsValides['Retenue proposée'] === 70);

console.log('\n# le JSON Réponses est exactement ce que le PDF sait relire');
const json = JSON.parse(champs['Réponses']);
check('les cles attendues par depuisEnregistrement sont toutes la',
  ['points', 'saisies', 'precisions', 'commentaires', 'reponses', 'photos', 'horodatages', 'retenue']
    .every(k => k in json));
// La preuve qui compte : le PDF se genere depuis ce qui a ete ecrit, sans intermediaire.
const recSimule = { ...champs, id: 'recEDL1' };
const donnees = EDL.depuisEnregistrement(recSimule, { referenceLocation: 'LOC-2026-014' });
check('depuisEnregistrement relit la saisie sans rien perdre',
  donnees.points['structure.coques'] === 'signale'
  && donnees.saisies.niveau_batterie === 61
  && donnees.retenue.total === 70);
const blocs = EDL.fiche(donnees);
check('la fiche se construit depuis une saisie reelle', Array.isArray(blocs) && blocs.length > 20);
const doc = require('./pdf.js').pdf(blocs, { titre: 'T', marque: EDL.MARQUE_FICHE });
check('et se rend en PDF', Buffer.isBuffer(doc) && doc.length > 2000);

console.log('\n# reprise d\'un brouillon');
const repris = F.reprendre(recSimule, EDL.RETOUR, ctx);
check('les points saisis sont retrouves', repris.points['structure.coques'] === 'signale');
check('les reponses aussi', repris.reponses.pret_relocation === 'Non');
check('les metadonnees viennent des colonnes', repris.serie === 'HS-X-0042' && repris.controleur === 'Lumecav');
const casse = F.reprendre({ 'Réponses': '{ pas du json' }, EDL.RETOUR, ctx);
check('un JSON casse rouvre une saisie vide au lieu de rendre la fiche inouvrable',
  casse && Object.keys(casse.points).length === 0);

console.log('\n# preparation du carton (sens aller) : meme machinerie, autre questionnaire');
const videAller = F.etatInitial(EDL.PREPARATION, { motorise: true, sens: 'aller' });
check('la preparation n\'a aucune question a defaut', Object.keys(videAller.reponses).length === 0);
const champsAller = F.champsAirtable({ ...videAller, sens: 'aller', serie: 'HS-1' }, { refLocation: 'LOC-1' });
check('Sens = Aller', champsAller['Sens'] === 'Aller');
check('« Nouveau dommage » n\'est pas ecrit pour un aller (la question n\'existe pas)',
  champsAller['Nouveau dommage'] === undefined);
check('la reference porte le suffixe A', champsAller['Référence'] === 'EDL-1-A');

console.log(`\n${ok} verifications OK.`);
