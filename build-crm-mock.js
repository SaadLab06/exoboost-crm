/* Maquette statique du CRM COMPLET restructure selon les fiches process du 26/08/2026
 * (lukas-process, une fiche par phase). Les 6 onglets du vrai CRM : Planning, Pipeline,
 * Clients, Parc, Entretien, Incidents. Le Pipeline reprend la maquette validee
 * (build-pipeline-mock.js) ; les autres onglets montrent ou le nouveau process se lit
 * dans chaque vue, et les ecrans encore a construire sont encadres en pointille rouge.
 *
 * Donnees REELLES de la derniere sauvegarde. Sortie : review-crm-v11-<date>.html
 * (gitignore review-*.html : donnees clients, ne jamais committer).
 * Usage : node build-crm-mock.js */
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
const dash = v => v == null || v === '' ? '<span class="mut">—</span>' : esc(v);
const AUJ = new Date().toISOString().slice(0, 10);
const CANAL_COURT = { SMS: 'SMS', Email: 'Mail', WhatsApp: 'WA', Appel: 'Tél', Action: 'Act' };

function labelCourt(titre, ref) {
  const code = (titre.match(/^\[auto ([^\]]+)\]/) || [])[1];
  let l = titre.replace(/^\[auto [^\]]+\]\s*/, '');
  if (ref) l = l.split(' - ' + ref).join('');
  l = l.replace(/^(Email|SMS|WhatsApp|Appel)\s+\S+\s+-\s+/, '');
  return code ? `${l} (${code})` : l;
}

/* ───────── Pipeline (repris de build-pipeline-mock.js, maquette validee) ───────── */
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

  const jl = R.jalons(loc, { locs: LOCS, comms, controles: CTRLS, aujourdHui: AUJ });
  const prochaine = jl.find(x => x.s === 'file') || jl.find(x => x.s === 'absent');
  const parcours = `<div class="parcours">` + jl.map(x =>
    `<div class="jl ${x.s}"><span class="jl-dot"></span><span class="jl-t">${esc(x.t)}</span>` +
    (x.d ? `<span class="jl-d">${esc(x.d)}</span>` : '') + `</div>`).join('') + `</div>` +
    (prochaine ? `<div class="next">→ Prochaine action : ${esc(prochaine.t)}${prochaine.d ? ', ' + esc(prochaine.d) : ''}</div>` : '');

  return `<div class="card">
    <div class="l1"><span class="ref">${esc(loc['Référence'] || '')}</span>
      <span class="dates">${fmtD(loc['Date début'])} → ${fmtD(loc['Date fin prévue'])}</span></div>
    <div class="cli">${esc(client ? client['Nom'] : '')}</div>
    <div class="strip">${chips}</div>
    ${parcours}
    ${chrono}
  </div>`;
}

const colonnes = R.ETAPES_V11
  .map(([s, taches]) => ({ s, taches, locs: LOCS.filter(l => R.VERS_V11[l['Étape'] || ''] === s) }))
  .filter(c => c.s !== 'Annulée' || c.locs.length)
  .map(c => `<div class="col"><div class="col-h"><span>${esc(c.s)}</span><span class="n">${c.locs.length}</span></div>
    <div class="col-t">${esc(c.taches)}</div>
    <div class="cards">${c.locs.map(carte).join('') || '<div class="vide">—</div>'}</div></div>`).join('');

/* ───────── Planning : une ligne par location, barre sur echelle de dates ───────── */
const auMidi = iso => new Date(iso + 'T12:00:00').getTime();
const plLocs = LOCS.filter(l => l['Date début'] && l['Date fin prévue'] && l['Étape'] !== 'Annulée')
  .sort((a, c) => String(a['Date début']).localeCompare(String(c['Date début'])));
const finDe = l => R.finEffective(l, LOCS) || l['Date fin prévue'];
const minD = plLocs.reduce((m, l) => l['Date début'] < m ? l['Date début'] : m, AUJ);
const maxD = plLocs.reduce((m, l) => finDe(l) > m ? finDe(l) : m, AUJ);
const T0 = auMidi(minD) - 2 * 86400000, T1 = auMidi(maxD) + 3 * 86400000;
const pct = t => ((t - T0) / (T1 - T0) * 100).toFixed(2);

