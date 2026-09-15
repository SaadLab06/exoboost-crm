/* L'adaptateur d'envoi. Il ne decide de rien : le planificateur dit quoi envoyer, la
 * file dit quand, celui-ci sait seulement PARLER a un fournisseur.
 *
 * =========================================================================
 *  COUPE PAR DEFAUT. Regle absolue posee par Saad le 24/08 : rien ne part vers
 *  un client tant qu'il n'a pas approuve. Le montage se construit, l'activation
 *  finale se demande.
 *
 *  Deux verrous, pas un :
 *    1. ENVOI_ACTIF=1 dans .env, absent par defaut
 *    2. le fournisseur du canal doit etre configure
 *  Sans les deux, envoyer() rend { envoye: false, raison: ... } et ne touche
 *  a AUCUN reseau. Ce n'est pas une erreur, c'est le mode normal aujourd'hui.
 * =========================================================================
 *
 * Le transport est injectable. Les tests passent un faux fetch et verifient l'URL, la
 * methode et le corps sans qu'un octet ne sorte de la machine. C'est la seule facon
 * honnete de tester un envoyeur sans jamais risquer un envoi reel.
 */
'use strict';
const fs = require('fs');
const path = require('path');

/* Pieces jointes, par nom de modele.
 *
 * Gauthier, 08/09 : « les pieces jointes ne sont pas presentes dans les mails ». Elles
 * ne l'ont jamais ete, sender.js ne savait pas joindre un fichier. Six modeles en
 * annoncent dans leur champ Declencheur ; ces deux-la sont les seuls dont les fichiers
 * existent aujourd'hui. Les autres (contrat, contrat signe, etat des lieux, facture)
 * attendent des documents que le CRM doit produire lui-meme, ce qui est un autre
 * chantier. Un modele absent de cette table part sans piece jointe, sans bruit : c'est
 * le comportement d'avant, et c'est le bon defaut.
 *
 * La cle est le champ « Modèle » de COMMUNICATIONS, pas le Titre : voir
 * add-champ-modele.js pour pourquoi le Titre ne peut pas servir de cle.
 *
 * Le second element est le nom vu par le client dans sa boite mail. Les fichiers sur
 * disque portent des noms ASCII courts (accents et parentheses dans un nom de fichier
 * se paient tot ou tard en shell et en Docker), le client, lui, voit un nom lisible.
 *
 * base64 et pas { url } : la variante URL fait telecharger le fichier par Brevo depuis
 * notre VPS au moment de l'envoi. C'est une dependance reseau de plus a un instant ou
 * l'on ne peut rien rattraper, sur une infrastructure qu'on sait deja capricieuse.
 * Verifie le 09/09 : un PDF reel envoye en base64 arrive bien (statut delivered). */
const PJ_DIR = path.join(__dirname, 'pj');
const PIECES_JOINTES = {
  'Email 3 - Exo arrivé + guides': [
    ['guide-utilisation.pdf', "Guide d'utilisation Hypershell.pdf"],
    ['guide-demarrage.pdf', 'Guide de demarrage Exoboost.pdf'],
    ['guide-retour.pdf', 'Guide de retour Exoboost.pdf'],
  ],
  // « Plaquette retour » dans le modele. Le guide de retour EST la procedure de retour
  // en 4 etapes ; a confirmer par Gauthier si un document distinct existe.
  'Email 4 - Rappel': [
    ['guide-retour.pdf', 'Guide de retour Exoboost.pdf'],
  ],
};

/* Pieces jointes DYNAMIQUES, par nom de modele : contrairement a PIECES_JOINTES ci-dessus,
 * le fichier n'existe pas sur disque, le CRM doit le PRODUIRE pour CE dossier avant
 * l'envoi (etat des lieux du client, facture du client). Cette table ne fait que declarer
 * qui a besoin de quoi ; c'est server.js qui sait produire (EDL.fiche(), facture.js) et
 * qui fournit le resultat via `msg.pj` avant d'appeler envoyer() — voir plus bas dans ce
 * fichier ou `msg.pj` est fusionne avec PIECES_JOINTES dans la requete Brevo.
 *
 * Gauthier, 09/09 : « le fichier devra être envoyé attaché au mail 7 dans le cas d'un état
 * des lieux ok ou au mail 9 dans le cas de dommages constatés », puis la boucle du mail 8 :
 * la facture part avec le mail de cloture dans les deux branches, jamais avec le 9.
 *
 * Meme cle que PIECES_JOINTES : le champ « Modèle » de COMMUNICATIONS. Un modele absent
 * d'ici n'attend rien de dynamique, ce qui reste le comportement par defaut. */
