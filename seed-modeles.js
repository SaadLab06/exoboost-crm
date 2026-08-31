/* Charge les modeles de messages Email et WhatsApp dans MODELES MESSAGES.
 *
 * Les corps viennent mot pour mot des documents de Lukas (docs/sources/) : chaine
 * d'emails V3 et chemin WhatsApp V2. Ils existaient depuis le debut, la table etait
 * vide parce que personne ne les avait saisis.
 *
 * Debloquees le 30/08 par le pipeline v15 (valeur de remplacement + bareme fournis),
 * donc reprises en fin de liste EMAILS : Email 4ter (mise en demeure J+5, texte v15,
 * identique au 7TER de la chaine V3) et Email 9BIS (cloture mauvais etat, recap
 * retenue). Relancer le seed avec --apply, APRES accord, pour les creer dans la base.
 *
 * Deux ajustements de schema, purement additifs :
 *   - Canal : ajout de WhatsApp et Appel. COMMUNICATIONS les a deja, MODELES non,
 *     donc choisir WhatsApp dans le CRM ne proposait aucun modele.
 *   - Objet : les emails ont un vrai objet, different du nom du modele. Sans ce
 *     champ, app.js retombe sur le nom et le client recevrait « Email 5 - Rappel J-24h ».
 *
 * Idempotent : reconnait un modele deja present a son Nom et le saute.
 * Usage : node seed-modeles.js [--apply]   (sans --apply : simulation)
 * Faire tourner backup-airtable.js avant.
 */
'use strict';
require('dotenv').config({ quiet: true });

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const APPLY = process.argv.includes('--apply');
const h = { Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };
const TABLE = 'MODELES MESSAGES';

