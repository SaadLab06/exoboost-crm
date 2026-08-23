/* Verifie que tout nom de champ Airtable ecrit dans le code existe vraiment dans la base,
 * et que toute valeur de single select proposee par l'interface est un choix valide.
 * Attrape les fautes de frappe avant qu'elles ne deviennent des 422 en production.
 * Usage : node test-schema.js
 */
'use strict';
require('dotenv').config({ quiet: true });
const fs = require('fs');

const K = process.env.AIRTABLE_API_KEY;
const B = process.env.AIRTABLE_BASE_ID;

// cles presentes dans le code mais qui ne sont pas des champs Airtable
const NON_AIRTABLE = new Set([
  'id', '_lane', 'Texte', 'Nom', 'Canal', 'Date', 'Statut', 'Titre', 'Contenu', 'Type',
  'Description', 'Machine', 'Location', 'Client', 'Modèle', 'Notes', 'Coût', 'Adresse',
  'Société', 'Email', 'Téléphone', 'Fournisseur', 'Remarques', 'Référence', 'Étape',
]);

(async () => {
  const r = await fetch(`https://api.airtable.com/v0/meta/bases/${B}/tables`, { headers: { Authorization: `Bearer ${K}` } });
  const schema = await r.json();
  if (!r.ok) throw new Error(`schema ${r.status}`);

  const allFields = new Set();
  const byTable = {};
  const choicesOf = {};
  for (const t of schema.tables) {
    byTable[t.name] = new Set(t.fields.map(f => f.name));
    for (const f of t.fields) {
      allFields.add(f.name);
      if (f.type === 'singleSelect') choicesOf[`${t.name}::${f.name}`] = new Set((f.options.choices || []).map(c => c.name));
    }
  }

  let bad = 0;
  const ko = m => { console.log('  ECHEC ' + m); bad++; };
  // rental.js est inclus depuis le 23/08 : STEPS, RENDUES et la grille tarifaire y ont
  // demenage, sans quoi la couverture de ce test aurait retreci en silence.
  // scheduler.js est volontairement EXCLU d'ici : ses tableaux contiennent des noms de
  // modeles de messages, pas des noms de champs. Il a son propre controle en section 5.
  const js = ['public/app.js', 'public/rental.js', 'shopify-sync.js']
    .map(f => fs.readFileSync(f, 'utf8')).join('\n');

  // 1) tout ['Champ'] et data-xx="Champ" doit exister quelque part dans la base
  console.log('# noms de champs references dans le code');
  const seen = new Set();
  for (const m of js.matchAll(/\['([A-ZÀ-Ý][^'\]]{2,40})'\]/g)) seen.add(m[1]);
  for (const m of js.matchAll(/data-(?:lf|cf|mf)(?:-bool|-dt)?="([^"]+)"/g)) seen.add(m[1]);
  for (const m of js.matchAll(/(?:drawerField|clientField)\([a-z]+, '([^']+)'/g)) seen.add(m[1]);
  let checked = 0;
  for (const name of seen) {
    if (NON_AIRTABLE.has(name) || name.includes('${')) continue; // interpolation, pas un nom de champ
    checked++;
    if (!allFields.has(name)) ko(`champ inconnu dans la base : "${name}"`);
  }
  console.log(`  ${checked} nom(s) verifie(s) sur ${seen.size} trouve(s)`);

  // 2) les champs ecrits explicitement, table par table
  console.log('# champs ecrits, par table');
  const WRITES = {
    CLIENTS: ['Nom', 'Email', 'Téléphone', 'Adresse', 'Notes', 'Âge', 'Taille (cm)', 'Poids (kg)',
      'Contre-indications', "Conditions d'usage acceptées", 'Horodatage éligibilité'],
    LOCATIONS: ['Référence', 'N° commande', 'Modèle commandé', 'Date début', 'Date fin prévue',
      'Durée (jours)', 'Prix location', 'Option Sérénité', 'Montant Option Sérénité', 'Caution',
      'Prix total', 'Notes', 'Client', 'Étape', 'Machine envoyée', 'Jours de retard', 'Loyer final',
      'Date retour effective', 'N° suivi aller', 'N° suivi retour', 'Point relais', 'Caution remboursée'],
    'CONTROLES ENTRETIENS': ['Titre', 'Type', 'Date', 'Statut global', 'Réalisé par', 'Description',
      'Machine', 'Location', 'Statut incident', 'Lien photos', 'Coût',
      'Structure', 'Sangles & tissu', 'Électronique', 'Batterie', 'Connectivité', 'Emballage', 'Usures existantes'],
    COMMUNICATIONS: ['Titre', 'Canal', 'Statut', 'Date', 'Contenu', 'Location', 'Client'],
    FLOTTE: ['N° série', 'Statut', 'Date achat', 'Fournisseur', 'Remarques', 'Lien photos'],
  };
  for (const [t, fields] of Object.entries(WRITES)) {
    for (const f of fields) if (!byTable[t].has(f)) ko(`${t} / "${f}" absent`);
  }
  console.log(`  ${Object.values(WRITES).flat().length} champ(s) d'ecriture verifie(s)`);

  // 3) valeurs de single select proposees par l'interface
  console.log('# valeurs de single select');
  const SELECTS = [
    ['CONTROLES ENTRETIENS::Type', /const ENT_TYPES = \[([^\]]+)\]/, ['Incident']],
    ['CONTROLES ENTRETIENS::Statut global', /const ENT_STATUTS = \[([^\]]+)\]/, []],
    ['CONTROLES ENTRETIENS::Statut incident', /const INC_STATUTS = \[([^\]]+)\]/, []],
    ['FLOTTE::Statut', /const FLOTTE_STATUTS = \[([^\]]+)\]/, []],
    ['CONTROLES ENTRETIENS::Type', /const ENT_TRAVAIL = \[([^\]]+)\]/, []],
    // STEPS a demenage dans rental.js le 23/08. Il pilote le planificateur (une etape
    // inconnue et les relances ne partent jamais), donc il doit rester verifie.
    ['LOCATIONS::Étape', /const STEPS = \[([^\]]+)\]/, []],
    ['LOCATIONS::Étape', /const RENDUES = \[([^\]]+)\]/, []],
  ];
  for (const [key, re, extra] of SELECTS) {
    const m = js.match(re);
    if (!m) { ko(`constante introuvable pour ${key}`); continue; }
    const vals = m[1].split(',').map(v => v.trim().replace(/^'|'$/g, '')).filter(Boolean).concat(extra);
    for (const v of vals) if (!choicesOf[key] || !choicesOf[key].has(v)) ko(`${key} : "${v}" n'est pas un choix valide`);
  }
  for (const v of ['SMS', 'Email', 'WhatsApp', 'Appel']) {
    if (!choicesOf['COMMUNICATIONS::Canal'].has(v)) ko(`COMMUNICATIONS/Canal : "${v}" invalide`);
  }
  for (const v of ['À envoyer', 'Envoyé']) {
    if (!choicesOf['COMMUNICATIONS::Statut'].has(v)) ko(`COMMUNICATIONS/Statut : "${v}" invalide`);
  }
  console.log('  canaux et statuts de communication verifies');

  /* 5) le planificateur nomme des modeles de messages. Un nom mal orthographie ne casse
   * rien de visible : la relance est simplement sautee, silencieusement, et personne ne
   * s'en apercoit avant qu'un client ne soit pas relance. */
  console.log('# modeles references par le planificateur');
  const sched = fs.readFileSync('public/scheduler.js', 'utf8');
  // Tous les litteraux qui ressemblent a un nom de modele, d'ou qu'ils viennent : les
  // paliers de retard passent leur tableau en argument, pas via une cle `modeles:`.
  const cites = new Set([...sched.matchAll(/'((?:Email|WhatsApp|SMS) [^']+)'/g)].map(m => m[1]));
  const rm = await fetch(`https://api.airtable.com/v0/${B}/${encodeURIComponent('MODELES MESSAGES')}?pageSize=100`,
    { headers: { Authorization: `Bearer ${K}` } });
  const enBase = new Set(((await rm.json()).records || []).map(x => (x.fields['Nom'] || '').trim()));
  for (const nom of cites) if (!enBase.has(nom)) ko(`modele "${nom}" absent de MODELES MESSAGES`);
  console.log(`  ${cites.size} modele(s) reference(s) verifie(s)`);

  // 4) ids DOM
  console.log('# ids DOM');
  const html = fs.readFileSync('public/index.html', 'utf8');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  for (const m of fs.readFileSync('public/app.js', 'utf8').matchAll(/\sid="([a-zA-Z0-9_-]+)"/g)) ids.add(m[1]);
  const used = new Set([...fs.readFileSync('public/app.js', 'utf8').matchAll(/\$\$?\('#([a-zA-Z0-9_-]+)'/g)].map(m => m[1]));
  for (const id of used) if (!ids.has(id)) ko(`id introuvable : #${id}`);
  console.log(`  ${used.size} id(s) verifie(s)`);

  console.log(bad ? `\n${bad} probleme(s).` : '\nTOUT OK');
  process.exitCode = bad ? 1 : 0;
})().catch(e => { console.error('ECHEC', e.message); process.exitCode = 1; });