const ticks = [];
for (let t = T0; t <= T1; t += 7 * 86400000) {
  const d = new Date(t);
  ticks.push(`<div class="tick" style="left:${pct(t)}%"><span>${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}</span></div>`);
}

const plRows = plLocs.map(l => {
  const client = byId(CLIENTS, (l['Client'] || [])[0]);
  const machine = byId(FLOTTE, (l['Machine envoyée'] || [])[0]);
  const etape = l['Étape'] || '';
  const rallonge = (l['Prolongation de'] || []).length > 0;
  const rendu = !!l['Date retour effective'] || etape.startsWith('8') || etape === '9. Clôturée';
  const num = parseInt(R.VERS_V11[etape] || '', 10) || 0;
  const retard = R.joursRetard(l, LOCS);
  const enRetard = !rendu && retard !== null && retard > 0
    || (!rendu && R.encoreDehors(l) && finDe(l) < AUJ);
  const signee = !!l['Signature signée le'] || l['Contrat signé'];
  const nosign = !signee && /^[3-8]/.test(etape);
  const cls = rendu ? 'rendu' : enRetard ? 'retard' : num >= 4 ? 'encours' : 'avenir';
  const d0 = auMidi(l['Date début']), d1 = auMidi(finDe(l)) + 86400000;
  const jr = enRetard ? Math.round((auMidi(AUJ) - auMidi(finDe(l))) / 86400000) : 0;
  const label = rendu ? 'rendu' : enRetard ? 'retard J+' + jr : num >= 4 ? 'en cours' : 'à venir / préparation';
  return `<div class="pl-row${nosign ? ' nosign' : ''}">
    <div class="pl-l">${rallonge ? '↳ ' : ''}<b>${esc(l['Référence'] || '')}</b> ${esc(client ? client['Nom'] : '')}
      <span class="mut">${machine ? esc(machine['Nom']) : 'machine ?'}</span></div>
    <div class="pl-t">${ticks.join('')}<div class="today" style="left:${pct(auMidi(AUJ))}%"></div>
      <div class="pl-bar ${cls}${nosign ? ' liseré' : ''}" style="left:${pct(d0)}%;width:${Math.max(1.2, pct(d1) - pct(d0))}%"
        title="${esc(l['Référence'])} ${fmtD(l['Date début'])} → ${fmtD(finDe(l))}">${label}</div>
    </div></div>`;
}).join('');

/* ───────── Clients : fiche du process phase 1 (Shopify + formulaire d'éligibilité) ─ */
const cliRows = CLIENTS.map(c => {
  const n = (c['LOCATIONS'] || []).length;
  return `<tr><td><b>${esc([c['Prénom'], c['Nom']].filter(Boolean).join(' ') || '')}</b></td>
    <td>${dash(c['Téléphone'])}</td><td>${dash(c['Email'])}</td><td class="wrap">${dash(c['Adresse'])}</td>
    <td class="num">${n}</td>
    <td>${dash(c['Âge'])}</td><td>${dash(c['Mensurations'])}</td><td>${dash(c['Contre-indications'])}</td><td>${dash(c["Conditions d'usage"])}</td></tr>`;
}).join('');

/* ───────── Parc ───────── */
const parcRows = FLOTTE.filter(m => m['Type'] === 'Exosquelette').map(m => {
  const nLoc = (m['LOCATIONS'] || []).length;
  const ctrl = CTRLS.filter(c => (c['Machine'] || []).includes(m.id))
    .sort((a, c2) => String(c2['Date'] || '').localeCompare(String(a['Date'] || '')))[0];
  return `<tr><td><b>${esc(m['Nom'])}</b></td><td>${esc(m['Modèle'] || '')}</td>
    <td class="mono">${dash(m['N° série'])}</td><td>${dash(m['Statut'])}</td>
    <td class="num">${m['Valeur remplacement'] ? esc(m['Valeur remplacement']) + ' €' : '<span class="mut">—</span>'}</td>
    <td class="num">${nLoc}</td>
    <td>${ctrl ? fmtD(String(ctrl['Date'] || '').slice(0, 10)) + ' · ' + esc(ctrl['Type'] || '') : '<span class="mut">jamais</span>'}</td></tr>`;
}).join('');

