/* Lit le .docx « Emails & SMS - Pipeline Locations Exoboost V15 » (Gauthier, 02/09) et
 * en sort un JSON structure, un objet par message.
 *
 * Pourquoi un extracteur et pas un copier-coller : le document fait autorite et sera
 * renvoye corrige. Retaper 18 messages a la main, c'est 18 occasions d'introduire une
 * faute dans un texte qui part chez un client. Le jour ou une v2 arrive, on relance
 * cette commande et on compare deux JSON.
 *
 * Ce script N'ECRIT RIEN dans Airtable. Il produit un fichier, rien d'autre.
 * L'injection est une etape separee, qui attend deux decisions (voir le rapport).
 *
 * `node extract-modeles-v15.js [chemin.docx]`  ->  docs/sources/modeles-v15.json
 *
 * ATTENTION avant de relancer : modeles-v15.json porte un champ `patchesManuelles`,
 * des corrections envoyees par Gauthier au chat (pas dans le docx) apres la premiere
 * extraction. Un nouveau `node extract-modeles-v15.js` les ecrase silencieusement.
 * Les reappliquer, ou les reporter dans le prochain docx avant de le demander. */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const docx = process.argv[2] || path.join(__dirname, 'docs', 'sources', 'original', 'Emails_SMS_Pipeline_Exoboost_V15.docx');
const sortie = path.join(__dirname, 'docs', 'sources', 'modeles-v15.json');

/* Un .docx est un zip ; document.xml porte le texte. On passe par `unzip -p` plutot
 * que d'ajouter une dependance : le seul besoin est de lire une entree du zip. */
function texteDuDocx(f) {
  const xml = execFileSync('unzip', ['-p', f, 'word/document.xml'], { maxBuffer: 32 * 1024 * 1024 }).toString('utf8');
  return xml
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

/* Le document est une suite de blocs plats : une ligne d'etape, puis pour chaque
 * message une ligne titre (MAIL n / SMS n), parfois « Pieces Jointes : », parfois
 * « Objet : », puis le corps jusqu'au titre suivant. On decoupe la-dessus. */
const RE_ETAPE = /^Étape\s+(\d+)\s*[—-]\s*(.+)$/;
const RE_TITRE = /^(MAIL|SMS)\s+([\d.]+)\s*(bis|ter)?\s*[·.]?\s*(.*)$/i;

function parse(texte) {
  const lignes = texte.split('\n').map(l => l.replace(/\s+$/, ''));
  const out = [];
  let etape = '';
  let cur = null;
  const clore = () => {
    if (!cur) return;
    cur.texte = cur.corps.join('\n').replace(/^\n+|\n+$/g, '');
    delete cur.corps;
    out.push(cur);
    cur = null;
  };
  for (const l of lignes) {
    const e = l.trim().match(RE_ETAPE);
    /* Le titre de l'etape 8 porte une consigne de refonte a la suite du nom
       (« En retard -> on supprime l'escalade... »). On garde le nom, la consigne est
       traitee a part : elle change le planificateur, pas un modele de message. */
    if (e) { clore(); etape = `${e[1]}. ${e[2].split(/\s*->\s*/)[0].trim()}`; continue; }
    const t = l.trim().match(RE_TITRE);
    if (t) {
      clore();
      const suffixe = (t[3] || '').toLowerCase();
      cur = {
        etape,
        canal: t[1].toUpperCase() === 'MAIL' ? 'Email' : 'SMS',
        numero: t[2] + suffixe,
        // Le libelle du document, nettoye des remarques entre parentheses : elles
        // s'adressent a nous (« numero a changer dans le CRM »), pas au client.
        libelle: t[4].replace(/\s*\([^)]*\)\s*/g, ' ').trim(),
        supprimer: /à supprimer/i.test(l),
        pieces: '',
        objet: '',
        corps: [],
      };
      continue;
    }
    if (!cur) continue;
    const pj = l.trim().match(/^Pièces?\s+Jointes?\s*:\s*(.*)$/i);
    if (pj) { cur.pieces = pj[1].trim(); continue; }
    const ob = l.trim().match(/^Objet\s*:\s*(.*)$/i);
    if (ob) { cur.objet = ob[1].trim(); continue; }
    cur.corps.push(l);
  }
  clore();
  return out;
}

const messages = parse(texteDuDocx(docx)).filter(m => m.texte || m.supprimer);

/* Les variables reclamees par les nouveaux textes. Celles qui n'ont pas de source dans
 * le CRM partiraient telles quelles chez le client, entre accolades. C'est le premier
 * point a trancher avant toute injection. */
const VARIABLES_CONNUES = ['prenom', 'modele', 'date_debut', 'date_fin', 'adresse_client',
  'adresse_point_relais', 'loyer_total_ttc', 'montant_caution', 'depot_garantie',
  'montant_jour', 'prix_rallonge', 'numero_jour', 'jours_retard', 'valeur_remplacement'];

const variables = new Set();
for (const m of messages) {
  for (const v of `${m.objet}\n${m.texte}`.matchAll(/\{\{([^}]+)\}\}/g)) variables.add(v[1].trim());
}
const sansSource = [...variables].filter(v => !VARIABLES_CONNUES.includes(v)).sort();

fs.mkdirSync(path.dirname(sortie), { recursive: true });
/* Garde-fou. Le JSON existant peut porter des corrections envoyees au chat et absentes
 * du docx (champ patchesManuelles). Depuis le 02/09 elles sont INJECTEES DANS AIRTABLE :
 * les ecraser en silence remettrait en production des SMS hors GSM-7, qui coutent le
 * double, et deux mails sans objet. On refuse, on liste, et on laisse decider. */
if (fs.existsSync(sortie) && !process.argv.includes('--force')) {
  const ancien = JSON.parse(fs.readFileSync(sortie, 'utf8'));
  const patches = ancien.patchesManuelles || [];
  if (patches.length) {
    console.error(`Refus : ${sortie} porte ${patches.length} correction(s) manuelle(s) absente(s) du docx :`);
    for (const p of patches) console.error('  ! ' + p);
    console.error('\nVerifier que le nouveau docx les reprend, puis relancer avec --force.');
    console.error('Sinon les reappliquer a la main apres extraction.');
    process.exit(1);
  }
}

fs.writeFileSync(sortie, JSON.stringify({
  source: path.basename(docx),
  extraitLe: new Date().toISOString().slice(0, 10),
  messages,
  variablesSansSource: sansSource,
}, null, 2));

console.log('OK ' + sortie);
console.log('   ' + messages.length + ' message(s) : '
  + messages.filter(m => m.canal === 'Email').length + ' Email, '
  + messages.filter(m => m.canal === 'SMS').length + ' SMS, '
  + messages.filter(m => m.supprimer).length + ' a supprimer');
for (const m of messages) {
  console.log(`   ${m.supprimer ? 'SUPPR' : '     '} ${m.canal} ${m.numero.padEnd(5)} ${m.etape.padEnd(26)} ${m.libelle}`);
}
if (sansSource.length) {
  console.log('\n   VARIABLES SANS SOURCE dans le CRM (' + sansSource.length + ') :');
  for (const v of sansSource) console.log('     ! {{' + v + '}}');
}
