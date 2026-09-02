/* Les 18 modeles Email/SMS du document V15 de Gauthier, mis a la forme d'une fiche
 * MODELES MESSAGES.
 *
 * Ce module existe pour une seule raison : deux scripts ont besoin des memes fiches et
 * la regle de nommage ne doit pas exister en double. `seed-modeles-v15.js` les ECRIT
 * dans Airtable, `build-review.js --v15` les injecte dans l'apercu html sans rien
 * ecrire nulle part. Si le nom change ici, les deux suivent.
 *
 * Source : docs/sources/modeles-v15.json, produit par extract-modeles-v15.js a partir
 * du .docx. Aucun texte n'est retape, c'est la seule facon de ne pas introduire de
 * faute dans un message qui part chez un client.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const src = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'docs', 'sources', 'modeles-v15.json'), 'utf8'));

/* Le nom affiche dans la liste deroulante du volet client. Format existant du CRM
 * (« Email 5 - Rappel fin de location »), numeros du document. Le libelle est celui
 * de Gauthier, juste capitalise et debarrasse de sa ponctuation de fin : c'est lui
 * qui nomme ses messages, pas nous. */
function nomModele(m) {
  const lib = m.libelle.replace(/[·.\s]+$/, '').trim();
  const titre = lib ? lib.charAt(0).toUpperCase() + lib.slice(1) : '(sans libellé)';
  return `${m.canal} ${m.numero} - ${titre}`;
}

/* Les pieces jointes n'ont pas de champ dedie dans la table. Elles rejoignent
 * Déclencheur, qui porte deja ce genre de consigne sur les fiches existantes
 * (« Joindre la plaquette de retour »). Pas de changement de schema pour ca. */
const declencheur = m => (m.pieces ? `Pièces jointes : ${m.pieces}` : '');

const records = src.messages.filter(m => !m.supprimer).map(m => ({
  Nom: nomModele(m),
  Canal: m.canal,
  Objet: m.objet || '',
  Texte: m.texte,
  'Étape process': m.etape,
  'Déclencheur': declencheur(m),
}));

module.exports = { src, nomModele, declencheur, records };