const PIECES_JOINTES_DYNAMIQUES = {
  // Le declencheur de ce modele en base dit « Pièces jointes : contrat » depuis sa
  // creation, mais rien ne le produisait : le mail serait parti avec le lien de
  // signature et sans le document a signer.
  'Email 2 - Contrat à signer': 'contrat',
  // Son texte dit « Vous le retrouverez en pièce jointe » et rien ne le joignait (vu en
  // envoi test le 15/09). Meme generateur que l'Email 2 : sur un dossier signe,
  // genererContrat() porte deja la date de signature.
  'Email 2.1 - Confirmation signature': 'contrat',
  // Gauthier, 11/09 : confirmer que l'etat des lieux aller part bien avec le mail
  // d'arrivee. S'ajoute aux guides statiques de PIECES_JOINTES ci-dessus, ne les remplace
  // pas (piecesJointes() et cette table se combinent dans /api/envoi/:id).
  'Email 3 - Exo arrivé + guides': 'etat-des-lieux-aller',
  'Email 7 - OK + retour caution 7j': 'etat-des-lieux',
  'Email 9 - Retenu sur caution': 'etat-des-lieux',
  'Email 8 - Caution remboursée': 'facture',
};

// Brevo refuse une piece jointe de plus de 4 Mo et plafonne le mail entier a 20 Mo.
// On coupe a 4 Mo par fichier : mieux vaut un mail sans la piece qu'un envoi rejete.
const PJ_MAX_OCTETS = 4 * 1024 * 1024;

/* Rend les pieces jointes d'un modele, au format attendu par Brevo.
 * Ne leve jamais : un fichier manquant ou trop lourd est signale dans les logs et le
 * mail part sans lui. Un guide absent ne doit pas empecher un client d'etre prevenu
 * que son exosquelette est arrive. */
function piecesJointes(nomModele) {
  const liste = PIECES_JOINTES[nomModele || ''];
  if (!liste) return [];
  const jointes = [];
  for (const [fichier, nomAffiche] of liste) {
    let donnees;
    try {
      donnees = fs.readFileSync(path.join(PJ_DIR, fichier));
    } catch {
      console.warn(`PJ absente, ignoree : pj/${fichier} (modele « ${nomModele} »)`);
      continue;
    }
    if (donnees.length > PJ_MAX_OCTETS) {
      console.warn(`PJ trop lourde (${Math.round(donnees.length / 1024)} Ko > 4 Mo), ignoree : pj/${fichier}`);
      continue;
    }
    jointes.push({ content: donnees.toString('base64'), name: nomAffiche });
  }
  return jointes;
}

/* Ce que chaque canal sait faire.
 *
 * WhatsApp : Evolution API, deja en service sur le meme VPS pour le workflow n8n
 * « exoboost rent ». Rien a souscrire, l'instance existe. URL et instance dans .env.
 *
 * SMS : SMSFactor, choisi par Lukas (https://www.smsfactor.com/). Endpoint fixe,
 * un seul jeton a fournir. Compte demande le 04/09, pas encore cree : configure()
 * rend false tant que SMS_KEY est vide, exactement comme avant.
 *
 * Email : Brevo (https://www.brevo.com/), bascule le 04/09 apres une journee perdue
 * sur Klaviyo. Klaviyo n'a pas d'endpoint « envoie ce texte maintenant » : il enregistre
 * un evenement, et c'est un Flow construit a la main qui decide d'envoyer. Ce Flow n'a
 * jamais fait entrer un seul profil malgre une configuration verifiee point par point
 * (metrique correcte, flow live, consentement SUBSCRIBED, domaine actif, smart sending
 * coupe), et surtout SANS erreur exploitable : cinq messages disparus, zero trace.
 * Brevo est un envoyeur transactionnel : un POST = un mail, ou une erreur lisible.
 * Klaviyo reste en place pour le marketing boutique, il n'est plus dans ce chemin.
 *
 * Le corps part en texte ET en HTML. Le HTML est indispensable : la plupart des clients
 * mail affichent la partie HTML, et sans conversion les 
 du modele Airtable seraient
 * ecrases en un seul paragraphe illisible.
 */

