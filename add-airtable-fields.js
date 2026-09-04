/* Ajoute les champs manquants au CRM. Purement additif : ne renomme ni ne supprime rien,
 * et saute tout champ déjà présent. Faire tourner backup-airtable.js avant.
 * Usage : node add-airtable-fields.js [--apply]   (sans --apply : simulation)
 */
'use strict';
require('dotenv').config({ quiet: true });

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const APPLY = process.argv.includes('--apply');
const h = { Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };

const EUR  = { precision: 2, symbol: '\u20AC' };
const INT  = { precision: 0 };
const CHK  = { icon: 'check', color: 'greenBright' };
const STAMP = { dateFormat: { name: 'european' }, timeFormat: { name: '24hour' }, timeZone: 'Europe/Paris' };

const PLAN = {
  CLIENTS: [
    { name: '\u00C2ge',                          type: 'number',        options: INT,  description: "\u00C2ge d\u00E9clar\u00E9 au formulaire d'\u00E9ligibilit\u00E9" },
    { name: 'Taille (cm)',                       type: 'number',        options: INT,  description: "Mensuration d\u00E9clar\u00E9e au formulaire d'\u00E9ligibilit\u00E9" },
    { name: 'Poids (kg)',                        type: 'number',        options: INT,  description: "Mensuration d\u00E9clar\u00E9e au formulaire d'\u00E9ligibilit\u00E9" },
    { name: 'Contre-indications',                type: 'multilineText',                description: 'Contre-indications m\u00E9dicales d\u00E9clar\u00E9es' },
    { name: "Conditions d'usage accept\u00E9es", type: 'checkbox',      options: CHK,  description: "D\u00E9claration sur l'honneur valid\u00E9e" },
    { name: 'Horodatage \u00E9ligibilit\u00E9',  type: 'dateTime',      options: STAMP, description: "Date et heure de validation du formulaire d'\u00E9ligibilit\u00E9" },
    // {{prenom}} est utilise par presque tous les messages. "Nom" porte le nom complet
    // et sert de cle de rapprochement a la synchro : on ne le touche pas, on ajoute a cote.
    { name: 'Pr\u00E9nom', type: 'singleLineText', description: 'Prenom seul, pour les gabarits de messages. Nom reste le nom complet' },
  ],
  LOCATIONS: [
    // Un prix se conserve tel qu'il etait au moment de la commande : on le stocke,
    // on ne le recalcule pas. Le type de caution (Complete/Reduite), lui, se deduit
    // toujours d'Option Serenite : le CRM l'affiche, aucun champ a creer.
    { name: 'Montant Option S\u00E9r\u00E9nit\u00E9', type: 'currency', options: EUR, description: 'Tarif applique a la commande. Go 39, Pro 39, Carbon 49, Ultra 49' },
    { name: 'Jours de retard', type: 'number', options: INT, description: 'Ecrit par le CRM a chaque enregistrement : retour effectif moins echeance reelle (rallonges comprises)' },
    { name: 'Loyer final',     type: 'currency', options: EUR, description: 'Montant final a la cloture : loyer initial + rallonge + retard' },
    // Cas Collardey (21/08) : appareil rendu tres abime, le client propose de le racheter.
    // La machine doit alors sortir du parc, sinon elle reste proposee aux locations suivantes.
    { name: 'Issue', type: 'singleSelect',
      options: { choices: [
        { name: 'Retour normal', color: 'greenBright' },
        { name: 'Rachat par le client', color: 'blueBright' },
        { name: 'Perte / non-restitution', color: 'redBright' },
      ] },
      description: 'Comment la location se termine. Rachat : la machine passe en Vendu dans FLOTTE' },
    { name: 'Montant rachat', type: 'currency', options: EUR, description: 'Prix paye par le client qui rachete l appareil loue' },

    // --- 22/08 : decisions de Lukas sur les corrections du pipeline V11 ---
    // Decision 2 : "ce qui rend une location valide, c'est le paiement accepte sur Shopify".
    // La synchro lit deja displayFinancialStatus mais ne s'en sert que pour ecarter EXPIRED/VOIDED,
    // puis l'enterre dans une note texte. Sans ce champ la regle est inapplicable.
    // Valeurs = celles de Shopify telles quelles, pour eviter une couche de traduction.
    { name: 'Statut paiement', type: 'singleSelect',
      options: { choices: [
        { name: 'PAID', color: 'greenBright' },
        { name: 'PARTIALLY_PAID', color: 'yellowBright' },
        { name: 'PARTIALLY_REFUNDED', color: 'orangeBright' },
        { name: 'REFUNDED', color: 'grayBright' },
        { name: 'PENDING', color: 'yellowBright' },
        { name: 'AUTHORIZED', color: 'blueBright' },
        { name: 'VOIDED', color: 'redBright' },
        { name: 'EXPIRED', color: 'redBright' },
      ] },
      description: 'displayFinancialStatus Shopify, recopie tel quel. Sert au calcul du statut parc' },

    // Decision 1 : la signature sort du champ Etape et devient un axe independant.
    // "Contrat signe" (case a cocher) existe deja et n'est pas supprime : il reste
    // le temoin historique, ces champs le remplacent pour toute logique nouvelle.
    { name: 'Signature statut', type: 'singleSelect',
      options: { choices: [
        { name: 'Non envoyé', color: 'grayBright' },
        { name: 'Envoyé', color: 'yellowBright' },
        { name: 'Signé', color: 'greenBright' },
      ] },
      description: 'Axe independant de l Etape : une location peut avancer sans signature' },
    { name: 'Signature envoyée le', type: 'dateTime', options: STAMP, description: 'Envoi de la liasse contractuelle' },
    { name: 'Signature signée le',  type: 'dateTime', options: STAMP, description: 'Clic Signer du client' },
    { name: 'Contrat PDF', type: 'url', description: 'Lien vers le contrat signe archive' },

    // Preuve exigee par la Convention de preuve du contrat V13 lui-meme (§ Valeur legale
    // de la signature electronique) : horodatage (deja Signature signee le ci-dessus),
    // IP, "informations de connexion" (user agent), et "l'empreinte numerique du document
    // signe" — nom du champ calque sur cette formulation du contrat, pas invente a cote.
    { name: 'Signature IP', type: 'singleLineText', description: 'Adresse IP au clic sur Signer, preuve eIDAS' },
    { name: 'Signature navigateur', type: 'singleLineText', description: 'User-Agent au clic sur Signer, preuve eIDAS' },
    { name: 'Signature empreinte', type: 'singleLineText', description: 'SHA-256 du contrat exact affiche au moment de la signature, pour en prouver le contenu' },

    // Etape 3 : la maquette v15 affiche « Lien etiquette aller · Lien etiquette retour ».
    // Aujourd'hui la zone ne montre que les numeros de suivi : il n'existe nulle part ou
    // Jay depose les PDF. Gauthier, 02/09 16:32 : « s'assurer que la zone Etiquette aller
    // + retour affiche bien les liens des docs quand jay les a charges ». Meme type que
    // Contrat PDF, pour rester sur le meme geste (coller une URL).
    { name: 'Étiquette aller',  type: 'url', description: 'Lien vers le PDF de l etiquette aller, depose par Jay' },
    { name: 'Étiquette retour', type: 'url', description: 'Lien vers le PDF de l etiquette retour prepayee, depose par Jay' },

    // Etape 10 : le montant propose par le bareme et le montant reellement valide
    // sont deux choses differentes, Lukas peut ajuster a la main.
    { name: 'Montant retenue proposé', type: 'currency', options: EUR, description: 'Calcule depuis le bareme et les dommages saisis. Jamais envoye au client tel quel' },
    { name: 'Montant retenue validé', type: 'currency', options: EUR, description: 'Montant approuve. Peut differer du montant propose' },
    { name: 'Retenue validée par', type: 'singleLineText', description: 'Qui a approuve la retenue' },
    { name: 'Retenue validée le', type: 'dateTime', options: STAMP, description: 'Date d approbation, debloque l envoi de la facture' },
  ],
  FLOTTE: [
    { name: 'Lien photos', type: 'url', description: 'Lien vers le groupe / album photo Signal de la machine' },
    // {{valeur_remplacement}} de la mise en demeure J+5. "Prix achat HT" existe
    // mais ce n'est pas la meme valeur : on remplace au prix du jour, pas au prix paye.
    { name: 'Valeur remplacement', type: 'currency', options: EUR, description: 'Valeur facturee au client en cas de non-restitution. Different du prix d achat' },
  ],
  'CONTROLES ENTRETIENS': [
    { name: 'Statut incident', type: 'singleSelect',
      options: { choices: [{ name: 'Ouvert', color: 'redBright' }, { name: 'R\u00E9solu', color: 'greenBright' }] },
      description: 'Registre des incidents : lignes de Type = Incident uniquement' },
    { name: 'Lien photos', type: 'url', description: 'Lien vers le groupe / album photo Signal du controle ou de l incident' },
    // Demande par la V11 aux etapes 6 et 10. "Cout" existe deja et porte le montant,
    // il ne manquait que le texte de resolution pour fermer un incident proprement.
    { name: 'Résolution', type: 'multilineText', description: 'Comment l incident a ete resolu. Renseigne a la cloture' },
  ],
};