/* ---------------- EMAIL, chaine V3 ---------------- */
const EMAILS = [
  {
    Nom: 'Email 1 - Confirmation de commande',
    'Étape process': '1. Commande',
    'Déclencheur': 'Commande validée côté Exoboost',
    Objet: 'Commande achat, location « {{modele}} »',
    Texte: `Bonjour {{prenom}},

Voici le récapitulatif de votre commande :

Adresse de livraison : {{adresse_client}}
Modèle : {{modele}}
Dates de location : du {{date_debut}} au {{date_fin}}
Prix : {{loyer_total_ttc}} €

Rappel : votre location démarre à 18h le {{date_debut}} et se termine à 18h le {{date_fin}}.

L'équipe Exoboost`,
  },
  {
    Nom: 'Email 2 - Envoi du contrat',
    'Étape process': '2. Paiement reçu',
    'Déclencheur': 'Paiement confirmé',
    Objet: 'Votre contrat de location est prêt à signer',
    Texte: `Bonjour {{prenom}},

Votre paiement a bien été reçu. Voici le lien pour signer électroniquement votre contrat de location :

{{lien_yousign}}

L'équipe Exoboost`,
  },
  {
    Nom: 'Email 4 - Carton en préparation',
    'Étape process': '4. Préparation carton et envoi',
    'Déclencheur': 'Contrôle pré-envoi validé, colis prêt à partir. Joindre les 3 guides',
    Objet: 'Votre carton {{modele}} est en préparation',
    Texte: `Bonjour {{prenom}},

Votre carton est en préparation. Il sera disponible à partir de 18h le {{date_debut}} à l'adresse suivante :

{{adresse_point_relais}}

Vous trouverez en pièce jointe :
- Le guide d'utilisation
- Le guide de démarrage
- Le guide de retour

L'équipe Exoboost`,
  },
  {
    Nom: 'Email 5 - Rappel fin de location',
    'Étape process': '6. Pendant la location, J-24h',
    'Déclencheur': 'Automatique, 24h avant la date de fin contractuelle. Joindre la plaquette de retour',
    Objet: 'Votre location se termine demain',
    Texte: `Bonjour {{prenom}},

Votre location de {{modele}} se termine demain à 18h.

Vous trouverez ci-joint la plaquette de retour avec la procédure complète.

L'équipe Exoboost`,
  },
  {
    Nom: 'Email 6bis - Palier retard',
    'Étape process': '7BIS. Retour non effectué',
    'Déclencheur': "Retard constaté. Envoyé AVANT chaque débit journalier, jamais après. Se répète de J+1 à J+4 en ajustant le jour et le montant",
    Objet: 'Un jour supplémentaire sera facturé sauf régularisation',
    Texte: `Bonjour {{prenom}},

Nous n'avons pas reçu confirmation du dépôt de votre {{modele}}.

Pas d'inquiétude : l'option rallonge est disponible ({{prix_rallonge}} €), ou vous pouvez prolonger votre location si besoin.

Sans régularisation sous 24h, {{montant_jour}} € seront débités au titre d'un jour de location supplémentaire (jour {{numero_jour}}).

L'équipe Exoboost`,
  },
  {
    Nom: 'Email 7 - Clôture et restitution caution',
    'Étape process': '9. Clôture',
    'Déclencheur': 'Check retour effectué, aucun dommage constaté',
    Objet: 'Tout est en ordre, merci pour cette location !',
    Texte: `Bonjour {{prenom}},

Votre exosquelette {{modele}} est bien rentré, en parfait état.

Votre caution de {{depot_garantie}} € vous sera restituée sous 7 jours ouvrés.

L'équipe Exoboost`,
  },
  {
    Nom: 'Email 8 - Caution remboursée',
    'Étape process': '9. Clôture',
    'Déclencheur': 'Remboursement caution effectué côté paiement. Déclenché par le remboursement lui-même, jamais à la main',
    Objet: 'Votre caution vous a été restituée',
    Texte: `Bonjour {{prenom}},

Votre caution de {{montant_restant}} € vient d'être restituée sur votre moyen de paiement.

L'équipe Exoboost`,
  },
  {
    Nom: "Email 9 - Demande d'avis",
    'Étape process': '9. Clôture',
    'Déclencheur': 'Après clôture, volet email du combo Lucho (Appel, Email, SMS)',
    Objet: 'Votre avis compte pour nous',
    Texte: `Bonjour {{prenom}},

Vous avez apprécié votre location ? Deux minutes suffisent pour nous laisser un avis : {{lien_avis}}

Et si l'expérience vous a convaincu, profitez d'un bon de réduction pour l'achat de votre {{modele}} : {{lien_achat}}

L'équipe Exoboost`,
  },
  {
    Nom: 'Email 4ter - Mise en demeure',
    'Étape process': '7TER. Non-restitution',
    'Déclencheur': 'J+5 calendaires après la fin contractuelle, appareil toujours pas restitué (v15 étape 8)',
    Objet: 'Mise en demeure, non-restitution de votre exosquelette',
    Texte: `Bonjour {{prenom}},

Votre exosquelette {{modele}} n'a toujours pas été restitué, {{jours_retard}} jours après la date de fin de votre location.

Sans restitution sous 48h, nous nous réservons le droit de débiter la valeur de remplacement de l'appareil ({{valeur_remplacement}} €) et d'engager les démarches prévues à l'article 14bis de votre contrat.

L'équipe Exoboost`,
  },
  {
    Nom: 'Email 9BIS - Récapitulatif retenue',
    'Étape process': '9BIS. Clôture, mauvais état',
    'Déclencheur': 'Contrôle retour effectué, dommages constatés, retenue validée par Lukasz (v15 étape 12)',
    Objet: 'Récapitulatif de votre retour, retenue sur caution',
    Texte: `Bonjour {{prenom}},

Suite à la vérification de votre retour, nous avons constaté les éléments suivants :

{{liste_dommages_bareme}} (photos jointes)

Retenue sur caution : {{montant_retenu}} €
Caution restituée : {{montant_restant}} €

L'équipe Exoboost`,
  },
];