// Le « & » doit passer en premier, sinon il reechappe les entites deja produites.
function htmlDepuisTexte(texte) {
  return String(texte)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '<br>');
}

/* Un lien nu dans le texte Airtable doit rester cliquable une fois dans le mail :
 * les modeles collent des URL brutes (« 👉 https://.../signature.html?loc=... ») et
 * un client mail ne les transforme pas toujours de lui-meme. On le fait apres
 * l'echappement, donc sur du HTML sain, et on s'arrete au premier caractere qui ne
 * peut pas appartenir a une URL (le <br> issu du saut de ligne, notamment). */
function lienstexteEnHtml(html) {
  return html.replace(/https?:\/\/[^\s<]+/g, (u) =>
    `<a href="${u}" style="color:#307CF9;text-decoration:underline;word-break:break-all">${u}</a>`);
}

/* Charte ExoBoost : bleu #307CF9, gris de texte #555, filets #ebebeb, fond #f4f4f4.
 * Ce sont les valeurs deja utilisees par le CRM et la boutique, pas une invention.
 *
 * Tableaux et styles en ligne : Outlook ignore <style> dans <head> et ne connait ni
 * flex ni grid. C'est laid a lire et c'est la seule chose qui s'affiche partout.
 * Le logo est servi publiquement par le CRM (PUBLIC contient '/logo.png'), donc
 * aucune piece jointe ni hebergement tiers.
 */