/* ───────── Entretien : historique reel + les 2 ecrans Lumecav a construire ───────── */
const entRows = CTRLS.map(c => {
  const m = byId(FLOTTE, (c['Machine'] || [])[0]);
  const loc = byId(LOCS, (c['Location'] || [])[0]);
  return `<tr><td>${fmtD(String(c['Date'] || '').slice(0, 10))}</td><td>${esc(c['Type'] || '')}</td>
    <td>${m ? esc(m['Nom']) : ''}</td><td>${loc ? esc(loc['Référence'] || '') : ''}</td>
    <td>${dash(c['Réalisé par'])}</td><td>${dash(c['Statut global'])}</td><td class="wrap">${dash(c['Description'])}</td></tr>`;
}).join('') || '<tr><td colspan="7" class="mut">aucune ligne</td></tr>';

const Q13 = [
  ['0', 'Vidéo d\'ouverture (étiquette + carton, AVANT de sortir l\'appareil)', 'vidéo'],
  ['1', 'Appareil pré-rempli automatiquement (QR code du colis)', 'auto'],
  ['2', 'Photo structure / châssis → trace visible ?', 'photo'],
  ['3', 'Photo sangles / tissu → trace visible ?', 'photo'],
  ['4', 'Photo électronique → trace ou dysfonctionnement ?', 'photo'],
  ['5', 'Photo batterie (intérieur + extérieur) → trace ou anomalie ?', 'photo'],
  ['6', 'Connectivité Bluetooth fonctionne ?', ''],
  ['7', 'Photo emballage → complet et bon état ?', 'photo'],
  ['8', 'Nettoyage effectué ?', ''],
  ['9', 'Batterie mise à charger ? (obligatoire pour clôturer)', ''],
  ['10', 'Type d\'intervention : Nettoyage / Réparation', ''],
  ['11', 'Description (facultatif)', ''],
  ['12', 'Réalisé par : Lucho / Benoit / Clémente', ''],
  ['13', 'Photos des étapes précédentes, jointes automatiquement', 'auto'],
].map(([n, t, k]) => `<li><span class="qn">${n}</span> ${esc(t)}${k ? ` <span class="tag">${k}</span>` : ''}</li>`).join('');

const PREP9 = [
  'La batterie est-elle chargée à 100 % ?', 'L\'appareil fonctionne-t-il correctement ?',
  'Mettre l\'exosquelette dans le carton', 'Mettre le chargeur et le câble',
  'Ajouter l\'état des lieux papier', 'Fermer le carton',
  'Coller l\'étiquette de retour prépayée', 'Coller l\'étiquette d\'envoi',
  'Photo du carton fermé, étiquette bien visible (obligatoire pour valider)',
].map((t, i) => `<li><span class="qn">${i + 1}</span> ${esc(t)}</li>`).join('');

/* ───────── Incidents : registre reel + ecran retenue a construire ───────── */
const incs = CTRLS.filter(c => c['Type'] === 'Incident');
const incRows = incs.map(c => {
  const loc = byId(LOCS, (c['Location'] || [])[0]);
  return `<tr><td>${fmtD(String(c['Date'] || '').slice(0, 10))}</td><td>${loc ? esc(loc['Référence'] || '') : ''}</td>
    <td class="wrap">${dash(c['Description'])}</td><td>${dash(c['Statut global'])}</td></tr>`;
}).join('') || '<tr><td colspan="4" class="mut">aucun incident ouvert. Les fiches dommage seront créées automatiquement par le questionnaire de contrôle (phase 8)</td></tr>';