/* Applique un sous-ensemble du PLAN (meme forme : { TABLE: [champs] }). Reutilisee par ce
 * fichier pour tout appliquer, et par les scripts d'une fonctionnalite precise (ex.
 * apply-signature-fields.js) qui ne veulent creer QUE leurs propres champs, pas tout ce
 * qui traine encore en attente ailleurs dans PLAN. */
async function appliquerChamps(plan, { apply = APPLY } = {}) {
  const r = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, { headers: h });
  const schema = await r.json();
  if (!r.ok) throw new Error(`schema ${r.status}: ${JSON.stringify(schema)}`);

  let created = 0, skipped = 0;
  for (const [tableName, fields] of Object.entries(plan)) {
    const table = schema.tables.find(t => t.name === tableName);
    if (!table) { console.log(`!! table introuvable : ${tableName}`); continue; }
    const existing = new Set(table.fields.map(f => f.name));
    for (const f of fields) {
      if (existing.has(f.name)) { console.log(`  = ${tableName} / ${f.name} (existe deja)`); skipped++; continue; }
      if (!apply) { console.log(`  + ${tableName} / ${f.name} [${f.type}]  (simulation)`); created++; continue; }
      const res = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables/${table.id}/fields`, {
        method: 'POST', headers: h, body: JSON.stringify(f),
      });
      const body = await res.json();
      if (!res.ok) { console.log(`  x ${tableName} / ${f.name} -> ${res.status} ${JSON.stringify(body)}`); continue; }
      console.log(`  + ${tableName} / ${f.name} [${f.type}] cree`);
      created++;
    }
  }
  console.log(apply ? `\n${created} champ(s) cree(s), ${skipped} deja present(s).`
                    : `\nSIMULATION : ${created} a creer, ${skipped} deja present(s). Relancer avec --apply.`);
  return { created, skipped };
}

module.exports = { PLAN, appliquerChamps };

// Ne s'auto-execute que lance directement (node add-airtable-fields.js), jamais quand un
// autre script fait require('./add-airtable-fields') pour reutiliser PLAN/appliquerChamps.
if (require.main === module) {
  appliquerChamps(PLAN).catch(e => { console.error('ECHEC', e.message); process.exit(1); });
}