function gabaritEmail(texte, env) {
  const base = String(env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  const corps = lienstexteEnHtml(htmlDepuisTexte(texte));
  const logo = base
    ? `<img src="${base}/logo.png" width="132" alt="ExoBoost"
           style="display:block;border:0;width:132px;max-width:132px;height:auto">`
    : '<span style="font:700 20px Arial,sans-serif;color:#0d0d0d">ExoBoost</span>';

  /* Pas de <meta viewport> ici, et ce n'est pas un oubli : Brevo encode le corps en
   * quoted-printable, ou « = » introduit un octet. Dans « width=device-width » le
   * « =de » est relu comme l'octet 0xDE, invalide en UTF-8, et le mail arrive avec
   * « width?vice-width » (constate le 04/09 sur un envoi reel). La table porte deja
   * max-width:100%, le rendu mobile n'en depend pas. Ne pas remettre la balise. */
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<title>ExoBoost</title></head>
<body style="margin:0;padding:0;background:#f4f4f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f4">
<tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
         style="width:600px;max-width:100%;background:#ffffff;border:1px solid #ebebeb;border-radius:12px">
    <tr><td style="height:4px;background:#307CF9;border-radius:12px 12px 0 0;font-size:0;line-height:0">&nbsp;</td></tr>
    <tr><td style="padding:28px 32px 20px;border-bottom:1px solid #ebebeb">${logo}</td></tr>
    <tr><td style="padding:32px;font:400 16px/1.65 Arial,Helvetica,sans-serif;color:#555">
      ${corps}
    </td></tr>
    <tr><td style="padding:20px 32px 28px;border-top:1px solid #ebebeb;
                   font:400 13px/1.6 Arial,Helvetica,sans-serif;color:#8d8d8d">
      ExoBoost &middot; Location d'exosquelettes<br>
      <a href="mailto:contact@exoboost.fr" style="color:#8d8d8d;text-decoration:underline">contact@exoboost.fr</a>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}

// SMSFactor attend "33612345678" : indicatif sans +, sans le 0 initial, sans espaces.
// Airtable melange "0781678469", "+33618374396" et "06 61 84 56 00" (verifie le 04/09) :
// normaliser une fois ici plutot que de laisser passer un numero que SMSFactor refuse.
function numeroSmsFactor(brut) {
  const chiffres = String(brut || '').replace(/\D/g, '');
  return chiffres.startsWith('0') ? '33' + chiffres.slice(1) : chiffres;
}

const CANAUX = {
  WhatsApp: {
    configure: (env) => !!(env.WHATSAPP_URL && env.WHATSAPP_INSTANCE),
    manque: 'WHATSAPP_URL et WHATSAPP_INSTANCE',
    requete(env, msg) {
      // Evolution API : POST /message/sendText/{instance}, cle dans l'entete apikey.
      const base = String(env.WHATSAPP_URL).replace(/\/+$/, '');
      return {
        url: `${base}/message/sendText/${encodeURIComponent(env.WHATSAPP_INSTANCE)}`,
        options: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(env.WHATSAPP_KEY ? { apikey: env.WHATSAPP_KEY } : {}) },
          body: JSON.stringify({ number: msg.destinataire, text: msg.texte }),
        },
      };
    },
  },
  SMS: {
    configure: (env) => !!env.SMS_KEY,
    manque: 'SMS_KEY (jeton API SMSFactor, cree sur https://my.smsfactor.com/developers/api-tokens)',
    requete(env, msg) {
      return {
        url: 'https://api.smsfactor.com/send',
        options: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${env.SMS_KEY}`,
          },
          body: JSON.stringify({
            sms: {
              message: { text: msg.texte, sender: env.SMS_EXPEDITEUR || '' },
              recipients: { gsm: [{ value: numeroSmsFactor(msg.destinataire) }] },
            },
          }),
        },
      };
    },
    // SMSFactor peut repondre HTTP 200 pour un echec logique (credit epuise, numero
    // rejete...) : le vrai signal est status===1 dans le corps, pas le code HTTP.
    verifier(corps) {
      try { return JSON.parse(corps).status === 1; } catch { return false; }
    },
  },
  Email: {
    configure: (env) => !!env.EMAIL_KEY,
    manque: 'EMAIL_KEY (cle API Brevo, commence par xkeysib-, creee sur https://app.brevo.com/settings/keys/api)',
    requete(env, msg) {
      // msg.pj : piece(s) DYNAMIQUE(s) deja produites par l'appelant (server.js), format
      // identique a piecesJointes() ({content en base64, name}). Voir PIECES_JOINTES_DYNAMIQUES.
      const pj = [...piecesJointes(msg.modele), ...(msg.pj || [])];
      return {
        url: 'https://api.brevo.com/v3/smtp/email',
        options: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            // Brevo attend la cle dans « api-key », pas dans Authorization.
            'api-key': env.EMAIL_KEY,
          },
          body: JSON.stringify({
            sender: {
              email: env.EMAIL_EXPEDITEUR || 'contact@exoboost.fr',
              name: env.EMAIL_EXPEDITEUR_NOM || 'ExoBoost',
            },
            to: [{ email: msg.destinataire }],
            // Brevo refuse un sujet vide. Un modele SMS recycle en Email n'a pas
            // d'objet : mieux vaut un sujet generique qu'un envoi rejete.
            subject: msg.objet || msg.titre || 'Message ExoBoost',
            textContent: msg.texte,
            htmlContent: gabaritEmail(msg.texte, env),
            // Omis quand il n'y en a pas : Brevo refuse un tableau attachment vide.
            ...(pj.length ? { attachment: pj } : {}),
          }),
        },
      };
    },
  },
  // Un appel telephonique n'a pas de fournisseur : c'est un humain qui decroche.
  // Le declarer ici evite qu'il tombe dans « canal inconnu », qui est une vraie erreur.
  Appel: { manuel: true },
};

/* Mode test : redirige un envoi reel vers un numero/email a nous, sans jamais toucher
 * le vrai client. Sert a faire avancer un VRAI dossier a travers tout le pipeline pour
 * verifier chaque automatisation, sans risquer qu'un message parte a un client.
 *
 * Ne contourne PAS ENVOI_ACTIF : le verrou principal reste entier, ceci ne fait que
 * remplacer la destination une fois qu'il est leve. Actif canal par canal, seulement
 * si la variable correspondante est posee, pour pouvoir tester un canal a la fois. */
const TEST_VARS = { SMS: 'SMS_TEST_NUMERO', WhatsApp: 'WHATSAPP_TEST_NUMERO', Email: 'EMAIL_TEST_ADRESSE' };

function redirigeVersTest(msg, env) {
  const cle = TEST_VARS[msg.canal];
  const adresseTest = cle && env[cle];
  if (!adresseTest) return msg;
  // Le vrai destinataire reste visible dans le texte : on teste le pipeline, pas la
  // memoire de qui aurait du recevoir quoi.
  return { ...msg, destinataire: adresseTest, texte: `[TEST pour ${msg.destinataire}] ${msg.texte}` };
}

/* Pourquoi ce message ne peut pas partir, ou null s'il le peut.
 * Separee de envoyer() pour que le CRM puisse l'afficher sans rien tenter. */
function blocage(msg, env) {
  const e = env || process.env;
  if (!msg || !msg.canal) return 'canal absent';
  const canal = CANAUX[msg.canal];
  if (!canal) return `canal inconnu : ${msg.canal}`;
  if (canal.manuel) return `${msg.canal} se fait a la main, rien a envoyer`;
  if (String(e.ENVOI_ACTIF) !== '1') return "envoi desactive (ENVOI_ACTIF absent de .env)";
  if (!canal.configure(e)) return `${msg.canal} non configure : il manque ${canal.manque}`;
  if (!msg.destinataire) return 'destinataire absent';
  if (!msg.texte) return 'texte vide';
  return null;
}

/* Envoie un message, ou explique pourquoi il ne part pas. Ne leve jamais : un echec
 * d'envoi est une donnee a afficher, pas un plantage qui coupe la boucle de relance.
 *
 * msg    : { canal, destinataire, texte, objet, titre }
 * deps   : { env, transport } — transport a la signature de fetch. Les tests en passent
 *          un faux. En production il n'est pas fourni et on prend le vrai fetch.
 */
async function envoyer(msg, deps) {
  const d = deps || {};
  const env = d.env || process.env;
  const raison = blocage(msg, env);
  if (raison) return { envoye: false, raison, canal: msg && msg.canal };

  const msgEnvoye = redirigeVersTest(msg, env);
  const test = msgEnvoye !== msg;
  const canal = CANAUX[msg.canal];
  const { url, options } = canal.requete(env, msgEnvoye);
  const transport = d.transport || fetch;
  try {
    const res = await transport(url, options);
    if (!res.ok) {
      const corps = await res.text().catch(() => '');
      return { envoye: false, canal: msg.canal, raison: `${msg.canal} a repondu ${res.status}`, corps: corps.slice(0, 500), test };
    }
    if (canal.verifier) {
      const corps = await res.text().catch(() => '');
      if (!canal.verifier(corps)) {
        return { envoye: false, canal: msg.canal, raison: `${msg.canal} a rendu ${res.status} mais signale un echec`, corps: corps.slice(0, 500), test };
      }
    }
    return { envoye: true, canal: msg.canal, statut: res.status, test };
  } catch (e) {
    return { envoye: false, canal: msg.canal, raison: `${msg.canal} injoignable : ${e.message}`, test };
  }
}

/* A qui ce message doit-il partir.
 *
 * Le canal decide du champ : Email prend l'email, SMS et WhatsApp prennent le telephone.
 * Envoyer un SMS a une adresse email n'echoue pas toujours proprement chez un fournisseur,
 * parfois il facture et jette, donc le choix se fait ici et pas au moment de l'appel.
 *
 * Un message mis en file par le moteur porte toujours sa location. Le lien client, lui,
 * peut manquer si quelqu'un a saisi la ligne a la main dans Airtable : on retombe alors
 * sur le client de la location plutot que de refuser l'envoi.
 */
function destinataire(comm, clients, locations) {
  const parId = (arr, id) => (arr || []).find(x => x.id === id) || null;
  let client = parId(clients, ((comm && comm['Client']) || [])[0]);
  if (!client) {
    const loc = parId(locations, ((comm && comm['Location']) || [])[0]);
    if (loc) client = parId(clients, (loc['Client'] || [])[0]);
  }
  if (!client) return { client: null, adresse: null };
  const adresse = comm['Canal'] === 'Email'
    ? (client['Email'] || null)
    : (client['Téléphone'] || null);
  return { client, adresse };
}

/* Etat de l'adaptateur, pour l'afficher dans le CRM sans rien tenter.
 * `test` liste les canaux actuellement redirigés et vers quelle adresse, pour que le
 * mode test soit visible en permanence et que personne ne l'oublie allumé. */
function etat(env) {
  const e = env || process.env;
  const actif = String(e.ENVOI_ACTIF) === '1';
  const canaux = {};
  for (const [nom, c] of Object.entries(CANAUX)) {
    canaux[nom] = c.manuel ? 'manuel' : (c.configure(e) ? (actif ? 'pret' : 'configure, envoi coupe') : 'non configure');
  }
  const test = {};
  for (const [nom, cle] of Object.entries(TEST_VARS)) {
    if (e[cle]) test[nom] = e[cle];
  }
  return { actif, canaux, test };
}

module.exports = {
  envoyer, blocage, etat, destinataire, CANAUX, piecesJointes, PIECES_JOINTES,
  PIECES_JOINTES_DYNAMIQUES,
};