/* ───────── Page ───────── */
const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>CRM Exoboost : maquette complète, process du 26/08</title>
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
h2{font-size:16px;margin:18px 0 8px}
.sub{color:var(--g600);font-size:13px;margin-bottom:14px;max-width:1000px}
.mut{color:var(--g400)}
.mono{font-family:var(--mono);font-size:11px}
/* onglets */
.tabs{display:flex;gap:4px;border-bottom:2px solid var(--g200);margin-bottom:16px;flex-wrap:wrap}
.tab{border:none;background:none;font:inherit;font-weight:600;font-size:14px;padding:9px 16px;cursor:pointer;color:var(--g600);border-bottom:3px solid transparent;margin-bottom:-2px}
.tab.active{color:var(--blue-dark);border-bottom-color:var(--blue)}
.view[hidden]{display:none}
/* tableaux */
table{border-collapse:collapse;width:100%;font-size:13px}
th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--g400);padding:7px 10px;border-bottom:2px solid var(--g200);white-space:nowrap}
td{padding:7px 10px;border-bottom:1px solid var(--g100);vertical-align:top}
td.num{font-family:var(--mono);font-size:12px;text-align:right}
td.wrap{max-width:340px}
.tbl{overflow-x:auto;border:1px solid var(--g200);border-radius:10px}
/* planning */
.pl-row{display:flex;align-items:center;gap:10px;padding:3px 0}
.pl-l{flex:0 0 300px;font-size:12.5px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.pl-t{flex:1;position:relative;height:26px;background:var(--g100);border-radius:6px;overflow:hidden}
.tick{position:absolute;top:0;bottom:0;border-left:1px solid var(--g200)}
.tick span{position:absolute;top:1px;left:3px;font-family:var(--mono);font-size:9px;color:var(--g400)}
.today{position:absolute;top:0;bottom:0;border-left:2px solid var(--danger);z-index:2}
.pl-bar{position:absolute;top:4px;bottom:4px;border-radius:5px;font-size:10.5px;font-weight:700;padding:1px 8px;white-space:nowrap;overflow:hidden;color:#fff;display:flex;align-items:center}
.pl-bar.avenir{background:var(--blue-light);color:var(--blue-dark);border:1px dashed var(--blue)}
.pl-bar.encours{background:var(--blue)}
.pl-bar.retard{background:var(--danger)}
.pl-bar.rendu{background:var(--g400)}
.pl-bar.liseré{box-shadow:inset 3px 0 0 var(--danger)}
body.filtre-nosign .pl-row:not(.nosign){display:none}
.pl-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:13px}
.pl-head label{display:flex;gap:6px;align-items:center;cursor:pointer;font-weight:600;color:var(--danger)}
/* panneaux a construire */
.build{border:2px dashed var(--danger);border-radius:10px;padding:14px 16px;margin:10px 0}
.build h3{font-size:14px;margin-bottom:2px}
.build .b-tag{display:inline-block;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;background:var(--dangerbg);color:var(--danger);border-radius:999px;padding:2px 9px;margin-bottom:8px}
.build ol{list-style:none;padding:0;font-size:13px}
.build li{padding:3px 0;display:flex;gap:8px;align-items:baseline}
.qn{font-family:var(--mono);font-size:10px;color:var(--g400);flex:0 0 18px;text-align:right}
.tag{font-size:9px;font-weight:700;text-transform:uppercase;background:var(--blue-light);color:var(--blue-dark);border-radius:999px;padding:1px 7px}
.duo{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media(max-width:900px){.duo{grid-template-columns:1fr}.pl-l{flex-basis:170px}}
.faux{display:inline-block;background:var(--g100);color:var(--g400);border:1px solid var(--g200);border-radius:7px;padding:5px 14px;font-size:12.5px;font-weight:700;margin:6px 8px 0 0}
/* pipeline (repris de la maquette validee) */
.toggle{display:flex;gap:10px;align-items:center;margin-bottom:12px;font-size:14px}
.toggle label{display:flex;gap:6px;align-items:center;cursor:pointer}
.board{display:flex;gap:12px;overflow-x:auto;padding-bottom:14px}
.col{background:var(--g100);border:1px solid var(--g200);border-radius:10px;min-width:330px;width:330px;flex-shrink:0}
.col-h{padding:10px 14px;font-weight:700;font-size:12px;text-transform:uppercase;letter-spacing:.05em;display:flex;justify-content:space-between;border-bottom:2px solid var(--blue)}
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
<div class="note">Maquette du CRM complet restructuré selon les fiches process du 26/08/2026 (une fiche par phase). Données réelles du ${file.replace('airtable-full-', '').replace('.json', '')}. Rien n'est cliquable à part les onglets et les filtres, rien n'est écrit nulle part. Les encadrés en pointillé rouge sont les écrans que le process demande et qui n'existent pas encore.</div>
<h1>CRM Exoboost : les 6 onglets, process du 26/08</h1>
<div class="tabs">
  <button class="tab active" data-view="planning">Planning</button>
  <button class="tab" data-view="pipeline">Pipeline</button>
  <button class="tab" data-view="clients">Clients</button>
  <button class="tab" data-view="parc">Parc</button>
  <button class="tab" data-view="entretien">Entretien</button>
  <button class="tab" data-view="incidents">Incidents</button>
</div>

<section class="view" id="view-planning">
  <div class="sub">Le Planning tel que le process le décrit : la barre naît « à venir / préparation » à la commande (phase 1),
  passe « en cours » au scan de prise en charge Chronopost (phase 4, aujourd'hui c'est le bouton manuel), rouge en retard,
  grise une fois rendue. Le liseré rouge à gauche d'une barre = contrat non signé (phase 2), avec le filtre en un clic que demandent les fiches.</div>
  <div class="pl-head"><span class="mut">${plLocs.length} locations · trait rouge vertical = aujourd'hui</span>
    <label><input type="checkbox" id="f-nosign"> Contrats non signés uniquement</label></div>
  <div>${plRows}</div>
</section>

<section class="view" id="view-pipeline" hidden>
  <div class="sub">Colonnes = les 10 étapes des fiches du 26/08, leurs tâches et acteurs sous chaque en-tête. Chaque carte porte le
  parcours complet : vert fait, orange attend quelqu'un ou un envoi, <span style="color:var(--danger)">rouge : le système à construire</span>
  (signature, Chronopost, mise en demeure J+5, retenue, facture), gris à venir. Puis la prochaine action et l'historique des messages.</div>
  <div class="toggle"><strong>Densité :</strong>
    <label><input type="radio" name="d" checked data-density=""> Normale</label>
    <label><input type="radio" name="d" data-density="compact"> Compacte</label>
  </div>
  <div class="board">${colonnes}</div>
  <div class="legende">
    <span><span class="jl ok" style="display:inline-flex"><span class="jl-dot"></span></span> jalon fait</span>
    <span><span class="jl file" style="display:inline-flex"><span class="jl-dot"></span></span> attend quelqu'un / un envoi</span>
    <span><span class="jl absent" style="display:inline-flex"><span class="jl-dot"></span></span> système à construire</span>
    <span><span class="chip ok">Pro 1</span> machine attribuée</span>
    <span><span class="chip warn">machine ? / n à envoyer</span> demande une action</span>
    <span><span class="chip bad">Contrat non signé / Retard</span> alerte (contrat : à partir de la préparation)</span>
    <span><span class="chip violet">Caution à rembourser</span> rendu, caution en attente</span>
  </div>
</section>

<section class="view" id="view-clients" hidden>
  <div class="sub">La fiche client de la phase 1 : identité et adresse remplies par Shopify (déjà en place), les 4 colonnes
  d'éligibilité remplies par le formulaire du checkout. Elles sont vides aujourd'hui : le webhook n8n écrit dans Google Sheets,
  le câblage vers Airtable reste à faire (et « Contre-indications » n'est pas dans le payload du thème, seulement la case cochée).</div>
  <div class="tbl"><table>
    <tr><th>Client</th><th>Téléphone</th><th>Email</th><th>Adresse (Shopify)</th><th>Loc.</th>
    <th>Âge</th><th>Mensurations</th><th>Contre-indications</th><th>Conditions d'usage</th></tr>
    ${cliRows}
  </table></div>
</section>

<section class="view" id="view-parc" hidden>
  <div class="sub">Le process pilote le statut Parc : « En location » au scan aller Chronopost (phase 4),
  « En reconditionnement » à la clôture du contrôle retour (phase 8), disponible ensuite. La valeur de remplacement
  sert à la mise en demeure J+5 (art. 14bis) et le contrôle du dernier retour sert de base au prochain départ (phase 3).</div>
  <div class="tbl"><table>
    <tr><th>Unité</th><th>Modèle</th><th>N° série</th><th>Statut</th><th>Valeur rempl.</th><th>Loc.</th><th>Dernier contrôle</th></tr>
    ${parcRows}
  </table></div>
</section>

<section class="view" id="view-entretien" hidden>
  <div class="sub">Phase 8 : aucun message au client, tout se joue entre Chronopost, Lumecav et le CRM.
  Les deux écrans Lumecav des fiches du 26/08 sont à construire ; le questionnaire actuel en base a 7 points.</div>
  <div class="duo">
    <div class="build"><span class="b-tag">à construire · phase 3</span>
      <h3>Checklist préparation (Lumecav), une étape à la fois</h3>
      <ol>${PREP9}</ol>
      <div class="mut" style="font-size:12px">Impossible de valider sans la photo finale. Pas d'inspection complète ici :
      l'appareil a été contrôlé à son dernier retour (phase 8) ou à son entrée au parc (phase 0).</div>
    </div>
    <div class="build"><span class="b-tag">à construire · phase 8</span>
      <h3>Contrôle retour : QR code → formulaire pré-rempli, ordre photo puis question</h3>
      <ol>${Q13}</ol>
      <div class="mut" style="font-size:12px">Toute réponse positive crée une fiche dommage automatique (onglet Incidents),
      base du calcul de retenue phase 10. Panneau « colis attendus aujourd'hui » : partie à valider par Gauthier.</div>
    </div>
  </div>
  <h2>Historique contrôles &amp; entretiens (réel, questionnaire actuel 7 points)</h2>
  <div class="tbl"><table>
    <tr><th>Date</th><th>Type</th><th>Machine</th><th>Location</th><th>Réalisé par</th><th>Statut</th><th>Description</th></tr>
    ${entRows}
  </table></div>
</section>

<section class="view" id="view-incidents" hidden>
  <div class="sub">Registre incidents (phases 6 et 8) : rattaché à la location et à l'unité. Résolution et Montant
  arrivent en seconde phase (décision Lukas). En dessous, l'écran de validation de retenue de la phase 10 :
  rien ne part au client sans le clic de Lukasz.</div>
  <div class="tbl"><table>
    <tr><th>Date</th><th>Location</th><th>Description</th><th>Statut</th></tr>
    ${incRows}
  </table></div>
  <div class="build" style="max-width:640px"><span class="b-tag">à construire · phase 10</span>
    <h3>Validation retenue caution (Lukasz, seul)</h3>
    <ol>
      <li><span class="qn">1</span> Notification « validation à faire » dès qu'un dommage est constaté en phase 8</li>
      <li><span class="qn">2</span> Fiche : photos des dommages + montant proposé depuis le barème art. 12 <span class="tag">barème à revoir avec Gauthier</span></li>
      <li><span class="qn">3</span> Approuver tel quel, ou ajuster le montant manuellement</li>
      <li><span class="qn">4</span> La validation débloque la facture nette + MAIL 5bis (récap, retenue, 72h de contestation)</li>
    </ol>
    <span class="faux">Approuver</span><span class="faux">Ajuster le montant</span>
    <div class="mut" style="font-size:12px;margin-top:6px">Enregistré : montant validé + date. Caution = Partielle, montant retenu + montant remboursé.</div>
  </div>
</section>

<script>
(function () {
  var tabs = document.querySelectorAll('.tab');
  tabs.forEach(function (t) {
    t.addEventListener('click', function () {
      tabs.forEach(function (x) { x.classList.toggle('active', x === t); });
      document.querySelectorAll('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + t.dataset.view; });
    });
  });
  document.getElementById('f-nosign').addEventListener('change', function () {
    document.body.classList.toggle('filtre-nosign', this.checked);
  });
  document.querySelectorAll('[data-density]').forEach(function (r) {
    r.addEventListener('change', function () { document.body.classList.toggle('compact', this.dataset.density === 'compact'); });
  });
})();
</script>
</body></html>`;

const out = path.join(__dirname, 'review-crm-v11-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '.html');
fs.writeFileSync(out, html);
console.log('OK ' + out + ' (' + LOCS.length + ' locations, ' + CLIENTS.length + ' clients, '
  + FLOTTE.length + ' machines, ' + COMMS.length + ' communications, ' + CTRLS.length + ' contrôles)');