/* ---------------- WHATSAPP, chemin V2 ---------------- */
const WHATSAPP = [
  {
    Nom: 'WhatsApp 1 - Bienvenue commande',
    'Étape process': '1. Commande',
    'Déclencheur': 'Commande validée côté Exoboost',
    Texte: `Bonjour {{prenom}} 👋

Merci pour votre commande, on est ravis de vous compter parmi nous !

Votre {{modele}} vous attend pour l'aventure. Petit rappel : votre location démarre à 18h le {{date_debut}} et se termine à 18h le {{date_fin}}.

Prochaine étape : vous allez recevoir votre contrat par email dans quelques minutes.`,
  },
  {
    Nom: 'WhatsApp 2 - Invitation signature',
    'Étape process': '2. Paiement reçu',
    'Déclencheur': 'Contrat envoyé par email via Yousign',
    Texte: `Votre contrat vient de vous être envoyé par email 📩

Signez-le rapidement pour finaliser votre réservation, ça prend moins de 2 minutes !`,
  },
  {
    Nom: 'WhatsApp 3 - Carton en préparation',
    'Étape process': '4. Préparation carton et envoi',
    'Déclencheur': 'Contrôle pré-envoi validé, colis prêt à partir',
    Texte: `Votre carton {{modele}} est en préparation 📦

Il sera disponible à partir de 18h le {{date_debut}}.

Pour plus de sécurité, nous avons sélectionné le point relais le plus proche de chez vous : {{adresse_point_relais}}

Vous ne pouvez pas vous y déplacer, ou vous souhaitez changer de point relais ? Répondez ici, on s'en occupe.`,
  },
  {
    Nom: 'WhatsApp 4 - Bienvenue réception',
    'Étape process': '5. Réception par le client',
    'Déclencheur': 'Livraison confirmée par le transporteur',
    Texte: `Bienvenue dans l'aventure Exoboost 🚀

Notre équipe SAV reste disponible si besoin, répondez ici à tout moment.`,
  },
  {
    Nom: 'WhatsApp 5 - Rappel fin de location',
    'Étape process': '6. Pendant la location, J-24h',
    'Déclencheur': "Automatique, 24h avant la fin. Seul endroit où l'upsell rallonge/extension apparaît",
    Texte: `Votre location se termine demain à 18h !

Voici la checklist de retour :
1. Si l'appareil est sale, nettoyez-le avec un chiffon doux
2. Repliez-le et rangez-le dans son carton
3. Collez l'étiquette prépayée et déposez-le en point relais avant 18h

Vous voulez en profiter plus longtemps ? Rallonge jusqu'à 10h le lendemain pour {{prix_rallonge}} €, ou extension 2, 3 ou 7 jours à tarif réduit : {{lien_extension}}`,
  },
  {
    Nom: 'WhatsApp 6 - Confirmation de dépôt',
    'Étape process': '7. Retour',
    'Déclencheur': 'Notification transporteur, colis pris en charge au point relais',
    Texte: `On a bien la confirmation que vous avez déposé votre {{modele}} 👍

Il est en route vers nous. Dès réception et vérification, votre caution sera restituée sous 7 jours ouvrés. On vous tient au courant !`,
  },
  {
    Nom: 'WhatsApp 4bis-a - Anomalie, demande de photos',
    'Étape process': '5BIS. Réception, anomalie ou dommage',
    'Déclencheur': "Le client signale une anomalie dans le fil WhatsApp",
    Texte: `Pas de panique, on s'en occupe.

Pouvez-vous nous envoyer des photos ou une vidéo de l'anomalie constatée, avec une petite description ?`,
  },
  {
    Nom: 'WhatsApp 4bis-b - Anomalie, prise en charge',
    'Étape process': '5BIS. Réception, anomalie ou dommage',
    'Déclencheur': "Photos reçues, le dossier part au service client",
    Texte: `Merci, nous allons étudier la situation, notre service client vous recontacte au plus vite !`,
  },
  {
    Nom: 'WhatsApp 4bis-c - Anomalie résolue',
    'Étape process': '5BIS. Réception, anomalie ou dommage',
    'Déclencheur': "Après vérification côté Exoboost, situation OK",
    Texte: `Bonne nouvelle, tout est en ordre !

Bienvenue dans l'aventure Exoboost, notre SAV reste disponible si besoin.`,
  },
  {
    Nom: 'WhatsApp 6bis - Points relais fermés',
    'Étape process': '7BIS. Points relais fermés',
    'Déclencheur': '20h le jour de fin, colis non signalé comme déposé',
    Texte: `Les points relais sont fermés pour ce soir.

Pas d'inquiétude : l'option rallonge est disponible ({{prix_rallonge}} €), ou vous pouvez prolonger votre location si besoin.`,
  },
  {
    Nom: 'WhatsApp 6ter - Palier retard',
    'Étape process': '7TER. Palier retard',
    'Déclencheur': "Rallonge expirée, toujours pas déposé. Accompagne l'email légal (Art. 2). Même logique de J+1 à J+4",
    Texte: `Petit rappel : votre {{modele}} n'a pas encore été déposé.

Sans régularisation sous 24h, un jour supplémentaire sera facturé ({{montant_jour}} €).

Besoin d'aide ou d'un peu plus de temps ? Dites-le-nous.`,
  },
  {
    Nom: 'WhatsApp - Contrat non signé J+3',
    'Étape process': '2. Paiement reçu',
    'Déclencheur': 'J+3 sans signature. Appel Lucho le même jour',
    Texte: `Bonjour {{prenom}}, on a remarqué que votre contrat n'est pas encore signé.

Besoin d'aide pour finaliser votre réservation ? Un membre de notre équipe va vous appeler.`,
  },
  {
    Nom: 'WhatsApp - Menu SAV',
    'Étape process': 'Transverse',
    'Déclencheur': "Message libre du client à tout moment. Escalade humaine seulement sur panne avérée (LED erreur, arrêt inopiné, bruit anormal, odeur de brûlé)",
    Texte: `Bonjour ! Comment pouvons-nous vous aider ?

[ Problème technique ]   [ Question sur ma commande ]   [ Procédure de retour ]   [ Autre ]`,
  },
];

