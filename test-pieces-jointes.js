/* Verifie les pieces jointes des mails.
 *
 * Gauthier, 08/09 : « les pieces jointes ne sont pas presentes dans les mails ». Elles ne
 * l'ont jamais ete. Ce fichier existe pour que ca ne redevienne pas vrai en silence, ce
 * qui est le risque reel ici : piecesJointes() n'echoue JAMAIS, un fichier manquant est
 * juste un avertissement dans les logs. Sans test, un renommage ou un COPY oublie dans le
 * Dockerfile ferait repartir des mails vides sans que personne ne le voie.
 *
 * Usage : node test-pieces-jointes.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { piecesJointes, PIECES_JOINTES, PIECES_JOINTES_DYNAMIQUES, CANAUX } = require('./sender.js');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

console.log('# les fichiers annonces existent vraiment');
// Le coeur du test : chaque fichier declare doit etre sur le disque. Une entree qui
// pointe vers un fichier absent ne casse rien a l'execution, elle envoie juste un mail
// incomplet a un client.
for (const [modele, liste] of Object.entries(PIECES_JOINTES)) {
  for (const [fichier, nomAffiche] of liste) {
    const chemin = path.join(__dirname, 'pj', fichier);
    check(`${modele} -> pj/${fichier} present`, fs.existsSync(chemin));
    check(`${modele} -> « ${nomAffiche} » finit en .pdf`, /\.pdf$/i.test(nomAffiche));
  }
}

console.log('\n# limites Brevo');
// 4 Mo par piece, 20 Mo par mail. Depasser la premiere fait rejeter l'envoi entier.
for (const [modele, liste] of Object.entries(PIECES_JOINTES)) {
  let total = 0;
  for (const [fichier] of liste) {
    const taille = fs.statSync(path.join(__dirname, 'pj', fichier)).size;
    total += taille;
    check(`pj/${fichier} sous 4 Mo (${Math.round(taille / 1024)} Ko)`, taille <= 4 * 1024 * 1024);
  }
  // base64 gonfle d'environ un tiers, c'est cette taille-la qui voyage.
  const encode = Math.ceil(total * 4 / 3);
  check(`${modele} : ${Math.round(encode / 1024)} Ko encodes, sous les 20 Mo du mail`,
    encode <= 20 * 1024 * 1024);
}

console.log('\n# ce que rend piecesJointes()');
const pj3 = piecesJointes('Email 3 - Exo arrivé + guides');
check('Email 3 porte 3 pieces', pj3.length === 3);
check('chaque piece a content + name', pj3.every(p => p.content && p.name));
check('content est bien du base64', pj3.every(p => /^[A-Za-z0-9+/]+=*$/.test(p.content)));
// Un PDF commence par « %PDF », soit « JVBER » une fois encode : preuve que le fichier
// lu est bien celui qu'on croit et qu'il n'est pas tronque.
check('les pieces sont de vrais PDF', pj3.every(p => p.content.startsWith('JVBER')));

const pj4 = piecesJointes('Email 4 - Rappel');
check('Email 4 porte le guide de retour', pj4.length === 1 && /retour/i.test(pj4[0].name));

console.log('\n# les modeles sans piece jointe restent intacts');
check('modele inconnu -> aucune piece', piecesJointes('Email 1 - Confirmation').length === 0);
check('modele vide -> aucune piece', piecesJointes('').length === 0);
check('modele absent -> aucune piece', piecesJointes(undefined).length === 0);

console.log('\n# corps de la requete Brevo');
const env = { EMAIL_KEY: 'xkeysib-faux', PUBLIC_BASE_URL: 'https://exemple.test' };

const avecPJ = CANAUX.Email.requete(env, {
  canal: 'Email', destinataire: 'client@exemple.test', texte: 'bonjour',
  objet: 'Votre exo est arrivé', modele: 'Email 3 - Exo arrivé + guides',
});
const corpsAvec = JSON.parse(avecPJ.options.body);
check('attachment present quand le modele en a', Array.isArray(corpsAvec.attachment) && corpsAvec.attachment.length === 3);

/* Brevo refuse un tableau attachment vide : la cle doit etre ABSENTE, pas vide.
 * C'est la regression la plus facile a introduire en refactorant. */
const sansPJ = CANAUX.Email.requete(env, {
  canal: 'Email', destinataire: 'client@exemple.test', texte: 'bonjour',
  objet: 'Confirmation', modele: 'Email 1 - Confirmation',
});
const corpsSans = JSON.parse(sansPJ.options.body);
check('cle attachment ABSENTE quand il n\'y en a pas', !('attachment' in corpsSans));
check('le mail sans piece garde son contenu', corpsSans.textContent === 'bonjour' && !!corpsSans.htmlContent);

