/* Cree la table ETATS DES LIEUX : un etat des lieux = une ligne.
 *
 * Table separee, et pas un champ de plus sur CONTROLES ENTRETIENS. CONTROLES est le
 * controle machine GENERIQUE, partage avec l'onglet Entretien, et il ne porte qu'une
 * ligne a ce jour. Surtout, le questionnaire du 30/08 demande deux choses relationnelles
 * que CONTROLES ne sait pas rendre : retrouver « le dernier etat des lieux RETOUR valide
 * du meme numero de serie » pour reprendre les defauts connus, et rattacher les incidents
 * ouverts au couple location + numero de serie + point. Ces requetes-la veulent des
 * colonnes indexees, pas du texte a analyser.
 *
 * Les REPONSES, elles, partent en JSON dans un seul champ. Un etat des lieux porte plus
 * de trente points dont la liste change avec le questionnaire : une colonne par point
 * ferait une table a refaire a chaque revision du document, pour des donnees que personne
 * ne filtre. Ce qui SE filtre a sa colonne (serie, sens, statut, date, conclusion,
 * retenue). Le format du JSON est celui documente au-dessus de blocs() dans
 * public/etat-des-lieux.js : une seule definition pour la saisie, le PDF et cette table.
 *
 * Usage : node create-etats-des-lieux-table.js [--apply]   (sans --apply : affiche le plan)
 */
'use strict';
require('dotenv').config({ quiet: true });

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;
const APPLY = process.argv.includes('--apply');
const h = { Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };

const dateHeure = {
  type: 'dateTime',
  options: { dateFormat: { name: 'european' }, timeFormat: { name: '24hour' }, timeZone: 'Europe/Paris' },
};

const TABLE = {
  name: 'ETATS DES LIEUX',
  description: "Etat des lieux aller (etape 4) et retour (etape 10). Une ligne = un controle. "
    + "Le detail des points est en JSON dans 'Réponses', au format documente au-dessus de "
    + "blocs() dans public/etat-des-lieux.js. Les colonnes servent au filtrage et a la "
    + "reprise de l'etat precedent du meme numero de serie.",
  fields: [
    { name: 'Référence', type: 'singleLineText',
      description: 'Identifiant lisible du controle, ex. EDL-2026-014-R. Champ principal.' },
    { name: 'Sens', type: 'singleSelect',
      options: { choices: [{ name: 'Aller' }, { name: 'Retour' }] },
      description: 'Aller = preparation du carton (etape 4). Retour = reception (etape 10).' },
    // Statut : la saisie est sequentielle, une section a la fois. Un controle interrompu
    // existe donc a l'etat de brouillon, et ne doit surtout pas etre repris comme
    // « dernier etat valide » du numero de serie au controle suivant.
    { name: 'Statut', type: 'singleSelect',
      options: { choices: [{ name: 'Brouillon' }, { name: 'Validé' }] },
      description: 'Seul un « Validé » fait reference pour le controle suivant.' },
    { name: 'N° de série', type: 'singleLineText',
      description: "Cle de reprise de l'etat precedent. Colonne a part entiere justement pour ca." },
    { name: 'Date du contrôle', ...dateHeure },
    { name: 'Contrôlé par', type: 'singleLineText', description: '{{controle_par_retour}} du questionnaire' },
    { name: 'Modèle', type: 'singleLineText' },
    { name: 'Motorisé', type: 'checkbox', options: { icon: 'check', color: 'greenBright' },
      description: 'Decoche : la section 3 (batterie) ne fait pas partie du questionnaire.' },
    { name: 'Niveau batterie', type: 'number', options: { precision: 0 },
      description: 'En %. Releve seulement, aucun minimum exige du client au retour.' },
    { name: 'Réponses', type: 'multilineText',
      description: 'JSON : points, saisies, precisions, reponses, horodatages, photos. '
        + 'Format documente au-dessus de blocs() dans public/etat-des-lieux.js.' },
    { name: 'Conclusion', type: 'singleSelect',
      options: {
        choices: [
          { name: 'Matériel conforme — aucun nouveau dommage' },
          { name: 'Réserves — dommage ou élément manquant constaté' },
          { name: 'Non conforme — réparation / contrôle nécessaire' },
        ],
      },
      description: 'Les trois libelles du document du 30/08, mot pour mot.' },
    { name: 'Nouveau dommage', type: 'checkbox', options: { icon: 'check', color: 'redBright' },
      description: "Reponse de la section 7. Commande l'apparition de la retenue." },
    // Deux montants et pas un : le document dit que l'operateur peut modifier le total
    // propose. Ecraser la proposition ferait disparaitre ce qui a ete calcule au bareme,
    // et une retenue sur la caution d'un client doit rester justifiable apres coup.
    { name: 'Retenue proposée', type: 'number', options: { precision: 2 },
      description: 'Calculee au bareme du questionnaire. Ne pas ecraser.' },
    { name: 'Retenue validée', type: 'number', options: { precision: 2 },
      description: "Montant reellement retenu, saisi par l'operateur. Vide = proposition acceptee." },
    { name: 'PDF', type: 'multipleAttachments',
      description: "Le document genere. Deuxieme voie de piecesJointes() dans sender.js : "
        + 'a la difference des guides de pj/, celui-ci est propre a un dossier.' },
    { name: 'Créé le', ...dateHeure },
  ],
};

