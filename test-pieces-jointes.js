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
const { piecesJointes, PIECES_JOINTES, CANAUX } = require('./sender.js');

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

console.log('\n# le Dockerfile embarque pj/');
// Le piege du 24/08 avec sender.js : un fichier present sur le disque du VPS mais absent
// de l'image. Le conteneur tourne, et les guides n'existent nulle part dedans.
const dockerfile = fs.readFileSync(path.join(__dirname, 'Dockerfile'), 'utf8');
check('Dockerfile copie pj/', /^COPY pj /m.test(dockerfile));

console.log(`\n${ok} verifications OK.`);
