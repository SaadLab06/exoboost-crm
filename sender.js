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

/* Ce que chaque canal sait faire.
 *
 * WhatsApp : Evolution API, deja en service sur le meme VPS pour le workflow n8n
 * « exoboost rent ». Rien a souscrire, l'instance existe. URL et instance dans .env.
 *
 * Email et SMS : aucun fournisseur choisi. Les fonctions existent et decrivent le
 * contrat attendu, elles refusent tant que la configuration est vide. Ecrire un
 * adaptateur pour un fournisseur non choisi serait deviner son API.
 */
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
    configure: (env) => !!(env.SMS_URL && env.SMS_KEY),
    manque: 'SMS_URL et SMS_KEY (aucun fournisseur SMS choisi a ce jour)',
    requete(env, msg) {
      return {
        url: String(env.SMS_URL),
        options: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.SMS_KEY}` },
          body: JSON.stringify({ to: msg.destinataire, text: msg.texte, from: env.SMS_EXPEDITEUR || 'ExoBoost' }),
        },
      };
    },
  },
  Email: {
    configure: (env) => !!(env.EMAIL_URL && env.EMAIL_KEY && env.EMAIL_EXPEDITEUR),
    manque: 'EMAIL_URL, EMAIL_KEY et EMAIL_EXPEDITEUR (aucun fournisseur email choisi a ce jour)',
    requete(env, msg) {
      return {
        url: String(env.EMAIL_URL),
        options: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.EMAIL_KEY}` },
          body: JSON.stringify({
            from: env.EMAIL_EXPEDITEUR,
            to: msg.destinataire,
            subject: msg.objet || msg.titre || '',
            text: msg.texte,
          }),
        },
      };
    },
  },
  // Un appel telephonique n'a pas de fournisseur : c'est un humain qui decroche.
  // Le declarer ici evite qu'il tombe dans « canal inconnu », qui est une vraie erreur.
  Appel: { manuel: true },
};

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

  const { url, options } = CANAUX[msg.canal].requete(env, msg);
  const transport = d.transport || fetch;
  try {
    const res = await transport(url, options);
    if (!res.ok) {
      const corps = await res.text().catch(() => '');
      return { envoye: false, canal: msg.canal, raison: `${msg.canal} a repondu ${res.status}`, corps: corps.slice(0, 500) };
    }
    return { envoye: true, canal: msg.canal, statut: res.status };
  } catch (e) {
    return { envoye: false, canal: msg.canal, raison: `${msg.canal} injoignable : ${e.message}` };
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

/* Etat de l'adaptateur, pour l'afficher dans le CRM sans rien tenter. */
function etat(env) {
  const e = env || process.env;
  const actif = String(e.ENVOI_ACTIF) === '1';
  const canaux = {};
  for (const [nom, c] of Object.entries(CANAUX)) {
    canaux[nom] = c.manuel ? 'manuel' : (c.configure(e) ? (actif ? 'pret' : 'configure, envoi coupe') : 'non configure');
  }
  return { actif, canaux };
}

module.exports = { envoyer, blocage, etat, destinataire, CANAUX };
