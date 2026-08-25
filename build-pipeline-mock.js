/* Maquette statique du redesign de l'onglet Pipeline, en fichier autonome.
 * But : que l'oeil balaye une colonne et attrape l'important sans lire.
 * Quatre partis pris, a valider par Lukas avant de toucher au vrai CRM :
 *   1. bande de statut fixe en tete de carte (machine, contrat, caution, retard, en attente),
 *      couleur uniquement quand ca reclame une action
 *   2. la chronologie de carte ne montre QUE messages, gestes et incidents — les jalons
 *      (debut, fin prevue) doublonnaient la ligne de dates
 *   3. plus recent en premier, 4 visibles, le reste sous un pli natif
 *   4. seul l'actionnable est gras et colore, le traite reste gris calme
 * Plus un interrupteur Normale / Compacte (compacte = ref + bande, une ligne par carte).
 *
 * Donnees REELLES de la derniere sauvegarde. Sortie : review-pipeline-<date>.html
 * (gitignore : donnees clients, ne jamais committer). Usage : node build-pipeline-mock.js */
'use strict';
const fs = require('fs');
const path = require('path');
const R = require('./public/rental');

const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const b = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const flat = t => (b.data[t] || []).map(r => ({ id: r.id, ...r.fields }));
const LOCS = flat('LOCATIONS'), FLOTTE = flat('FLOTTE'), CLIENTS = flat('CLIENTS'), COMMS = flat('COMMUNICATIONS');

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

  return `<div class="card">
    <div class="l1"><span class="ref">${esc(loc['Référence'] || '')}</span>
      <span class="dates">${fmtD(loc['Date début'])} → ${fmtD(loc['Date fin prévue'])}</span></div>
    <div class="cli">${esc(client ? client['Nom'] : '')}</div>
    <div class="strip">${chips}</div>
    ${chrono}
  </div>`;
}

const colonnes = R.STEPS
  .filter(s => !R.CLOSED.includes(s))
  .map(s => ({ s, locs: LOCS.filter(l => (l['Étape'] || '') === s) }))
  .filter(c => c.locs.length || !R.ALERT_STEPS.includes(c.s))
  .map(c => `<div class="col"><div class="col-h${R.ALERT_STEPS.includes(c.s) ? ' alert' : ''}"><span>${esc(c.s)}</span><span class="n">${c.locs.length}</span></div>
    <div class="cards">${c.locs.map(carte).join('') || '<div class="vide">—</div>'}</div></div>`).join('');

const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Pipeline — proposition de redesign</title>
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
<div class="note">Proposition de redesign — maquette figée sur les données réelles du ${file.replace('airtable-full-', '').replace('.json', '')}. Rien n'est cliquable, rien n'est écrit nulle part.</div>
<h1>Pipeline des locations</h1>
<div class="sub">Ce qui change : bande de statut fixe (couleur = action requise), chronologie limitée aux messages et gestes (les dates de la location sont déjà sur la carte), plus récent en premier avec pli au-delà de 4, gras réservé à l'actionnable.</div>
<div class="toggle"><strong>Densité :</strong>
  <label><input type="radio" name="d" checked onchange="document.body.classList.remove('compact')"> Normale</label>
  <label><input type="radio" name="d" onchange="document.body.classList.add('compact')"> Compacte (une bande par carte)</label>
</div>
<div class="board">${colonnes}</div>
<div class="legende">
  <span><span class="chip ok">Pro 1</span> machine attribuée</span>
  <span><span class="chip warn">machine ? / n à envoyer</span> demande une action</span>
  <span><span class="chip bad">Contrat non signé / Retard</span> alerte (contrat : seulement à partir de la préparation)</span>
  <span><span class="chip violet">Caution à rembourser</span> rendu, caution en attente</span>
  <span><span class="chip quiet">gris</span> état normal, rien à faire</span>
</div>
</body></html>`;

const out = path.join(__dirname, 'review-pipeline-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '.html');
fs.writeFileSync(out, html);
console.log('OK ' + out + ' (' + LOCS.length + ' locations, ' + COMMS.length + ' communications)');
