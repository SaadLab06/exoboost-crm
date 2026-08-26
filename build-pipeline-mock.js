/* Maquette statique de l'onglet Pipeline restructure selon le Pipeline Global V11
 * de Lukas (docs/sources/pipeline-v11.md). A valider avant de migrer Airtable et le CRM.
 * Les colonnes sont les etapes V11 (1 a 10), chaque en-tete liste ses taches V11.
 * Les locations reelles sont posees dans leur colonne V11 via la table de passage
 * VERS_V11 ci-dessous — les donnees Airtable portent encore les anciens noms.
 * L'etape 0 (Nouvel appareil) vit dans l'onglet Parc, pas ici. Annulée reste un etat
 * de sortie hors spec V11 (la synchro Shopify l'ecrit), colonne omise si vide.
 * Le design de carte (bande de statut, chronologie) est celui valide le 25/08.
 *
 * Donnees REELLES de la derniere sauvegarde. Sortie : review-pipeline-v11-<date>.html
 * (gitignore : donnees clients, ne jamais committer). Usage : node build-pipeline-mock.js */
'use strict';
const fs = require('fs');
const path = require('path');
const R = require('./public/rental');

const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const b = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const flat = t => (b.data[t] || []).map(r => ({ id: r.id, createdTime: r.createdTime, ...r.fields }));
const LOCS = flat('LOCATIONS'), FLOTTE = flat('FLOTTE'), CLIENTS = flat('CLIENTS'), COMMS = flat('COMMUNICATIONS');
const CTRLS = flat('CONTROLES ENTRETIENS');

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const byId = (arr, id) => arr.find(x => x.id === id);
const fmtD = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '';
const fmtDT = iso => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d) || iso.length <= 10) return fmtD(String(iso).slice(0, 10));
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const CANAL_COURT = { SMS: 'SMS', Email: 'Mail', WhatsApp: 'WA', Appel: 'Tél', Action: 'Act' };

// Meme raccourcissement que le CRM : [auto x], nom de modele et reference retires.
function labelCourt(titre, ref) {
  const code = (titre.match(/^\[auto ([^\]]+)\]/) || [])[1];
  let l = titre.replace(/^\[auto [^\]]+\]\s*/, '');
  if (ref) l = l.split(' - ' + ref).join('');
  l = l.replace(/^(Email|SMS|WhatsApp|Appel)\s+\S+\s+-\s+/, '');
  return code ? `${l} (${code})` : l;
}

/* Le parcours complet d'une location a travers les jalons V11, calcule uniquement depuis
 * ce que les donnees prouvent. C'est la reponse a Lukas : « for pipeline I want it visible
 * for all actions... so we know for every rent where we are and what happen ».
 * Etats : ok (fait, vert) / file (attend quelqu'un ou un envoi, orange) /
 * absent (le systeme qui produirait cet evenement n'existe pas, rouge) / futur (gris). */