console.log('\n# pieces DYNAMIQUES (etat des lieux, facture) : le routage, pas la production');
// server.js produit le PDF (Airtable, pas testable ici sans reseau) ; ce qu'on peut et
// doit verifier sans reseau, c'est que la table de routage reste correcte et qu'un
// modele n'a pas les deux regimes a la fois.
check('mail 7 (retour ok) attend un etat des lieux',
  PIECES_JOINTES_DYNAMIQUES['Email 7 - OK + retour caution 7j'] === 'etat-des-lieux');
check('mail 9 (retenue) attend un etat des lieux',
  PIECES_JOINTES_DYNAMIQUES['Email 9 - Retenu sur caution'] === 'etat-des-lieux');
check('mail 8 (cloture) attend une facture',
  PIECES_JOINTES_DYNAMIQUES['Email 8 - Caution remboursée'] === 'facture');
check('mail 3 (arrivee) attend un etat des lieux aller',
  PIECES_JOINTES_DYNAMIQUES['Email 3 - Exo arrivé + guides'] === 'etat-des-lieux-aller');
check('chaque type declare est connu (etat-des-lieux, -aller, facture ou contrat)',
  Object.values(PIECES_JOINTES_DYNAMIQUES).every(t => ['etat-des-lieux', 'etat-des-lieux-aller', 'facture', 'contrat'].includes(t)));
// Le declencheur du modele en base dit « Pièces jointes : contrat » depuis sa creation,
// mais la table ne le declarait pas : le mail partait avec le lien de signature et sans
// le document a signer (cable le 12/09).
check('mail 2 (contrat a signer) attend le contrat',
  PIECES_JOINTES_DYNAMIQUES['Email 2 - Contrat à signer'] === 'contrat');
// Son texte annonce le contrat signe en piece jointe ; rien ne le joignait avant le 15/09.
check('mail 2.1 (contrat signe) joint le contrat',
  PIECES_JOINTES_DYNAMIQUES['Email 2.1 - Confirmation signature'] === 'contrat');
/* Depuis le 11/09, Email 3 cumule DELIBEREMENT les deux regimes : ses 3 guides statiques
 * (PIECES_JOINTES) plus l'etat des lieux aller genere pour ce dossier (Gauthier, confirmer
 * que l'aller part avec le mail d'arrivee). Les autres modeles restent single-regime :
 * seul Email 3 a le droit de cumuler. */
check('seul Email 3 cumule statique et dynamique',
  Object.keys(PIECES_JOINTES_DYNAMIQUES).filter(m => m in PIECES_JOINTES)
    .every(m => m === 'Email 3 - Exo arrivé + guides'));

console.log('\n# msg.pj : la piece DYNAMIQUE deja produite par l\'appelant part bien dans le mail');
const pieceDynamique = { content: 'JVBERi0=', name: 'etat-des-lieux-LOC-2026-014.pdf' };
const avecDynamique = CANAUX.Email.requete(env, {
  canal: 'Email', destinataire: 'client@exemple.test', texte: 'bonjour',
  objet: 'Tout est en ordre', modele: 'Email 7 - OK + retour caution 7j',
  pj: [pieceDynamique],
});
const corpsDynamique = JSON.parse(avecDynamique.options.body);
check('la piece dynamique est dans l\'attachment Brevo',
  Array.isArray(corpsDynamique.attachment)
  && corpsDynamique.attachment.some(p => p.name === pieceDynamique.name));
check('un modele sans piece statique ET une piece dynamique : un seul attachment, pas zero',
  corpsDynamique.attachment.length === 1);

// Email 3 a AUSSI des pieces statiques (les 3 guides), et depuis le 11/09 une piece
// dynamique en plus (l'etat des lieux aller) : les deux doivent cumuler sans que l'une
// efface l'autre.
const avecLesDeux = CANAUX.Email.requete(env, {
  canal: 'Email', destinataire: 'client@exemple.test', texte: 'bonjour',
  objet: 'Exo arrivé', modele: 'Email 3 - Exo arrivé + guides',
  pj: [pieceDynamique],
});
const corpsLesDeux = JSON.parse(avecLesDeux.options.body);
check('statique + dynamique se cumulent (3 guides + 1 piece dynamique = 4)',
  corpsLesDeux.attachment.length === 4);

console.log('\n# le Dockerfile embarque pj/');
// Le piege du 24/08 avec sender.js : un fichier present sur le disque du VPS mais absent
// de l'image. Le conteneur tourne, et les guides n'existent nulle part dedans.
const dockerfile = fs.readFileSync(path.join(__dirname, 'Dockerfile'), 'utf8');
check('Dockerfile copie pj/', /^COPY pj /m.test(dockerfile));

console.log(`\n${ok} verifications OK.`);