/* Les liens vers LOCATIONS et FLOTTE se posent APRES la creation : l'API de schema veut
 * l'id de la table cible dans les options du champ, et il faut donc avoir lu le schema.
 * Les faire en second evite de coder en dur des id de table qui ne sont pas les memes
 * d'une base a l'autre. */
const LIENS = [
  { name: 'Location', cible: 'LOCATIONS', description: 'Le dossier controle.' },
  { name: 'Machine', cible: 'FLOTTE', description: "L'exosquelette, par son numero de serie." },
];

(async () => {
  const r = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, { headers: h });
  const schema = await r.json();
  if (!r.ok) throw new Error(`schema ${r.status}: ${JSON.stringify(schema)}`);

  const existante = schema.tables.find(t => t.name === TABLE.name);
  const manquants = LIENS.filter(l => !schema.tables.some(t => t.name === l.cible));
  if (manquants.length) throw new Error(`tables cibles absentes : ${manquants.map(l => l.cible).join(', ')}`);

  if (existante) {
    const presents = new Set(existante.fields.map(f => f.name));
    const aAjouter = [...TABLE.fields, ...LIENS].filter(f => !presents.has(f.name));
    console.log(`= ${TABLE.name} existe deja (${existante.fields.length} champs).`);
    if (!aAjouter.length) { console.log('  Rien a ajouter.'); return; }
    console.log(`  Champs manquants : ${aAjouter.map(f => f.name).join(', ')}`);
    console.log('  Ce script ne modifie pas une table existante : ajouter a la main ou ecrire un patch dedie.');
    return;
  }

  const plan = [...TABLE.fields, ...LIENS.map(l => ({ ...l, type: `multipleRecordLinks -> ${l.cible}` }))];
  if (!APPLY) {
    console.log(`+ ${TABLE.name} [${plan.length} champs] (simulation, rien n'est ecrit)`);
    plan.forEach(f => console.log(`    ${f.name.padEnd(20)} [${f.type}]`));
    console.log('\nRelancer avec --apply pour creer.');
    return;
  }

  const res = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, {
    method: 'POST', headers: h, body: JSON.stringify(TABLE),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`creation ${res.status}: ${JSON.stringify(body)}`);
  console.log(`+ ${TABLE.name} creee, id ${body.id}, ${TABLE.fields.length} champs.`);

  for (const l of LIENS) {
    const cible = schema.tables.find(t => t.name === l.cible);
    const fr = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables/${body.id}/fields`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({
        name: l.name, type: 'multipleRecordLinks', description: l.description,
        options: { linkedTableId: cible.id },
      }),
    });
    const fb = await fr.json();
    if (!fr.ok) throw new Error(`champ ${l.name} ${fr.status}: ${JSON.stringify(fb)}`);
    console.log(`  + ${l.name} -> ${l.cible}`);
  }
})().catch(e => { console.error('ECHEC', e.message); process.exit(1); });