function jalons(loc, comms) {
  const j = [];
  const etapeV11 = VERS_V11[loc['Étape'] || ''] || '';
  const num = etapeV11 === 'Annulée' ? -1 : parseInt(etapeV11, 10) || 0;
  const rendu = !!loc['Date retour effective'] || num >= 8;
  /* Echeance reelle avec rallonges. joursRetard ne compte qu'une fois l'appareil rendu,
   * donc le retard d'une location encore dehors se calcule contre aujourd'hui. */
  const fin = R.finEffective(loc, LOCS) || '';
  const today = new Date().toISOString().slice(0, 10);
  const joursDepasses = fin && fin < today
    ? Math.round((new Date(today + 'T12:00:00') - new Date(fin + 'T12:00:00')) / 86400000) : 0;
  const push = (t, s, d) => j.push({ t, s, d: d || '' });

  push('Commande créée', 'ok', fmtD((loc.createdTime || '').slice(0, 10)));

  const conf = comms.find(m => /Confirmation de commande|Bienvenue commande/.test(m['Titre'] || ''));
  if (conf && conf['Statut'] === 'Envoyé') push('Confirmation client', 'ok', 'envoyée ' + fmtDT(conf['Date']));
  else if (conf) push('Confirmation client', 'file', 'en file, jamais partie (pas de fournisseur branché)');
  else push('Confirmation client', 'absent', 'jamais mise en file');

  if (R.signatureEtat(loc) === 'Signé') push('Contrat signé', 'ok', fmtD(loc['Signature signée le']));
  else push('Contrat', 'absent', 'jamais envoyé — système de signature à construire');

  if (loc['N° suivi aller']) push('Étiquette Chronopost', 'ok', 'suivi ' + loc['N° suivi aller']);
  else if (num >= 3) push('Étiquette Chronopost', 'absent', 'aucune — API Chronopost à construire');
  else if (num >= 0) push('Étiquette Chronopost', 'futur');

  if (loc['Date envoi colis']) push('Expédition', 'ok', fmtD(loc['Date envoi colis']));
  else if (num >= 4) push('Expédition', 'ok', 'faite, date non tracée');
  else if (num >= 0) push('Expédition', 'futur');

  if (num >= 5) push('Livraison au relais', 'absent', 'aucun signal — webhook Chronopost absent');
  else if (num >= 0) push('Livraison au relais', 'futur');

  const rappel = comms.find(m => /Rappel J-24h|Rappel fin/.test(m['Titre'] || ''));
  if (rappel) push('Rappel J-24h', rappel['Statut'] === 'Envoyé' ? 'ok' : 'file',
    rappel['Statut'] === 'Envoyé' ? fmtDT(rappel['Date']) : 'en file');
  else if (num >= 4 && !rendu && fin >= today) push('Rappel J-24h', 'futur', 'attendu le ' + fmtD(R.shiftYmd(fin, -1)));
  else if (num >= 4) push('Rappel J-24h', 'absent', 'jamais parti');

  const ral = R.rallonges(loc, LOCS).length;
  if (ral) push('Prolongation', 'ok', ral + ' rallonge' + (ral > 1 ? 's' : ''));

  if (loc['Date retour effective']) push('Retour reçu', 'ok', fmtD(loc['Date retour effective']));
  else if (num >= 8) push('Retour', 'ok', loc['Issue'] === 'Rachat par le client'
    ? 'rachat par le client, pas de retour' : 'clôturée, date non tracée');
  else if (num >= 4 && joursDepasses > 0) push('Retour', 'file', 'attendu le ' + fmtD(fin) + ' — dépassé J+' + joursDepasses + ', escalade en file');
  else if (num >= 4) push('Retour', 'futur', fin ? 'attendu le ' + fmtD(fin) : '');

  /* Une ligne CONTROLES datee avant l'echeance est une inspection de depart, pas le
   * controle retour (cas reel : 1013, inspection le jour de l'expedition). */
  const ctrl = CTRLS.find(c => (c['Location'] || []).includes(loc.id)
    && (!fin || (c['Date'] || '').slice(0, 10) >= fin || !!loc['Date retour effective']));
  if (ctrl && rendu) push('Contrôle retour', 'ok', fmtD((ctrl['Date'] || '').slice(0, 10)));
  else if (rendu && num !== -1) push('Contrôle retour', 'file', 'à saisir dans Entretien');

  if (['Oui', 'Partielle'].includes(loc['Caution remboursée'] || ''))
    push('Caution remboursée', 'ok', loc['Montant remboursé'] ? loc['Montant remboursé'] + ' €' : '');
  else if (rendu && num !== -1) push('Caution', 'file', 'à rembourser');
  else if (num >= 0) push('Caution', 'futur');

  if (num === 9 || rendu) push('Facture', 'absent', 'aucune — génération à construire');
  return j;
}