const MODELES = [
  ...EMAILS.map((m) => ({ ...m, Canal: 'Email' })),
  ...WHATSAPP.map((m) => ({ ...m, Canal: 'WhatsApp' })),
];

/* ---------------- schema ---------------- */
async function ensureSchema() {
  const res = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, { headers: h });
  if (!res.ok) throw new Error(`lecture schema : ${res.status} ${await res.text()}`);
  const { tables } = await res.json();
  const t = tables.find((x) => x.name === TABLE);
  if (!t) throw new Error(`table ${TABLE} introuvable`);

  // Canal : l'endpoint « update field » d'Airtable n'accepte que name et description,
  // jamais les choix d'un select. Un PATCH des options renvoie un 422 qui parle a tort
  // de changement de type, meme en renvoyant les choix existants avec leur id et leur
  // couleur. La voie officielle est typecast:true a l'ecriture, Airtable cree alors le
  // choix manquant tout seul. C'est ce que fait seed() plus bas.
  const canal = t.fields.find((f) => f.name === 'Canal');
  const have = canal.options.choices.map((c) => c.name);
  const missing = ['WhatsApp'].filter((c) => !have.includes(c));
  console.log(missing.length
    ? `  ~ Canal : ${missing.join(', ')} sera cree par typecast a l'insertion`
    : '  = Canal : WhatsApp deja present');
  // « Appel » n'est volontairement pas ajoute : aucun script d'appel n'existe dans les
  // documents, donc aucun modele a y rattacher. Le canal reste proposable dans le CRM,
  // simplement sans modele, ce qui decrit exactement la realite.

  if (!t.fields.some((f) => f.name === 'Objet')) {
    console.log("  + Objet : nouveau champ texte (objet reel des emails, different du nom du modele)");
    if (APPLY) {
      const w = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables/${t.id}/fields`, {
        method: 'POST', headers: h,
        body: JSON.stringify({ name: 'Objet', type: 'singleLineText', description: "Objet de l'email. Vide pour les autres canaux" }),
      });
      if (!w.ok) throw new Error(`Objet : ${w.status} ${await w.text()}`);
    }
  } else {
    console.log('  = Objet : deja present');
  }
}

/* ---------------- donnees ---------------- */
async function seed() {
  const url = `https://api.airtable.com/v0/${B}/${encodeURIComponent(TABLE)}`;
  const res = await fetch(url, { headers: h });
  if (!res.ok) throw new Error(`lecture ${TABLE} : ${res.status} ${await res.text()}`);
  const { records } = await res.json();
  const existants = new Set(records.map((r) => (r.fields['Nom'] || '').trim()));

  const todo = MODELES.filter((m) => !existants.has(m.Nom));
  for (const m of MODELES) {
    console.log(`  ${existants.has(m.Nom) ? '=' : '+'}  ${m.Canal.padEnd(9)} ${m.Nom}`);
  }
  if (!todo.length) { console.log('\n  Aucun modele a creer.'); return 0; }
  if (!APPLY) return todo.length;

  // Airtable plafonne a 10 enregistrements par appel.
  // typecast:true cree le choix « WhatsApp » dans Canal s'il manque : c'est la seule
  // facon d'ajouter une option a un select via l'API, l'endpoint de schema la refuse.
  for (let i = 0; i < todo.length; i += 10) {
    const lot = todo.slice(i, i + 10).map((fields) => ({ fields }));
    const w = await fetch(url, { method: 'POST', headers: h, body: JSON.stringify({ records: lot, typecast: true }) });
    if (!w.ok) throw new Error(`ecriture : ${w.status} ${await w.text()}`);
  }
  return todo.length;
}

async function main() {
  if (!K || !B) throw new Error('AIRTABLE_API_KEY ou AIRTABLE_BASE_ID manquant dans .env');
  console.log(`\n# Schema ${TABLE}`);
  await ensureSchema();
  console.log(`\n# Modeles (${EMAILS.length} email, ${WHATSAPP.length} WhatsApp)`);
  const n = await seed();
  console.log(APPLY ? `\n${n} modele(s) cree(s).` : `\nSimulation : ${n} modele(s) a creer. Relancer avec --apply.`);
}

main().catch((e) => { console.error('ECHEC :', e.message); process.exit(1); });