function carte(loc) {
  const client = byId(CLIENTS, (loc['Client'] || [])[0]);
  const machine = byId(FLOTTE, (loc['Machine envoyée'] || [])[0]);
  const comms = COMMS.filter(m => (m['Location'] || []).includes(loc.id))
    .sort((a, c) => String(c['Date'] || '').localeCompare(String(a['Date'] || '')));
  const enAttente = comms.filter(m => m['Statut'] === 'À envoyer').length;
  const retard = R.joursRetard(loc, LOCS);
  const etape = loc['Étape'] || '';
  const rendu = loc['Date retour effective'] || etape.startsWith('8') || etape === '9. Clôturée';
  const cautionDue = etape !== 'Annulée' && rendu && !['Oui', 'Partielle'].includes(loc['Caution remboursée'] || '');
  const signee = !!loc['Signature signée le'] || loc['Contrat signé'];
  /* Contrat : rouge seulement a partir de la preparation — non signe a l'etape commande
   * est l'etat normal de chaque dossier neuf, le colorer partout tuerait le balayage. */
  const contratAlerte = !signee && /^[3-8]/.test(etape);

  const chips = [
    machine ? `<span class="chip ok">${esc(machine['Nom'])}</span>` : `<span class="chip warn">machine ?</span>`,
    signee ? `<span class="chip quiet">Contrat OK</span>`
           : `<span class="chip ${contratAlerte ? 'bad' : 'quiet'}">Contrat non signé</span>`,
    cautionDue ? `<span class="chip violet">Caution à rembourser</span>` : '',
    retard !== null && retard > 0 && !rendu ? `<span class="chip bad">Retard J+${retard}</span>` : '',
    enAttente ? `<span class="chip warn">${enAttente} à envoyer</span>` : '',
  ].filter(Boolean).join('');

  const ev = comms.map(m => {
    const action = m['Canal'] === 'Action';
    const attente = m['Statut'] === 'À envoyer';
    const cls = attente ? 'attente' : action ? 'fait' : m['Statut'] === 'Envoyé' ? 'envoye' : '';
    const det = action ? (m['Par'] ? 'par ' + esc(m['Par']) : '') : esc(m['Statut'] || '');
    return `<div class="ev ${cls}" title="${esc(m['Titre'])}"><span class="ev-d">${fmtDT(m['Date'])}</span>` +
      `<span class="ev-c">${CANAL_COURT[m['Canal']] || esc(m['Canal'] || '')}</span>` +
      `<span class="ev-l">${esc(labelCourt(m['Titre'] || '', loc['Référence']))}</span>` +
      (det ? `<span class="ev-s">${det}</span>` : '') + `</div>`;
  });
  const visibles = ev.slice(0, 4).join('');
  const anciens = ev.length > 4
    ? `<details class="plus"><summary>${ev.length - 4} plus ancien${ev.length - 4 > 1 ? 's' : ''}</summary>${ev.slice(4).join('')}</details>` : '';
  const chrono = ev.length ? `<div class="chrono">${visibles}${anciens}</div>`
    : `<div class="chrono chrono-vide">aucun message pour cette location</div>`;

  const jl = jalons(loc, comms);
  /* D'abord ce qu'un operateur peut faire (orange), sinon le premier systeme manquant. */
  const prochaine = jl.find(x => x.s === 'file') || jl.find(x => x.s === 'absent');
  const parcours = `<div class="parcours">` + jl.map(x =>
    `<div class="jl ${x.s}"><span class="jl-dot"></span><span class="jl-t">${esc(x.t)}</span>` +
    (x.d ? `<span class="jl-d">${esc(x.d)}</span>` : '') + `</div>`).join('') + `</div>` +
    (prochaine ? `<div class="next">→ Prochaine action : ${esc(prochaine.t)}${prochaine.d ? ' — ' + esc(prochaine.d) : ''}</div>` : '');

  return `<div class="card">
    <div class="l1"><span class="ref">${esc(loc['Référence'] || '')}</span>
      <span class="dates">${fmtD(loc['Date début'])} → ${fmtD(loc['Date fin prévue'])}</span></div>
    <div class="cli">${esc(client ? client['Nom'] : '')}</div>
    <div class="strip">${chips}</div>
    ${parcours}
    ${chrono}
  </div>`;
}

/* Les 10 etapes V11 (feuille « Pipeline Global », ligne 3) et leurs taches (ligne 4). */
const V11 = [
  ['1. Commande', 'Création commande (CRM) · Confirmation client (CRM)'],
  ['2. Contrat', 'Signature contrat (CRM) · Relance signature mail J+1 / J+3 (CRM)'],
  ['3. Préparation', 'Étiquette (Jay) · Préparation du carton (Lumecav)'],
  ['4. Expédition', 'Confirmation expédition (Lumecav)'],
  ['5. Réception', 'Relance signature SMS à réception (CRM) · Confirmation réception (CRM)'],
  ['6. Pendant la location', 'Rappel J-24h (CRM) · Contact client (Jay) · Prolongation (Jay ?)'],
  ['7. Retour', 'Confirmation dépôt (CRM) · Escalade retard (CRM)'],
  ['8. Contrôle retour', 'Contrôle & Entretien (Lumecav)'],
  ['9. Clôture', 'Clôture bon état (CRM) · Calcul retenue proposé (CRM)'],
  ['10. Facturation finale (si retenue)', 'Validation retenue caution (Lukasz) · Envoi facture et clôture litige (CRM)'],
  ['Annulée', 'État de sortie (hors spec V11, écrit par la synchro Shopify)'],
];
/* Passage des anciennes etapes (encore dans Airtable) vers les colonnes V11. */
const VERS_V11 = {
  '1. Commande': '1. Commande', '2. Contrat': '2. Contrat', '3. Préparation': '3. Préparation',
  '4. Expédié': '4. Expédition',
  '5. En location': '6. Pendant la location', '6. Rappel J-24h envoyé': '6. Pendant la location',
  'Anomalie réception (5.1)': '6. Pendant la location',
  '7. Retour déposé': '7. Retour', 'Retard retour (7.1)': '7. Retour',
  '8. Retour reçu / contrôle': '8. Contrôle retour',
  '9. Clôturée': '9. Clôture', 'Litige état (9.1)': '10. Facturation finale (si retenue)',
  'Annulée': 'Annulée',
};

const colonnes = V11
  .map(([s, taches]) => ({ s, taches, locs: LOCS.filter(l => VERS_V11[l['Étape'] || ''] === s) }))
  .filter(c => c.s !== 'Annulée' || c.locs.length)
  .map(c => `<div class="col"><div class="col-h"><span>${esc(c.s)}</span><span class="n">${c.locs.length}</span></div>
    <div class="col-t">${esc(c.taches)}</div>
    <div class="cards">${c.locs.map(carte).join('') || '<div class="vide">—</div>'}</div></div>`).join('');

const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Pipeline V11 — proposition de restructuration</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
<style>
:root{--blue:#307CF9;--blue-dark:#1a5fd4;--blue-light:#e8f0fe;--ok:#1F9D55;--warn9:#9a5b00;--warnbg:#fff4e0;
--danger:#EA0606;--dangerbg:#FDE2E2;--violet:#7A3FF2;--violetbg:#efe8fd;--g100:#f4f5f7;--g200:#ebebeb;--g400:#8d8d8d;--g600:#555;--text:#1a1a1a;
--mono:'Space Mono',monospace}
*{box-sizing:border-box;margin:0}
body{font-family:'Instrument Sans',sans-serif;color:var(--text);background:#fff;padding:22px}
.note{background:var(--warnbg);color:var(--warn9);padding:10px 16px;border-radius:8px;font-size:13px;font-weight:600;margin-bottom:16px}
h1{font-size:24px;margin-bottom:4px}
.sub{color:var(--g600);font-size:13px;margin-bottom:14px}
.toggle{display:flex;gap:10px;align-items:center;margin-bottom:16px;font-size:14px}
.toggle label{display:flex;gap:6px;align-items:center;cursor:pointer}
.board{display:flex;gap:12px;overflow-x:auto;padding-bottom:14px}
.col{background:var(--g100);border:1px solid var(--g200);border-radius:10px;min-width:330px;width:330px;flex-shrink:0}
.col-h{padding:10px 14px;font-weight:700;font-size:12px;text-transform:uppercase;letter-spacing:.05em;display:flex;justify-content:space-between;border-bottom:2px solid var(--blue)}
.col-h.alert{color:var(--danger);border-bottom-color:var(--danger)}
.col-h .n{font-family:var(--mono);font-weight:400;color:var(--g400)}
.col-t{padding:6px 14px;font-size:11px;color:var(--g400);border-bottom:1px solid var(--g200);line-height:1.5}
.cards{padding:10px;display:flex;flex-direction:column;gap:8px}
.vide{color:var(--g400);text-align:center;font-size:13px;padding:8px}
.card{background:#fff;border:1px solid var(--g200);border-radius:8px;padding:11px 13px}
.l1{display:flex;justify-content:space-between;align-items:baseline}
.ref{font-weight:700;font-size:14px}
.dates{font-family:var(--mono);font-size:11px;color:var(--g400)}
.cli{font-size:13px;color:var(--g600);margin-top:2px}
.strip{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}
.chip{font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--g100);color:var(--g600)}
.chip.ok{background:var(--blue-light);color:var(--blue-dark);font-family:var(--mono);font-weight:400}
.chip.quiet{background:var(--g100);color:var(--g400)}
.chip.warn{background:var(--warnbg);color:var(--warn9)}
.chip.bad{background:var(--dangerbg);color:var(--danger)}
.chip.violet{background:var(--violetbg);color:var(--violet)}
.parcours{margin-top:8px;border-top:1px solid var(--g100);padding-top:6px}
.jl{display:flex;gap:6px;align-items:baseline;font-size:11.5px;padding:1px 0;color:var(--g600);white-space:nowrap;overflow:hidden}
.jl-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--g200);align-self:center}
.jl.ok .jl-dot{background:var(--ok)}
.jl.file .jl-dot{background:#e08c00}
.jl.absent .jl-dot{background:#fff;border:2px solid var(--danger)}
.jl.ok .jl-t{color:var(--text)}
.jl.file .jl-t{color:var(--warn9);font-weight:700}
.jl.absent .jl-t{color:var(--danger)}
.jl.futur{opacity:.55}
.jl-d{font-size:10.5px;color:var(--g400);overflow:hidden;text-overflow:ellipsis}
.jl.absent .jl-d{color:var(--danger);opacity:.75}
.next{margin-top:6px;font-size:11.5px;font-weight:700;color:var(--warn9);background:var(--warnbg);border-radius:6px;padding:4px 8px}
.chrono{margin-top:8px;border-top:1px solid var(--g100);padding-top:6px}
.chrono-vide{color:var(--g400);font-size:11.5px;font-style:italic}
.ev{display:flex;gap:6px;align-items:baseline;font-size:12px;padding:2px 0;white-space:nowrap;overflow:hidden;color:var(--g600)}
.ev-d{font-family:var(--mono);font-size:10px;color:var(--g400);flex:none;min-width:72px}
.ev-c{flex:none;font-size:9px;font-weight:700;text-transform:uppercase;padding:1px 6px;border-radius:999px;background:var(--g100);color:var(--g600)}
.ev-l{flex:1;overflow:hidden;text-overflow:ellipsis}
.ev.attente .ev-l{font-weight:700;color:var(--warn9)}
.ev.attente .ev-c{background:var(--warnbg);color:var(--warn9)}
.ev.envoye .ev-c{background:#DDF3E6;color:var(--ok)}
.ev.fait .ev-c{background:var(--blue-light);color:var(--blue-dark)}
.ev-s{flex:none;font-size:10.5px;color:var(--g400)}
.plus summary{font-size:11px;color:var(--g400);cursor:pointer;padding:2px 0;list-style:none}
.plus summary::before{content:'▸ '}
.plus[open] summary::before{content:'▾ '}
body.compact .chrono,body.compact .cli,body.compact .dates{display:none}
body.compact .card{padding:8px 12px}
body.compact .strip{margin-top:5px}
.legende{margin-top:14px;font-size:12px;color:var(--g600);display:flex;gap:16px;flex-wrap:wrap}
.legende .chip{font-size:10px}
</style></head><body>
<div class="note">Proposition — pipeline restructuré selon le Pipeline Global V11. Maquette figée sur les données réelles du ${file.replace('airtable-full-', '').replace('.json', '')}. Rien n'est cliquable, rien n'est écrit nulle part.</div>
<h1>Pipeline des locations — étapes V11</h1>
<div class="sub">Les colonnes sont les 10 étapes du Pipeline Global V11, leurs tâches sous chaque en-tête. Nouveau, la réponse à « I want it visible for all actions » : chaque carte porte le <strong>parcours complet</strong> de la location, un jalon par ligne — vert fait, orange attend quelqu'un ou un envoi, <span style="color:var(--danger)">rouge : le système qui produirait cet événement n'existe pas encore</span> (signature, Chronopost, facture), gris à venir. Puis la prochaine action attendue, puis l'historique des messages. Tout est calculé depuis les données réelles, rien n'est inventé.</div>
<div class="toggle"><strong>Densité :</strong>
  <label><input type="radio" name="d" checked onchange="document.body.classList.remove('compact')"> Normale</label>
  <label><input type="radio" name="d" onchange="document.body.classList.add('compact')"> Compacte (une bande par carte)</label>
</div>
<div class="board">${colonnes}</div>
<div class="legende">
  <span><span class="jl ok" style="display:inline-flex"><span class="jl-dot"></span></span> jalon fait</span>
  <span><span class="jl file" style="display:inline-flex"><span class="jl-dot"></span></span> attend quelqu'un / un envoi</span>
  <span><span class="jl absent" style="display:inline-flex"><span class="jl-dot"></span></span> système à construire</span>
  <span><span class="chip ok">Pro 1</span> machine attribuée</span>
  <span><span class="chip warn">machine ? / n à envoyer</span> demande une action</span>
  <span><span class="chip bad">Contrat non signé / Retard</span> alerte (contrat : seulement à partir de la préparation)</span>
  <span><span class="chip violet">Caution à rembourser</span> rendu, caution en attente</span>
  <span><span class="chip quiet">gris</span> état normal, rien à faire</span>
</div>
</body></html>`;

const out = path.join(__dirname, 'review-pipeline-v11-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '.html');
fs.writeFileSync(out, html);
console.log('OK ' + out + ' (' + LOCS.length + ' locations, ' + COMMS.length + ' communications)');
