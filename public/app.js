/* CRM Locations Exoboost - front minimal */
'use strict';

/* Les etapes, la grille tarifaire et les dates viennent de rental.js. Le navigateur le
 * charge par <script> avant celui-ci et pose le global ; node passe par require(). Une
 * seule definition pour les deux, c'est tout l'interet du fichier. */
const Rental = typeof require === 'function' ? require('./rental.js') : self.Rental;
const { STEPS, CLOSED, ALERT_STEPS, TARIFS, shiftYmd } = Rental;
/* Meme montage pour les questionnaires d'etat des lieux : la chronologie les affiche,
 * le serveur les rendra en PDF, et les deux doivent lire la meme liste de points. */
const EDL = typeof require === 'function' ? require('./etat-des-lieux.js') : self.EtatDesLieux;
/* Colonnes que l'outil de test sait atteindre depuis une location. « 0. Relance abandon »
 * en est exclue : elle vit dans la table ABANDONS, aucune location ne s'y range. */
const COLONNES_TEST = Rental.ETAPES_V15.map(([nom]) => nom).filter(n => n !== '0. Relance abandon');

const EXT_JOURS = [1, 2, 3, 7];
const eur = n => Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' €';

const DB = { FLOTTE: [], CLIENTS: [], LOCATIONS: [], COMMUNICATIONS: [], CONTROLES: [], MODELES: [] };
let rangeStart = addDays(startOfDay(new Date()), -7);
const RANGE_DAYS = 28;
let currentClientId = null;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function fmtDay(d) { return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }); }
function fmtDate(iso) { return iso ? new Date(iso + 'T00:00:00').toLocaleDateString('fr-FR') : ''; }
/* Un evenement de chronologie porte soit une date nue, soit un ISO complet. L'heure ne
   s'affiche que quand elle existe vraiment : « 20/08 00:00 » sur un champ date laisserait
   croire a une precision que la donnee n'a pas. */
function dateEv(iso) {
  if (!iso) return '';
  const s = String(iso);
  if (s.length <= 10) return fmtDate(s);
  const d = new Date(s);
  return isNaN(d) ? s : d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 2600);
}

function byId(table, id) { return DB[table].find(r => r.id === id); }
function locClient(loc) { return byId('CLIENTS', (loc['Client'] || [])[0]); }
function locMachine(loc) { return byId('FLOTTE', (loc['Machine envoyée'] || [])[0]); }
function firstName(client) { return client ? (client['Nom'] || '').split(' ')[0] : ''; }

/* La regle d'attribution vit dans rental.js depuis le 25/08 : la synchro serveur
 * attribue avec exactement la meme (fenetre J-3 -> J+2, modele facture, moins utilisee).
 * Ici il ne reste que des passe-plats qui fournissent DB, plus le statut calcule que
 * seul le navigateur connait : machineBusy ne regarde que le calendrier, il ne sait
 * rien d'un incident ouvert, et sans ce filtre on proposait une machine au SAV. */
function machineBusy(mid, loc) { return Rental.machineOccupee(mid, loc, DB.LOCATIONS); }
function suggestMachine(loc) {
  return Rental.machineProposee(loc, DB.FLOTTE, DB.LOCATIONS,
    m => ['Vendu', HORS_SERVICE].includes(statutCalcule(m)));
}

async function api(path, options) {
  const res = await fetch(path, options);
  if (res.status === 401) { window.location.replace('/login.html'); throw new Error('Session expirée'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Erreur ${res.status}`);
  return body;
}

/* fresh=true (bouton Actualiser) force la relecture Airtable cote serveur. L'ouverture
 * de page se sert du cache : le serveur voit passer toutes les ecritures du CRM, donc
 * le cache est exact, sauf saisie faite directement dans Airtable — c'est ce que le
 * bouton rattrape. Quota du plan gratuit : 1 000 appels/mois, chaque lecture compte. */
async function load(fresh) {
  $('#loading').hidden = false; $('#error').hidden = true;
  try {
    // Synchro Shopify -> Airtable avant lecture (ne bloque pas l'affichage si elle échoue).
    try { const s = await api('/api/sync-shopify', { method: 'POST' }); if (s.locCreated || s.locUpdated) toast(`Shopify : ${s.locCreated} nouvelle(s) location(s), ${s.locUpdated} mise(s) à jour.`); }
    catch (e) { toast(`Synchro Shopify impossible : ${e.message}`); }
    const data = await api('/api/bootstrap' + (fresh ? '?fresh=1' : ''));
    Object.assign(DB, data);
    $('#loading').hidden = true;
    renderAll();
  } catch (e) {
    $('#loading').hidden = true;
    const err = $('#error');
    err.hidden = false;
    err.textContent = `Impossible de charger les données : ${e.message}. Vérifie la clé Airtable côté serveur puis clique sur Actualiser.`;
  }
}

async function patchRecord(table, id, fields) {
  const rec = await api(`/api/records/${table}/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  const local = byId(table, id);
  if (local) Object.assign(local, rec);
  return rec;
}

/* ---- Etat des lieux : ouverture de la saisie (public/edl-form.js) ----
 * La fiche la plus recente du bon sens, s'il y en a une. Un « Validé » ne se reprend pas :
 * il fait deja reference pour le prochain controle du meme numero de serie, le rouvrir en
 * brouillon le retirerait de cette reference sans que personne ne le voie. */
function edlDe(loc, sens) {
  return (DB.EDL || [])
    .filter(e => (e['Location'] || []).includes(loc.id) && e['Sens'] === sens)
    .sort((a, b) => new Date(b['Date du contrôle'] || 0) - new Date(a['Date du contrôle'] || 0))[0] || null;
}

function libelleEdl(loc, sens, libelleNeuf) {
  const rec = edlDe(loc, sens);
  if (!rec) return libelleNeuf;
  return rec['Statut'] === 'Validé' ? `${libelleNeuf} (refaire)` : `${libelleNeuf} (reprendre)`;
}

/* Envoi d'une photo vers Drive (Gauthier, 11/09), pas de JSON : le fichier part en corps
 * brut, api() ne convient pas ici (elle serialise toujours en JSON). Le nom passe par un
 * en-tete, encodeURIComponent le rend sans risque meme avec des accents ou espaces. */
async function uploadEdlPhoto(file) {
  const res = await fetch('/api/edl-photo', {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name || 'photo.jpg') },
    body: file,
  });
  if (res.status === 401) { window.location.replace('/login.html'); throw new Error('Session expirée'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Erreur ${res.status}`);
  return body.url;
}

function ouvrirEdl(loc, sens) {
  const machine = byId('FLOTTE', (loc['Machine envoyée'] || [])[0]);
  const existant = edlDe(loc, sens === 'aller' ? 'Aller' : 'Retour');
  EdlForm.ouvrir({
    loc,
    machine,
    sens,
    api,
    upload: uploadEdlPhoto,
    // Un brouillon se reprend la ou il s'est arrete ; un controle deja valide repart a neuf.
    dejaEnCours: existant && existant['Statut'] !== 'Validé' ? existant : null,
    /* load() sans `fresh` : les ecritures du formulaire sont passees par le serveur, qui a
     * mis son cache a jour au passage. Relire Airtable ici couterait des appels de quota
     * pour des donnees qu'on vient nous-memes d'ecrire. */
    onFini: () => load(),
  });
}

async function createRecord(table, fields) {
  const rec = await api(`/api/records/${table}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  DB[table].push(rec);
  return rec;
}

/* ------------------ PLANNING ------------------ */
function stepColor(loc) {
  const step = loc['Étape'] || '';
  const today = startOfDay(new Date());
  if (ALERT_STEPS.includes(step)) return 'var(--bar-late)';
  /* Rendu mais caution pas encore remboursee : violet (demande Lukas 25/08). Gagne sur
   * le gris « retour recu / cloturee », y compris une Cloturee dont la caution traine —
   * c'est exactement l'oubli qu'il veut voir. Partielle = retenue faite, dossier traite. */
  const rendu = loc['Date retour effective'] || step.startsWith('8') || step === '9. Clôturée';
  if (step !== 'Annulée' && rendu && !['Oui', 'Partielle'].includes(loc['Caution remboursée'] || '')) {
    return 'var(--bar-caution)';
  }
  if (CLOSED.includes(step) || step.startsWith('8')) return 'var(--bar-done)';
  const end = loc['Date fin prévue'] ? startOfDay(new Date(loc['Date fin prévue'] + 'T00:00:00')) : null;
  if (step === '5. En location' || step === '6. Rappel J-24h envoyé' || step === '7. Retour déposé') {
    if (end && end < today && step !== '7. Retour déposé') return 'var(--bar-late)';
    return 'var(--bar-live)';
  }
  return 'var(--bar-future)';
}

function renderPlanning() {
  const gantt = $('#gantt');
  const days = [...Array(RANGE_DAYS)].map((_, i) => addDays(rangeStart, i));
  const today = startOfDay(new Date());
  $('#range-label').textContent = `${fmtDay(days[0])} - ${fmtDay(days[days.length - 1])}`;

  /* Les vendues restent au planning, barrees : « il faut pas que ce soit supprimé du
   * planning mais ca peut être barré » (Lukas 26/08). Leur sortie du stock, elle, est
   * deja automatique (statut Vendu : onglet Ventes, selects et dispo les excluent). */
  const machines = DB.FLOTTE.filter(m => m['Type'] === 'Exosquelette');
  const MODEL_RANK = { go: 0, pro: 1, carbon: 2, ultra: 3 };
  const rankOf = m => { const t = ((m['Modèle'] || '') + ' ' + (m['Nom'] || '')).toLowerCase(); for (const k in MODEL_RANK) if (t.includes(k)) return MODEL_RANK[k]; return 9; };
  machines.sort((a, b) => rankOf(a) - rankOf(b) || (a['Nom'] || '').localeCompare(b['Nom'] || '', 'fr', { numeric: true }));
  // Statut calcule, comme partout ailleurs : le champ stocke n'est plus lu (voir statutCalcule).
  const rows = machines.map(m => ({ key: m.id, label: m['Nom'], sub: statutCalcule(m), locs: [] }));
  const unassigned = { key: '_none', label: 'Non attribué', sub: 'machine à identifier', locs: [] };

  // Filtre « contrats non signés » : demande de Lukas. Il masque les locations, pas les
  // machines, pour que les lignes vides restent visibles et qu'on voie tout de suite si
  // le parc entier est concerné.
  const unsignedOnly = $('#plan-unsigned') && $('#plan-unsigned').checked;

  for (const loc of DB.LOCATIONS) {
    if (!loc['Date début'] || !loc['Date fin prévue']) continue;
    if (unsignedOnly && !nonSigne(loc)) continue;
    const mid = (loc['Machine envoyée'] || [])[0];
    const row = rows.find(r => r.key === mid) || unassigned;
    row.locs.push(loc);
  }
  if (unassigned.locs.length) rows.push(unassigned);

  // Sous-lignes : des locations qui se chevauchent dans une même ligne (typiquement "Non attribué") sont empilées.
  const BAR_H = 30, BAR_GAP = 6, PAD = 10;
  for (const row of rows) {
    const laneEnds = [];
    row.locs.sort((a, b) => a['Date début'].localeCompare(b['Date début']));
    for (const loc of row.locs) {
      const s = shiftYmd(loc['Date début'], -3), e = shiftYmd(loc['Date retour effective'] || loc['Date fin prévue'], 2);
      let lane = laneEnds.findIndex(end => end < s);
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(e); } else laneEnds[lane] = e;
      loc._lane = lane;
    }
    row.height = PAD * 2 + Math.max(1, laneEnds.length) * BAR_H + Math.max(0, laneEnds.length - 1) * BAR_GAP;
  }

  const cols = `220px repeat(${RANGE_DAYS}, minmax(34px, 1fr))`;
  let html = `<div class="gantt-grid" style="grid-template-columns:${cols}">`;
  html += `<div class="g-cell g-head"></div>`;
  for (const d of days) {
    const wk = [0, 6].includes(d.getDay()) ? ' weekend' : '';
    const isT = d.getTime() === today.getTime() ? ' is-today' : '';
    html += `<div class="g-cell g-head${wk}${isT}"><span>${d.toLocaleDateString('fr-FR', { weekday: 'short' })}</span><span class="dnum">${d.getDate()}</span></div>`;
  }
  for (const row of rows) {
    const rowStyle = ` style="min-height:${row.height}px"`;
    const vendu = row.sub === 'Vendu' ? ' g-vendu' : '';
    html += `<div class="g-cell g-machine${vendu}"${rowStyle}><span class="m-name">${esc(row.label)}</span><span class="m-status">${esc(row.sub)}</span></div>`;
    for (let i = 0; i < RANGE_DAYS; i++) {
      const d = days[i];
      const wk = [0, 6].includes(d.getDay()) ? ' weekend' : '';
      let inner = d.getTime() === today.getTime() ? '<span class="g-today-line"></span>' : '';
      if (i === 0) {
        for (const loc of row.locs) {
          const s = startOfDay(new Date(loc['Date début'] + 'T00:00:00'));
          const e = startOfDay(new Date((loc['Date retour effective'] || loc['Date fin prévue']) + 'T00:00:00'));
          const rawStart = Math.round((s - rangeStart) / 86400000);
          const rawEnd = Math.round((e - rangeStart) / 86400000);
          if (rawEnd + 2 < 0 || rawStart - 3 > RANGE_DAYS - 1) continue;
          const startIdx = Math.max(0, rawStart);
          const endIdx = Math.min(RANGE_DAYS - 1, rawEnd);
          const span = endIdx - startIdx + 1;
          const color = stepColor(loc);
          const done = color === 'var(--bar-done)' ? ' done' : '';
          const client = locClient(loc);
          const top = PAD + (loc._lane || 0) * (BAR_H + BAR_GAP);
          // Chaque cellule porte un border-right de 1px avec box-sizing:border-box : sa boite
          // de padding fait donc 1px de moins que la colonne de grille. Un "left: N * 100%"
          // nu décalait les barres d'un pixel par colonne, soit près d'une journée entière
          // en fin de planning. D'où le "+ N px" de rattrapage sur chaque position.
          const posX = n => `calc(${n} * 100% + ${n}px + 2px)`;
          const largeur = n => `calc(${n} * 100% + ${n}px - 4px)`;
          const ghost = (a, b, label) => `<span class="g-ghost" title="${label}" style="left:${posX(a)}; width:${largeur(b - a + 1)}; top:${top}px"></span>`;
          if (!CLOSED.includes(loc['Étape'] || '')) {
            const shipA = Math.max(0, rawStart - 3), shipB = Math.min(RANGE_DAYS - 1, rawStart - 1);
            if (shipB >= shipA && rawStart - 1 >= 0) inner += ghost(shipA, shipB, 'Envoi conseillé (J-3)');
            const retA = Math.max(0, rawEnd + 1), retB = Math.min(RANGE_DAYS - 1, rawEnd + 2);
            if (retB >= retA && rawEnd + 2 >= 0) inner += ghost(retA, retB, 'Retour attendu (J+2)');
          }
          if (rawEnd >= 0 && rawStart <= RANGE_DAYS - 1) {
            const nom = (client && client['Nom']) || loc['Référence'] || '';
            // Pastille signature : demande explicite de Lukas. Elle ne remplace pas la
            // couleur de la barre, qui dit l'etape, elle repond a une autre question.
            const sig = nonSigne(loc);
            const bulle = esc([nom, loc['Référence'], `${fmtDate(loc['Date début'])} au ${fmtDate(loc['Date fin prévue'])}`,
              sig ? `contrat ${signatureEtat(loc).toLowerCase()}` : 'contrat signé'].filter(Boolean).join(' · '));
            // Une barre coupée par le bord de la fenêtre perd son arrondi de ce côté, sinon
            // elle se lit comme une location qui commence ou finit là, ce qui est faux.
            const coupe = (rawStart < 0 ? ' clip-l' : '') + (rawEnd > RANGE_DAYS - 1 ? ' clip-r' : '');
            // Le nom reste DANS la barre : sur une barre étroite il finit en points de
            // suspension et l'info-bulle donne tout. L'afficher à côté a été tenté le 22/08
            // et retiré aussitôt : un nom posé sur des jours vides se lit comme une résa.
            inner += `<span class="g-bar${done}${coupe}${sig ? ' unsigned' : ''}" data-loc="${loc.id}" title="${bulle}" role="button" tabindex="0" ` +
              `style="left:${posX(startIdx)}; width:${largeur(span)}; top:${top}px; background:${color}">` +
              `<span class="g-bar-txt">${esc(nom)}</span></span>`;
          }
        }
      }
      html += `<div class="g-cell g-row-bg${wk}"${rowStyle}>${inner}</div>`;
    }
  }
  html += `</div>`;
  gantt.innerHTML = html;
  $$('.g-bar', gantt).forEach(b => b.addEventListener('click', () => openDrawer(b.dataset.loc)));

  $('#gantt-legend').innerHTML = [
    ['var(--bar-live)', 'En cours'], ['var(--bar-future)', 'À venir / préparation'],
    ['var(--bar-done)', 'Retour reçu / clôturée'], ['var(--bar-caution)', 'Caution à rembourser'],
    ['var(--bar-late)', 'Retard / anomalie'],
  ].map(([c, l]) => `<span><span class="sw" style="background:${c}"></span>${l}</span>`).join('') +
    '<span><span class="sw sw-ghost"></span>Envoi conseillé (J-3) · retour attendu (J+2)</span>' +
    '<span><span class="sw sw-unsigned"></span>Contrat non signé</span>';
}

/* ------------------ PIPELINE ------------------ */

/* L'historique complet d'une location, directement sur sa carte : chaque message parti
 * ou en file, chaque geste d'operateur, chaque jalon passe. Demande de Lukas du 25/08 :
 * « for pipeline I want it visible for all actions... so we know for every rent where
 * we are and what happen ». Seul le passe s'affiche ici : l'avenir (fin prevue, rappels
 * a venir) est deja porte par les drapeaux d'attente et le planning. */
const CANAL_COURT = { SMS: 'SMS', Email: 'Mail', WhatsApp: 'WA', Appel: 'Tél', Action: 'Act' };

/* Bande de statut fixe en tete de carte : machine, contrat, caution, retard, en attente,
 * note. Toujours le meme ordre pour que l'oeil balaye la colonne sans lire. La couleur
 * signifie « action requise », l'etat normal reste gris. Valide par Saad sur la maquette
 * du 25/08. Le contrat ne passe au rouge qu'a partir de la preparation : non signe a
 * l'etape commande est l'etat normal de tout dossier neuf, le colorer partout tue le
 * balayage (et regle 4 du V11 : la signature ne bloque rien). */
function cardStrip(loc, machine) {
  const etape = loc['Étape'] || '';
  const comms = DB.COMMUNICATIONS.filter(m => (m['Location'] || []).includes(loc.id));
  const attente = comms.filter(m => m['Statut'] === 'À envoyer').length;
  const rendu = loc['Date retour effective'] || etape.startsWith('8') || etape === '9. Clôturée';
  const cautionDue = etape !== 'Annulée' && rendu && !['Oui', 'Partielle'].includes(loc['Caution remboursée'] || '');
  const signee = Rental.signatureEtat(loc) === 'Signé';
  const retard = joursRetard(loc);
  const tag = (cls, text) => el('span', { class: 'kb-tag ' + cls, text });
  return el('div', { class: 'kb-strip' }, [
    machine ? tag('t-ok', machine['Nom']) : tag('t-warn', 'machine ?'),
    signee ? tag('t-quiet', 'Contrat OK')
           : tag(/^[3-8]/.test(etape) ? 't-bad' : 't-quiet', 'Contrat non signé'),
    cautionDue ? tag('t-violet', 'Caution à rembourser') : null,
    retard !== null && retard > 0 && !rendu ? tag('t-bad', `Retard J+${retard}`) : null,
    attente ? tag('t-warn', `${attente} à envoyer`) : null,
    loc['Notes'] ? tag('t-quiet', 'Note') : null,
  ]);
}

/* Une ligne par evenement, jamais de retour a la ligne : la carte reste lisible avec
 * dix evenements. Le titre complet et le detail passent en infobulle (title), le canal
 * en pastille, le statut en couleur. « [auto J+2] Email 6bis - Palier retard - 1014 -
 * Collardey - Ultra 2j » devient « Palier retard (J+2) » : la reference est deja en
 * tete de carte et le canal a sa pastille. */
function cardLabel(e, loc) {
  const code = (e.label.match(/^\[auto ([^\]]+)\]/) || [])[1];
  let l = e.label.replace(/^\[auto [^\]]+\]\s*/, '');
  if (loc['Référence']) l = l.replace(' - ' + loc['Référence'], () => '');
  l = l.replace(/^(Email|SMS|WhatsApp|Appel)\s+\S+\s+-\s+/, '');
  return code ? `${l} (${code})` : l;
}

function cardChrono(loc) {
  const now = new Date();
  /* Messages, gestes et incidents seulement : les jalons (debut, fin prevue) doublonnent
   * la ligne de dates de la carte et noyaient ce que Lukas veut voir, « everything sms
   * send / email send ». Plus recent en premier, 4 visibles, le reste sous un pli natif.
   * Valide sur la maquette du 25/08. Les jalons restent dans le panneau. */
  const passes = chronologie(loc)
    .filter(e => ['message', 'action', 'incident'].includes(e.type) && Rental.auMoment(e.iso) <= now)
    .reverse();
  if (!passes.length) return null;
  const ligne = e => el('div', {
    class: 'kb-ev' + badgeStatut(e),
    title: [e.label, e.detail].filter(Boolean).join(' — '),
  },
    el('span', { class: 'kb-ev-date', text: dateEv(e.iso).replace(/\/20\d\d/, () => '') }),
    e.canal ? el('span', { class: 'kb-chip', text: CANAL_COURT[e.canal] || e.canal }) : null,
    el('span', { class: 'kb-ev-label', text: cardLabel(e, loc) }));
  const anciens = passes.slice(4);
  return el('div', { class: 'kb-chrono' },
    passes.slice(0, 4).map(ligne),
    anciens.length
      ? el('details', { class: 'kb-plus' },
          el('summary', { text: `${anciens.length} plus ancien${anciens.length > 1 ? 's' : ''}` }),
          anciens.map(ligne))
      : null);
}

/* Le parcours V11 sur la carte : un jalon par ligne, calcule par Rental.jalons depuis
 * ce que les donnees prouvent. Vert fait, orange attend quelqu'un ou un envoi, rouge le
 * systeme qui produirait cet evenement n'existe pas encore, gris pas encore atteint.
 * Puis la prochaine action : d'abord ce qu'un operateur peut faire, sinon le premier
 * systeme manquant. Reponse a Lukas : « visible for all actions ». */
function cardParcours(loc) {
  const jl = Rental.jalons(loc, {
    locs: DB.LOCATIONS,
    comms: DB.COMMUNICATIONS.filter(m => (m['Location'] || []).includes(loc.id)),
    controles: DB.CONTROLES,
    aujourdHui: new Date().toISOString().slice(0, 10),
  });
  const prochaine = jl.find(x => x.s === 'file') || jl.find(x => x.s === 'absent');
  return el('div', { class: 'kb-parcours' },
    jl.map(x => el('div', { class: 'kb-jl ' + x.s, title: x.d ? `${x.t} — ${x.d}` : x.t },
      el('span', { class: 'kb-jl-dot' }),
      el('span', { class: 'kb-jl-t', text: x.t }),
      x.d ? el('span', { class: 'kb-jl-d', text: x.d }) : null)),
    prochaine ? el('div', {
      class: 'kb-next',
      text: `→ Prochaine action : ${prochaine.t}${prochaine.d ? ' — ' + prochaine.d : ''}`,
    }) : null);
}

/* ---- Carte pipeline v15 (spec 30/08) ----
 * La carte reprend la representation du bloc de la maquette Lukas : pastille verte
 * pour une action faite avec son horodatage reel, grise pour une action a venir,
 * cercle rouge pour un bloquant. Une ligne MAIL / SMS dont le contenu existe dans
 * Communications se deplie dessus. Les lignes bis / ter n'apparaissent que si le
 * message a reellement ete mis en file ou envoye (regle de la legende v15). */
function dtCourt(iso) {
  if (!iso) return '';
  const s = String(iso);
  if (s.length <= 10) return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  const d = new Date(s);
  if (isNaN(d)) return '';
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function ymdLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/* `canal` ajoute le 02/09. Sans lui, une ligne annoncant un MAIL affichait le premier
 * message dont le TITRE collait, SMS ou WhatsApp compris : les trois modeles d'une
 * meme etape portent presque toujours le meme libelle (« Bienvenue commande »,
 * « Palier retard », « Points relais fermes »). Relecture de Gauthier du 02/09 :
 * « que ce sont les bons mails aux bons endroits ». Une ligne MAIL ne regarde donc
 * plus que les Email, une ligne SMS que les SMS. Sans canal, l'ancien comportement. */
function commPour(loc, re, canal) {
  const list = DB.COMMUNICATIONS.filter(m => (m['Location'] || []).includes(loc.id)
    && (!canal || m['Canal'] === canal) && re.test(m['Titre'] || ''));
  return list.find(m => m['Statut'] === 'Envoyé') || list[0] || null;
}
/* Ordre de lecture des modeles : le numero d'abord, puis le sous-numero, puis bis et
 * ter. « Email 2 » avant « Email 2.1 » avant « Email 2bis » avant « Email 2ter », et
 * « SMS 10 » apres « SMS 9 », ce qu'un tri alphabetique ne fait pas.
 * Un nom sans numero (« WhatsApp - Menu SAV ») part en fin de liste. */
function ordreModele(nom) {
  const m = String(nom || '').match(/(\d+)(?:\.(\d+))?\s*(bis|ter)?/i);
  if (!m) return [9999, 0];
  const suffixe = (m[3] || '').toLowerCase();
  /* Un SEUL rang de sous-ordre, pas deux. Avec deux rangs separes, « 2.1 » ([2,1,0])
   * passait apres « 2bis » ([2,0,1]) alors qu'il doit venir avant. Les sous-numeros
   * prennent donc 1 a 99, bis 100, ter 200. */
  const sous = m[2] ? Number(m[2]) : suffixe === 'bis' ? 100 : suffixe === 'ter' ? 200 : 0;
  return [Number(m[1]), sous];
}
function cmpOrdreModele(a, b) {
  const x = ordreModele(a), y = ordreModele(b);
  return (x[0] - y[0]) || (x[1] - y[1]) || String(a).localeCompare(String(b));
}

/* Le modele attendu a chaque etape v15, par canal. Sert a preselectionner le bon
 * message dans le volet. Les motifs visent le NOM du modele en base, pas le libelle
 * de la spec : c'est le nom qui est affiche dans la liste deroulante.
 * Une etape absente de la table n'a pas de message client attendu. */
const MODELE_PAR_ETAPE = {
  '1. Payée': { Email: /^Email 1 /i, SMS: /^SMS 1 /i },
  '2. Contrat': { Email: /^Email 2 /i },
  '6. En location': { Email: /^Email 3 /i, SMS: /^SMS 2 /i },
  '7. Fin demain': { Email: /^Email 4 /i, SMS: /^SMS 3 /i },
  '8. En retard': { Email: /^Email 5 /i, SMS: /^SMS 4 /i },
  '9. Retour en transit': { Email: /^Email 6 /i },
  '11. Caution à rembourser': { Email: /^Email 7 /i },
  '12. Retenue à valider': { Email: /^Email 9 /i },
  /* L'avis, pas la caution remboursee : les deux existent a la cloture, mais celui
   * qu'on redige depuis le volet a cette etape est la demande d'avis. */
  '13. Clôturée': { Email: /^Email 10 /i },
};
function modelePourEtape(loc, canal, list) {
  const etape = Rental.versV15(loc, DB.LOCATIONS, ymdLocal());
  const re = (MODELE_PAR_ETAPE[etape] || {})[canal];
  return re ? list.find(t => re.test(t['Nom'] || '')) || null : null;
}

function ligne15(etat, label, quand, contenu) { return { etat, label, quand: quand || '', contenu: contenu || '' }; }
function ligneComm(loc, label, re, canal) {
  const m = commPour(loc, re, canal);
  if (!m) return null;
  const envoye = m['Statut'] === 'Envoyé';
  return ligne15(envoye ? 'ok' : 'fut', label + (envoye ? '' : ' · en file'), dtCourt(m['Date']), m['Contenu'] || '');
}
function lignes15(loc, step) {
  const machine = locMachine(loc);
  const fin = finEffective(loc) || loc['Date fin prévue'] || '';
  const l = [];
  const add = x => { if (x) l.push(x); };
  switch (step) {
    case '1. Payée':
      add(machine ? ligne15('ok', `Modèle : ${machine['Nom']}`, dtCourt((loc.createdTime || '').slice(0, 10)))
                  : ligne15('alerte', 'Aucune unité attribuée : validation manuelle attendue'));
      add(ligneComm(loc, 'MAIL 1 · confirmation', /Email 1 -|confirmation de commande|commande achat/i, 'Email') || ligne15('fut', 'MAIL 1 · confirmation'));
      add(ligneComm(loc, 'SMS 1 · confirmation', /SMS 1 -|bienvenue commande/i, 'SMS') || ligne15('fut', 'SMS 1 · confirmation'));
      break;
    case '2. Contrat':
      add(signatureEtat(loc) === 'Signé'
        ? ligne15('ok', 'Signature client : validée', dtCourt(loc['Signature signée le']))
        : ligne15('alerte', 'Signature client : en attente'));
      /* « Envoi du contrat » est le nom reel du modele en base ; l'ancienne regex
       * cherchait « contrat a signer » et ne trouvait donc jamais rien. */
      add(ligneComm(loc, 'MAIL 2 · contrat à signer', /Email 2 -|envoi du contrat|contrat.*(à signer|prêt)|yousign/i, 'Email')
        || ligne15('fut', 'MAIL 2 · contrat à signer'));
      /* Regle de la legende v15 : les relances bis / ter n'apparaissent que si elles
       * sont reellement parties (ou en file). Pas de ligne grise par defaut.
       * Les trois regex qui suivaient attrapaient toutes « Contrat non signe J+3 » :
       * la meme relance s'affichait sur trois lignes differentes. Chacune ne reconnait
       * plus que son propre palier, et la relance J+3 est un SMS, pas un mail. */
      add(ligneComm(loc, 'Relance J+1 · contrat non signé', /contrat non signé j\+1/i));
      add(ligneComm(loc, 'SMS 2bis · relance J+3', /contrat non signé j\+3/i, 'SMS'));
      add(ligneComm(loc, 'MAIL 2.1 · confirmation signature', /Email 2\.1 -|confirmation de signature|contrat est signé/i, 'Email')
        || ligne15('fut', 'MAIL 2.1 · confirmation signature'));
      break;
    case '3. Étiquette à créer': {
      add(ligne15('fut', 'Notification Jay'));
      /* La maquette v15 attend « Lien étiquette aller · Lien étiquette retour », pas des
       * numeros de suivi (Gauthier, 02/09 16:32). Les deux champs URL ont ete crees dans
       * LOCATIONS le 02/09, c'est la que Jay depose les PDF. Le numero de suivi reste
       * affiche en dessous quand il existe : il sert au support, le lien sert a imprimer.
       * Les deux champs se saisissent dans le bloc Livraison du volet (ajoutes le 08/09,
       * demande de Gauthier) : ils existaient depuis le 02/09 mais aucun ecran ne les
       * proposait, Jay devait ouvrir Airtable pour deposer ses liens.
       * Tant que Jay n'a rien depose, la ligne reste grise, elle ne ment pas. */
      const dep = [
        loc['Étiquette aller'] ? `Étiquette aller : ${loc['Étiquette aller']}` : '',
        loc['Étiquette retour'] ? `Étiquette retour : ${loc['Étiquette retour']}` : '',
        loc['N° suivi aller'] ? `Suivi aller : ${loc['N° suivi aller']}` : '',
        loc['N° suivi retour'] ? `Suivi retour : ${loc['N° suivi retour']}` : '',
      ].filter(Boolean).join('\n');
      const lesDeux = loc['Étiquette aller'] && loc['Étiquette retour'];
      add(dep
        ? ligne15(lesDeux ? 'ok' : 'fut',
            lesDeux ? 'Étiquettes aller + retour déposées'
                    : 'Étiquette aller + retour · dépôt incomplet', '', dep)
        : ligne15('fut', 'Étiquette aller + retour'));
      add(loc['Point relais'] ? ligne15('ok', `Point relais : ${loc['Point relais']}`) : ligne15('fut', 'Point relais'));
      break;
    }
    case '4. Carton à préparer':
      add(ligne15('fut', 'Lumecav notifié : préparation'));
      /* Libelle « Carton prêt » seul, pas « · questionnaire 9 étapes » : Gauthier, 02/09
       * 16:32, « tu peux enlever Questionnaire 9 étapes, ça laissera la place à
       * l'horodatage c'est plus important ». Les 9 points restent dans le detail. */
      /* Les 9 points viennent de etat-des-lieux.js depuis le 09/09 : ils etaient en dur
       * ici, et la future saisie de l'etat des lieux aller les aurait recopies une
       * seconde fois. Une seule liste, affichee ici et rendue en PDF ailleurs. */
      add(ligne15('fut', 'Carton prêt', '',
        EDL.PREPARATION.sections[0].points.map(p => '· ' + p.libelle).join('\n')));
      add(ligne15('fut', 'Lumecav notifié : envoi'));
      break;
    case '5. Livraison':
      add(loc['Date envoi colis']
        ? ligne15('ok', 'Pris en charge Chronopost', dtCourt(loc['Date envoi colis']))
        : ligne15('fut', 'Prise en charge Chronopost'));
      add(ligne15('fut', 'Livraison au point relais'));
      break;
    case '6. En location':
      add(ligne15('fut', 'Colis récupéré'));
      add(ligneComm(loc, 'MAIL 3 · exo arrivé + guides', /Email 3 -|arriv/i, 'Email') || ligne15('fut', 'MAIL 3 · exo arrivé + guides'));
      /* Le modele s'appelle « Bienvenue reception », pas « arrivee » : l'ancienne regex
       * /sms.*arriv/ ne matchait rien et la ligne restait grise alors que le SMS existe. */
      /* Numeros V15 : SMS 2 et SMS 2 bis, pas SMS 4 / 4 bis. Le libelle affiche restait
       * sur l'ancienne numerotation alors que la regex, elle, visait deja « SMS 2 - »
       * (Gauthier, 04/09 : « le mapping interne, lui, est déjà correct »). */
      add(ligneComm(loc, 'SMS 2 · arrivée', /SMS 2 -|bienvenue réception|arriv/i, 'SMS')
        || ligne15('fut', signatureEtat(loc) === 'Signé' ? 'SMS 2 · arrivée' : 'SMS 2 bis · arrivée + rappel signature'));
      add(ligne15('fut', "Accord tacite sur l'état (72h)"));
      break;
    case '7. Fin demain':
      add(ligneComm(loc, 'MAIL 4 · rappel', /Email 4 -|termine demain|rappel fin/i, 'Email') || ligne15('fut', 'MAIL 4 · rappel fin de location'));
      add(ligneComm(loc, 'SMS 3 · rappel', /SMS 3 -|rappel j-24h|rappel fin|termine/i, 'SMS') || ligne15('fut', 'SMS 3 · rappel'));
      add(ligne15('fut', `Dépôt attendu avant ${fmtDate(fin)} 18:00`));
      break;
    case '8. En retard': {
      const jr = fin ? Math.max(0, Math.round((new Date(ymdLocal() + 'T12:00:00') - new Date(fin + 'T12:00:00')) / 86400000)) : 0;
      add(ligne15('alerte', `Colis non déposé · retard J+${jr}`));
      /* Document V15 du 02/09 : l'escalade quotidienne disparait. Un seul couple de
       * messages part le soir de la fin, SMS 4 et MAIL 5. Les paliers J+1 a J+4 et la
       * mise en demeure J+5 ne sont plus ni envoyes ni affiches. */
      add(ligneComm(loc, 'SMS 4 · retard', /SMS 4 -|retard/i, 'SMS') || ligne15('fut', 'SMS 4 · retard'));
      add(ligneComm(loc, 'MAIL 5 · retard', /Email 5 -|retour de votre hypershell/i, 'Email') || ligne15('fut', 'MAIL 5 · retard'));
      /* Toujours en rouge tant qu'elle est la, c'est la consigne du document. */
      if (jr > 0) add(ligne15('alerte', `${jr} jour${jr > 1 ? 's' : ''} retenu${jr > 1 ? 's' : ''} sur la caution`));
      break;
    }
    case '9. Retour en transit':
      add(loc['Date retour effective']
        ? ligne15('ok', 'Colis déposé, scan retour', dtCourt(loc['Date retour effective']))
        : ligne15('fut', 'Dépôt retour'));
      /* Le document V15 fait de la confirmation de depot un MAIL (Email 6). L'ancien
       * SMS 6 disparait de la liste : le numero 6 est reattribue cote Email. */
      add(ligneComm(loc, 'MAIL 6 · dépôt confirmé', /Email 6 -|d[ée]p[oô]t/i, 'Email') || ligne15('fut', 'MAIL 6 · dépôt confirmé'));
      add(ligne15('fut', 'Arrivée Lumecav estimée'));
      break;
    case '10. Réception': {
      add(ligne15('ok', 'Arrivé chez Lumecav', dtCourt(loc['Date retour effective'])));
      const ctrl = DB.CONTROLES.find(k => (k['Location'] || []).includes(loc.id) && k['Type'] !== 'Incident');
      /* La zone de lien vers l'etat des lieux avait disparu en posant l'horodatage le
       * 02/09 : le libelle « Contrôlé · état des lieux retour » portait seul la mention du
       * document, et le remplacer par « Contrôlé » l'a emportee (Gauthier, 04/09). Le lien
       * revient dans le CONTENU de la ligne, ou l'horodatage ne le chasse pas. Spec v15 :
       * « un clic sur Contrôlé ouvre le PDF de l'état des lieux ». Le PDF n'a pas encore de
       * champ, `Lien photos` du controle est le dossier de retour depose par Lumecav ; tant
       * qu'il est vide la ligne le dit au lieu d'afficher un lien mort. */
      add(ctrl
        ? ligne15('ok', 'Contrôlé', dtCourt(ctrl['Date']),
          ctrl['Lien photos'] ? `État des lieux retour : ${ctrl['Lien photos']}`
                              : 'État des lieux retour : document à déposer')
        : ligne15('fut', 'Contrôlé · état des lieux retour'));
      break;
    }
    case '11. Caution à rembourser': {
      /* Horodatage de la cloture : la date du controle retour, seul instant reellement
       * enregistre a cette etape (Gauthier, 02/09 16:32, sur les horodatages manquants). */
      const ctrl11 = DB.CONTROLES.find(k => (k['Location'] || []).includes(loc.id) && k['Type'] !== 'Incident');
      add(ligne15('ok', 'Clôturé « bon état »', ctrl11 ? dtCourt(ctrl11['Date']) : ''));
      add(ligne15('fut', 'Facture + état des lieux générés'));
      /* Numeros du document V15 : MAIL 7 annonce que tout est en ordre, MAIL 8 porte
       * la facture et la restitution. Les deux sont a l'etape 11, pas a la cloture. */
      add(ligneComm(loc, 'MAIL 7 · tout est en ordre', /Email 7 -|tout est en ordre/i, 'Email')
        || ligne15('fut', 'MAIL 7 · tout est en ordre'));
      add(ligneComm(loc, 'MAIL 8 · facture + caution rendue', /Email 8 -|facture|caution remboursée/i, 'Email')
        || ligne15('fut', 'MAIL 8 · facture + caution rendue'));
      add(ligne15('alerte', 'Caution à rembourser via Shopify (Lukasz)'));
      break;
    }
    case '12. Retenue à valider': {
      const incs = DB.CONTROLES.filter(k => (k['Location'] || []).includes(loc.id) && k['Type'] === 'Incident');
      /* Horodatage : la date de l'etat des lieux qui a releve ces incidents. */
      const ctrl12 = DB.CONTROLES.find(k => (k['Location'] || []).includes(loc.id) && k['Type'] !== 'Incident');
      add(ligne15('ok', `Incidents pendant l'état des lieux : ${incs.length}`, ctrl12 ? dtCourt(ctrl12['Date']) : ''));
      add(ligne15('fut', 'Retenue calculée (barème art. 12)'));
      add(ligne15('alerte', 'En attente de validation Lukasz'));
      add(ligneComm(loc, 'MAIL 9 · retenue sur caution', /Email 9 -|retenue sur caution/i, 'Email')
        || ligne15('fut', 'MAIL 9 · retenue sur caution'));
      add(ligne15('fut', 'Remboursement du solde · 72 h de contestation'));
      /* MAIL 8 ferme les DEUX branches, pas seulement l'etape 11 (Gauthier, 09/09 :
       * « Email 8 devient le mail de cloture des deux branches, porte {{montant_retenu}}
       * et {{montant_restant}} », voir patch-modeles-20260909.js). La decision etait prise
       * et le modele patche, mais cette timeline ne l'affichait qu'en branche « bon
       * etat » : en branche dommages l'operateur ne voyait aucune etape facture, donc il
       * ne l'envoyait pas, donc le client repartait sans facture. */
      add(ligneComm(loc, 'MAIL 8 · facture + solde rendu', /Email 8 -|facture|caution remboursée/i, 'Email')
        || ligne15('fut', 'MAIL 8 · facture + solde rendu'));
      break;
    }
    case '13. Clôturée':
      add(ligne15('ok', 'Caution remboursée', dtCourt(loc['Date remboursement'])));
      add(ligneComm(loc, "MAIL 10 · demande d'avis", /Email 10 -|avis/i, 'Email') || ligne15('fut', "MAIL 10 · demande d'avis"));
      break;
    default:
      add(ligne15('fut', 'Annulée (synchro Shopify)'));
  }
  return l;
}
/* Groupes de phases du v15 (les group-labels de la maquette). Filtre d'affichage
 * seulement : un clic ne montre que les colonnes de la phase, et en vue Toutes une
 * colonne vide se replie en bandeau mince pour couper le defilement horizontal. */
const PHASES_V15 = [
  ['Commande', ['0. Relance abandon', '1. Payée', '2. Contrat']],
  ['Préparation', ['3. Étiquette à créer', '4. Carton à préparer']],
  ['Location', ['5. Livraison', '6. En location', '7. Fin demain']],
  ['Retour', ['8. En retard', '9. Retour en transit']],
  ['Contrôle', ['10. Réception']],
  ['Clôture', ['11. Caution à rembourser', '12. Retenue à valider', '13. Clôturée', 'Annulée']],
];
let phasePipeline = '';

/* Rend un texte en gardant ses URL cliquables. Gauthier, 02/09 : la zone etiquettes doit
 * « afficher les liens des docs », or `text:` pose du textContent, donc une URL y restait
 * une chaine morte a recopier a la main.
 *
 * Le decoupage vit dans rental.js (segmentsLiens, teste par test-liens.js). Ici on ne fait
 * que poser les noeuds. Jamais d'innerHTML : le contenu vient d'Airtable, il n'est pas a
 * nous et ne doit jamais etre interprete comme du balisage. */
function avecLiens(txt) {
  return Rental.segmentsLiens(txt).map(s => s.type === 'lien'
    ? el('a', { href: s.valeur, target: '_blank', rel: 'noopener noreferrer', text: s.valeur })
    : document.createTextNode(s.valeur));
}

function carte15(loc, step) {
  const client = locClient(loc);
  const machine = locMachine(loc);
  const modele = String(loc['Modèle commandé'] || (machine ? machine['Modèle'] : '') || '').replace('Hypershell ', '');
  /* Deux lignes au lieu d'une. Reference, client et modele colles en un seul gras de
   * 14px tenaient rarement sur une colonne de 320px : le titre partait sur deux ou
   * trois lignes et noyait la checklist en dessous. La reference garde le gras, le
   * client et le modele passent en dessous, en gris, a l'echelle du texte courant. */
  const sous = [client ? client['Nom'] : '', modele].filter(Boolean).join(' · ');
  const items = lignes15(loc, step).map(x => {
    const dot = el('span', { class: 'kb15-dot' + (x.etat === 'fut' ? ' g' : x.etat === 'alerte' ? ' r' : '') });
    const lab = el('span', { class: 'kb15-l' + (x.etat === 'alerte' ? ' bad' : ''), text: x.label });
    const t = x.quand ? el('span', { class: 'kb15-t', text: x.quand }) : null;
    if (x.contenu) {
      return el('details', { class: 'kb15-fold', onclick: e => e.stopPropagation() },
        el('summary', {}, dot, lab, t),
        el('div', { class: 'kb15-msg' }, avecLiens(x.contenu)));
    }
    return el('div', { class: 'kb15-li' + (x.etat === 'fut' ? ' fut' : '') }, dot, lab, t);
  });
  return el('div', { class: 'kb-card', role: 'button', tabindex: '0', onclick: () => openDrawer(loc.id) },
    el('div', { class: 'kb-l1' },
      el('span', { class: 'ref', text: loc['Référence'] || '' }),
      el('span', { class: 'kb-dates', text: `${fmtDate(loc['Date début'])} → ${fmtDate(loc['Date fin prévue'])}` })),
    sous ? el('div', { class: 'kb-sous', text: sous }) : null,
    el('div', { class: 'kb15' }, items));
}

function renderPipeline() {
  const hideClosed = $('#hide-closed').checked;
  const kanban = $('#kanban');
  /* Colonnes = les 13 etapes du pipeline v15 (spec du 30/08, affichage seulement : le
   * champ Étape garde les anciens noms, versV15 fait le passage a partir de l'etape,
   * des dates et de la signature). Toutes les colonnes s'affichent, meme vides : la
   * structure du process EST l'information. Annulée seulement si occupee. */
  const cols = [];
  const aujYmd = ymdLocal();
  const parStep = {};
  for (const l of DB.LOCATIONS) {
    const s = Rental.versV15(l, DB.LOCATIONS, aujYmd);
    (parStep[s] = parStep[s] || []).push(l);
  }
  const phaseDe = {};
  for (const [ph, steps] of PHASES_V15) for (const s of steps) phaseDe[s] = ph;

  /* Une location est « en alerte » si sa carte v15 porte au moins une ligne rouge.
   * Sert au badge rouge des puces de phase et au tri des cartes : le bloquant d'abord. */
  const alerteDe = {};
  for (const [s, ls] of Object.entries(parStep)) {
    for (const l of ls) alerteDe[l.id] = lignes15(l, s).some(x => x.etat === 'alerte');
  }

  const chips = [el('button', {
    class: 'kb-phase' + (phasePipeline ? '' : ' on'), text: `Toutes (${DB.LOCATIONS.length})`,
    onclick: () => { phasePipeline = ''; renderPipeline(); },
  })];
  for (const [ph, steps] of PHASES_V15) {
    const dedans = steps.flatMap(x => parStep[x] || []);
    const nAl = dedans.filter(l => alerteDe[l.id]).length;
    chips.push(el('button', {
      class: 'kb-phase' + (phasePipeline === ph ? ' on' : '') + (dedans.length ? '' : ' quiet'),
      onclick: () => { phasePipeline = phasePipeline === ph ? '' : ph; renderPipeline(); },
    },
      el('span', { text: `${ph} (${dedans.length})` }),
      nAl ? el('span', { class: 'al', title: `${nAl} bloquant${nAl > 1 ? 's' : ''}` }) : null));
  }
  $('#kb-phases').replaceChildren(...chips);

  for (const [step, taches] of Rental.ETAPES_V15) {
    if (phasePipeline && phaseDe[step] !== phasePipeline) continue;
    const locs = (parStep[step] || []).slice().sort((a, b) =>
      (alerteDe[b.id] ? 1 : 0) - (alerteDe[a.id] ? 1 : 0)
      || String(a['Date début'] || '').localeCompare(String(b['Date début'] || '')));
    if (!locs.length && step === 'Annulée') continue;
    /* Les 13 etapes du v15 restent TOUJOURS visibles : la structure du process est
     * l'information. « Masquer les clôturées » ne supprime plus la colonne 13, il la
     * replie en bandeau mince (avec son compte), comme une colonne vide. Une phase
     * choisie explicitement montre toujours ses colonnes en entier. */
    const replie = !phasePipeline && (!locs.length || (hideClosed && Rental.CLOSED_V15.includes(step)));
    if (replie) {
      cols.push(el('div', {
        class: 'kb-col-mince', role: 'button', tabindex: '0',
        title: `${step} · ${locs.length ? locs.length + ' location(s) masquée(s)' : 'aucune location'} · clic : voir la phase ${phaseDe[step] || ''}`,
        onclick: () => { phasePipeline = phaseDe[step] || ''; renderPipeline(); },
      },
        el('span', { class: 'mince-n', text: (step.match(/^\d+/) || ['·'])[0] }),
        locs.length ? el('span', { class: 'mince-c', text: String(locs.length) }) : null,
        el('span', { class: 'mince-t', text: step.replace(/^\d+\.\s*/, '') })));
      continue;
    }
    /* Carte v15 (30/08) : la representation du bloc de la maquette Lukas remplace
     * l'empilement bande de statut + parcours V11 + chronologie, juge illisible.
     * Le detail complet reste dans le panneau au clic sur la carte. */
    const cards = locs.map(loc => carte15(loc, step));
    cols.push(el('div', { class: 'kb-col' },
      el('div', { class: 'kb-col-head' },
        el('span', { text: step }),
        el('span', { class: 'count', text: String(locs.length) })),
      el('div', { class: 'kb-col-taches', text: taches }),
      el('div', { class: 'kb-cards' },
        cards.length ? cards : el('div', { class: 'kb-vide', text: '—' }))));
  }
  kanban.replaceChildren(...cols);
}

/* ------------------ CLIENTS ------------------ */
function renderClients() {
  const q = ($('#client-search').value || '').toLowerCase();
  const ul = $('#client-ul');
  ul.innerHTML = '';
  const clients = DB.CLIENTS
    .filter(c => (c['Nom'] || '').toLowerCase().includes(q))
    .sort((a, b) => (a['Nom'] || '').localeCompare(b['Nom'] || ''));
  for (const c of clients) {
    const nb = DB.LOCATIONS.filter(l => (l['Client'] || []).includes(c.id)).length;
    const li = document.createElement('li');
    li.className = c.id === currentClientId ? 'active' : '';
    li.innerHTML = `${esc(c['Nom'])}<span class="sub">${nb} location${nb > 1 ? 's' : ''}</span>`;
    li.tabIndex = 0;
    li.addEventListener('click', () => { currentClientId = c.id; renderClients(); renderClientDetail(); });
    ul.appendChild(li);
  }
}

// Airtable renvoie de l'ISO en UTC ; un input datetime-local attend l'heure locale.
function isoToInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function clientField(c, name, type = 'text') {
  return `<div class="field"><label>${esc(name)}</label>
    <input type="${type}" data-cf="${esc(name)}" value="${esc(c[name] || '')}"></div>`;
}

function renderClientDetail() {
  const root = $('#client-detail');
  const c = byId('CLIENTS', currentClientId);
  if (!c) { root.innerHTML = '<div class="center-msg">Sélectionne un client.</div>'; return; }
  const locs = DB.LOCATIONS.filter(l => (l['Client'] || []).includes(c.id));
  const comms = DB.COMMUNICATIONS.filter(m => (m['Client'] || []).includes(c.id) || locs.some(l => (m['Location'] || []).includes(l.id)));
  root.innerHTML = `
    <div class="card">
      <h2>${esc(c['Nom'])}</h2>
      <div class="field-grid">
        ${clientField(c, 'Téléphone', 'tel')}
        ${clientField(c, 'Email', 'email')}
        ${clientField(c, 'Société')}
      </div>
      <div class="field" style="margin-top:10px"><label>Adresse</label>
        <textarea data-cf="Adresse">${esc(c['Adresse'] || '')}</textarea></div>
      <div class="field" style="margin-top:10px"><label>Notes</label>
        <textarea data-cf="Notes">${esc(c['Notes'] || '')}</textarea></div>
      <h3 class="card-sep">Conditions d'éligibilité</h3>
      <div class="field-grid">
        ${clientField(c, 'Âge', 'number')}
        ${clientField(c, 'Taille (cm)', 'number')}
        ${clientField(c, 'Poids (kg)', 'number')}
        <div class="field"><label>Conditions d'usage acceptées</label>
          <select data-cf-bool="Conditions d'usage acceptées">
            <option value="0"${c["Conditions d'usage acceptées"] ? '' : ' selected'}>Non</option>
            <option value="1"${c["Conditions d'usage acceptées"] ? ' selected' : ''}>Oui</option>
          </select></div>
        <div class="field"><label>Horodatage éligibilité</label>
          <input type="datetime-local" data-cf-dt="Horodatage éligibilité" value="${esc(isoToInput(c['Horodatage éligibilité']))}"></div>
      </div>
      <div class="field" style="margin-top:10px"><label>Contre-indications déclarées</label>
        <textarea data-cf="Contre-indications" placeholder="Renseigné automatiquement depuis le formulaire d'éligibilité">${esc(c['Contre-indications'] || '')}</textarea></div>
      <div style="margin-top:10px"><button class="btn primary" id="save-client">Enregistrer la fiche</button></div>
    </div>
    <div class="card">
      <h2>Locations (${locs.length})</h2>
      ${locs.map(l => `
        <div class="row-line" data-loc="${l.id}" role="button" tabindex="0">
          <span class="r-main">${esc(l['Référence'])}</span>
          <span class="r-sub">${fmtDate(l['Date début'])} → ${fmtDate(l['Date fin prévue'])}</span>
          <span class="badge ${badgeClass(l['Étape'])}">${esc(l['Étape'] || '')}</span>
        </div>`).join('') || '<div class="r-sub">Aucune location.</div>'}
    </div>
    <div class="card">
      <h2>Communications (${comms.length})</h2>
      ${comms.sort((a, b) => (b['Date'] || '').localeCompare(a['Date'] || '')).map(m => `
        <div class="comm-item">
          <div class="c-head"><span class="badge">${esc(m['Canal'] || '')}</span>
            <span>${m['Date'] ? new Date(m['Date']).toLocaleString('fr-FR') : ''}</span>
            <span class="badge ${m['Statut'] === 'À envoyer' ? 'bplan' : ''}">${esc(m['Statut'] || '')}</span></div>
          <div>${esc(m['Contenu'] || m['Titre'] || '')}</div>
        </div>`).join('') || '<div class="r-sub">Aucune communication enregistrée.</div>'}
    </div>`;
  $('#save-client').addEventListener('click', async () => {
    const fields = {};
    $$('[data-cf]', root).forEach(x => { fields[x.dataset.cf] = x.value === '' ? null : x.value; });
    $$('[data-cf-bool]', root).forEach(x => { fields[x.dataset.cfBool] = x.value === '1'; });
    $$('[data-cf-dt]', root).forEach(x => { fields[x.dataset.cfDt] = x.value ? new Date(x.value).toISOString() : null; });
    try { await patchRecord('CLIENTS', c.id, fields); toast('Fiche client enregistrée.'); }
    catch (e) { toast(`Erreur : ${e.message}`); }
  });
  $$('.row-line[data-loc]', root).forEach(r => r.addEventListener('click', () => openDrawer(r.dataset.loc)));
}

function badgeClass(step) {
  if (!step) return '';
  if (ALERT_STEPS.includes(step)) return 'balert';
  if (step.startsWith('9')) return 'b9';
  return 'b5';
}

/* ------------------ DRAWER LOCATION ------------------ */
/* Une rallonge est une AUTRE location dont "Prolongation de" pointe sur celle-ci.
   La vraie echeance est donc la fin de la derniere rallonge, pas la fin initiale. */
/* Ces trois-la vivent dans rental.js, partage avec le serveur : le moteur de relances a
 * besoin de la meme notion d'echeance reelle, et deux implementations auraient fini par
 * diverger. Ici on ne fait que leur passer DB.LOCATIONS. */
function rallonges(loc) { return Rental.rallonges(loc, DB.LOCATIONS); }
function finEffective(loc) { return Rental.finEffective(loc, DB.LOCATIONS); }
function joursRetard(loc) { return Rental.joursRetard(loc, DB.LOCATIONS); }

/* Rental ne lit aucun global, c'est ce qui le rend testable. Le navigateur lui passe donc
   la base a chaque appel, et ce sont les seuls endroits qui connaissent DB. */
const rentalDb = () => ({ locations: DB.LOCATIONS, communications: DB.COMMUNICATIONS, controles: DB.CONTROLES });
function chronologie(loc) { return Rental.chronologie(loc, rentalDb()); }
function derniereAction(loc) { return Rental.derniereAction(loc, rentalDb()); }
function enAttente(loc) { return Rental.enAttente(loc, rentalDb()); }

/* Locations de la MEME machine qui ne sont pas celle-ci ni une de ses rallonges. */
function concurrentes(loc) {
  const mid = (loc['Machine envoyée'] || [])[0];
  if (!mid) return [];
  const siennes = new Set([loc.id, ...rallonges(loc).map(r => r.id)]);
  return DB.LOCATIONS.filter(l => !siennes.has(l.id) && !CLOSED.includes(l['Étape'] || '')
    && (l['Machine envoyée'] || [])[0] === mid);
}
/* Demande de Lukas : ne jamais proposer une extension sur des jours déjà réservés par le
   client suivant. On teste chaque durée contre la fenêtre logistique (envoi J-3, retour J+2)
   des autres locations de la même machine. null = machine non attribuée, on ne peut pas trancher. */
function extensionsPossibles(loc) {
  const fin = finEffective(loc);
  if (!(loc['Machine envoyée'] || [])[0] || !fin) return null;
  const autres = concurrentes(loc);
  const debut = loc['Date début'] || fin;
  return EXT_JOURS.filter(n => {
    const w = [shiftYmd(debut, -3), shiftYmd(shiftYmd(fin, n), 2)];
    return !autres.some(l => { const v = Rental.fenetreLoc(l); return v && v[0] <= w[1] && w[0] <= v[1]; });
  });
}
/* `prochaineLoc` vivait ici : elle nommait la location qui bloquait une extension, pour
 * expliquer le refus dans le bandeau. Le bandeau est parti le 02/09, plus personne ne
 * l'appelait. test-extensions.js en garde sa propre copie et n'en depend pas. */

/* Loyer final = loyer initial + extensions + (jours de retard x prix du jour).
   Les extensions sont d'autres LOCATIONS liées par "Prolongation de", on somme leur loyer. */
function loyerFinal(loc) { return Rental.loyerFinal(loc, DB.LOCATIONS); }

/* La grille des extensions proposables etait affichee ici, au-dessus du bloc message.
 * Retiree du volet client le 02/09 a la demande de Gauthier : la rallonge ne fait plus
 * partie de ce qu'un operateur propose depuis cette fiche.
 * `extensionsPossibles` reste utilisee par fillTemplate, qui alimente la variable
 * {{extensions_dispo}} des modeles de message. Rien d'autre ne dependait du bandeau. */

/* Comment la location se termine. "Rachat" couvre le cas Collardey : appareil rendu
   très abîmé, le client propose de le racheter, la machine sort donc du parc. */
const ISSUES = ['Retour normal', 'Rachat par le client', 'Perte / non-restitution'];

/* Etat de signature. La regle vit dans rental.js depuis le 24/08 : la chronologie en a
 * besoin cote serveur aussi, et deux copies de la meme regle finissent toujours par diverger.
 * Etat reel du 23/08 : les onze locations sont a Non envoyé, personne n'a jamais signe.
 * Lukas a dit que ca ne le derange pas, l'objectif ici est seulement de le rendre visible. */
function signatureEtat(loc) { return Rental.signatureEtat(loc); }
const nonSigne = loc => signatureEtat(loc) !== 'Signé' && !CLOSED.includes(loc['Étape'] || '');

/* GSM 03.38. Un SMS hors de cet alphabet bascule en UCS-2 et tombe de 160 a 70
 * caracteres par segment : un seul accent mal choisi peut doubler la facture.
 *
 * Ce n'est PAS "enlever tous les accents". Le jeu GSM contient e a u i avec accent
 * grave et aigu, les trema, le n tilde, et le C cedille MAJUSCULE. Il ne contient ni
 * les accents circonflexes, ni le c cedille minuscule, ni le A accent grave. */
const GSM_BASE =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?'
  + '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
// Ces caracteres passent, mais coutent 2 unites : ils sont precedes d'un echappement.
const GSM_ETENDU = '^{}\\[~]|€';

function gsmInfo(texte) {
  const t = texte || '';
  const hors = [];
  let unites = 0;
  for (const c of t) {
    if (GSM_BASE.includes(c)) unites += 1;
    else if (GSM_ETENDU.includes(c)) unites += 2;
    else { hors.push(c); unites += 1; }
  }
  const gsm = hors.length === 0;
  // Un seul segment : 160 en GSM, 70 en UCS-2. Au-dela, l'entete de concatenation
  // mange de la place et chaque segment retombe a 153 / 67.
  const max1 = gsm ? 160 : 70;
  const maxN = gsm ? 153 : 67;
  const longueur = gsm ? unites : [...t].length;
  const segments = longueur === 0 ? 0 : longueur <= max1 ? 1 : Math.ceil(longueur / maxN);
  return {
    encodage: gsm ? 'GSM' : 'UCS-2',
    longueur,
    segments,
    restant: (segments <= 1 ? max1 : segments * maxN) - longueur,
    hors: [...new Set(hors)],
  };
}

function fillTemplate(text, loc) {
  const client = locClient(loc);
  const machine = locMachine(loc);
  const t = TARIFS[loc['Modèle commandé']];
  const dispo = extensionsPossibles(loc);
  const cautionVars = Rental.varsCaution(loc);
  const vars = {
    prenom: firstName(client) || '(prénom)',
    modele: machine ? machine['Modèle'] : (loc['Modèle commandé'] || '(modèle)'),
    date_debut: fmtDate(loc['Date début']) || '(date début)',
    date_fin: fmtDate(loc['Date fin prévue']) || '(date fin)',
    adresse_point_relais: Rental.pointRelais(loc['Point relais']) || '(point relais)',
    montant_caution: loc['Caution'] ?? '(caution)',
    /* Email 1 reclame ces deux-la. Elles existaient cote serveur (server.js, mise en
     * file) mais PAS ici : le composeur affichait {{adresse_client}} et
     * {{loyer_total_ttc}} en clair. Le nombre part SANS unite, l'euro est deja dans le
     * texte des modeles (« Prix : {{loyer_total_ttc}} € »). */
    adresse_client: (client && client['Adresse']) || '(adresse client)',
    loyer_total_ttc: loc['Prix location'] ?? '(prix location)',
    /* MAIL 8 et MAIL 9. La regle vit dans rental.js, partagee avec la mise en file :
     * deux chemins ne doivent pas annoncer deux chiffres au meme client.
     * « (retenue à valider) » n'est pas une valeur manquante ordinaire, c'est un refus :
     * une retenue proposee mais pas encore validee ne part pas chez un client. Ecrit en
     * toutes lettres pour que l'operateur voie ce qui bloque avant d'envoyer. */
    montant_retenu: cautionVars.aValider ? '(retenue à valider)' : cautionVars.montant_retenu,
    montant_restant: cautionVars.aValider ? '(retenue à valider)'
      : (cautionVars.montant_restant ?? '(caution inconnue)'),
    // Tarifs de la grille validée. extensions_dispo ne liste que ce qui est réellement
    // vendable : si la machine est réservée ensuite, la variable le dit au lieu d'un prix.
    prix_rallonge: t ? eur(t.rallonge) : '(rallonge)',
    montant_jour: t ? eur(t.jour) : '(prix jour)',
    /* Mise en demeure J+5 (v15 etape 8). La GRILLE PRIME sur la fiche machine depuis le
     * 02/09. C'est l'inverse d'avant, et c'est une correction, pas une preference :
     * cette variable part dans une mise en demeure, donc dans un courrier opposable. Les
     * CGV art. 2.5 fixent 720 / 832 / 1279 / 1500, les huit fiches FLOTTE portent encore
     * 799 / 999 / 1399 / 1899, qui sont les PRIX DE VENTE Shopify relevés le 25/08 et
     * recopiés par fill-replacement.js, pas des valeurs contractuelles. La fiche machine
     * gagnait, donc on reclamait jusqu'a 399 EUR de plus que ce que le contrat autorise.
     * La fiche ne sert plus que de repli pour un modele absent de la grille. */
    valeur_remplacement: Rental.VALEURS_REMPLACEMENT[loc['Modèle commandé']]
      || (machine && machine['Valeur remplacement']) || '(valeur remplacement)',
    jours_retard: (() => {
      const fin = finEffective(loc);
      if (!fin || !Rental.encoreDehors(loc)) return '(jours de retard)';
      const j = Math.round((new Date(ymdLocal() + 'T12:00:00') - new Date(fin + 'T12:00:00')) / 86400000);
      return j > 0 ? j : '(jours de retard)';
    })(),
    extensions_dispo: !t || dispo === null ? '(extensions)'
      : dispo.length ? dispo.map(n => `+${n} jour${n > 1 ? 's' : ''} ${eur(t.ext[n])}`).join(', ')
      : 'aucune extension disponible',
    // location.origin : l'utilisateur regarde deja le CRM depuis la bonne adresse
    // publique, pas besoin d'une variable d'environnement cote navigateur.
    lien_signature: `${location.origin}/signature.html?loc=${loc.id}`,
    /* MAIL 9. Les lignes du bareme cochees dans l'etat des lieux retour, avec leur
     * montant. Le nom porte un accent, d'ou la regex Unicode ci-dessous : avec \w ce
     * placeholder n'etait jamais reconnu et partait tel quel chez le client. */
    liste_dommages_barème: EDL.listeDommages(edlDe(loc, 'Retour')) || '(dommages à lister)',
  };
  // \s* tolere l'espace parasite de {{date_signature }} (contrat V13), meme piege que
  // cote serveur (voir Rental.remplir). \p{L} et non \w : meme raison qu'au-dessus.
  return text.replace(/\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu, (_, k) => vars[k] ?? `{{${k}}}`);
}

/* Un champ du volet. `opts.label` renomme l'etiquette sans toucher au nom du champ
 * Airtable (maquette Gauthier du 01/09 : « Prix location » devient « Loyer initial »).
 * `opts.readonly` grise le champ mais GARDE data-lf : les valeurs calculees (loyer final,
 * jours de retard) doivent continuer a partir a l'enregistrement. */
/* Le champ a-t-il ete touche depuis le rendu du volet ? Le navigateur garde deja la
 * reponse : defaultValue pour un input, defaultSelected pour l'option ecrite avec
 * `selected`. Aucun etat a tenir a cote.
 *
 * Sert a n'enregistrer QUE ce que l'operateur a change. Avant, Enregistrer renvoyait
 * tous les champs du volet tels qu'ils etaient AFFICHES. Sur un onglet ouvert depuis un
 * moment, l'affichage est en retard sur Airtable (cache de 10 min cote serveur, et la
 * base du navigateur date du dernier chargement) : un simple Enregistrer remettait
 * alors l'Étape et les dates a leur ancienne valeur, sans rien dire a personne.
 *
 * Rien de preselectionne dans un select = le rendu ne portait pas la valeur du dossier.
 * On ne devine pas, on n'ecrit pas. */
function aChange(el) {
  if (el.tagName !== 'SELECT') return el.value !== el.defaultValue;
  const rendu = [...el.options].find(o => o.defaultSelected);
  return rendu ? el.value !== rendu.value : false;
}

function drawerField(loc, name, type = 'text', opts = {}) {
  const val = opts.value !== undefined ? opts.value : (loc[name] ?? '');
  return `<div class="field"><label>${esc(opts.label || name)}</label>
    <input type="${type}" data-lf="${esc(name)}" value="${esc(val)}"${opts.readonly ? ' readonly' : ''}${opts.placeholder ? ` placeholder="${esc(opts.placeholder)}"` : ''}></div>`;
}

/* Une ligne « Incidents : ... » ou « Entretiens : ... » de la maquette du 01/09.
 * Chaque fiche devient un lien vers son onglet. Le statut passe entre parentheses
 * plutot qu'en badge : la maquette ne montre plus de colonne de statut. */
function ligneControles(titre, liste) {
  if (!liste.length) return `<div class="r-sub">${titre} : aucun.</div>`;
  const vue = titre === 'Incidents' ? 'incidents' : 'entretien';
  return `<div class="ctrl-ligne">${titre} : ${liste.map(k => {
    const quand = fmtDate(k['Date']);
    const statut = titre === 'Incidents' ? (k['Statut incident'] || k['Statut global'] || '') : '';
    const detail = [quand, statut].filter(Boolean).join(', ');
    return `<span class="lien-fiche" data-goto="${vue}">${esc(k['Titre'] || k['Type'] || 'fiche')}${detail ? ` (${esc(detail)})` : ''}</span>`;
  }).join(' · ')}</div>`;
}

/* Met un apercu de message a la hauteur de son texte. La maquette du 01/09 montre le
 * message en entier : un textarea sans hauteur retombe sur deux lignes et coupe la phrase,
 * et l'operateur relit alors a moitie un message qu'il s'apprete a envoyer a un client.
 *
 * scrollHeight ne compte PAS les bordures, alors que height sur une boite en border-box
 * les compte : poser height = scrollHeight rognait exactement l'epaisseur des deux
 * bordures, soit 2px, et la derniere ligne restait coupee. D'ou le rattrapage par
 * offsetHeight - clientHeight, qui vaut precisement ces bordures.
 *
 * Mesure impossible tant que l'element n'est pas affiche : dans un [hidden] ou un
 * <details> ferme, scrollHeight vaut 0. Les appels se font donc apres affichage. */
function ajusteHauteur(zone) {
  if (!zone) return;
  zone.style.height = 'auto';
  const bordures = zone.offsetHeight - zone.clientHeight;
  if (!zone.scrollHeight) return; // masque : on laisse le min-height css faire le travail
  zone.style.height = `${zone.scrollHeight + bordures}px`;
}

/* Les blocs d'envoi sont ecrits en clair, un par canal, et NON generes par une fonction
 * a prefixe. C'est volontaire : test-schema.js verifie que chaque selecteur d'id du code
 * a bien un element correspondant, en lisant les id="..." litteraux. Un id construit par
 * template (id="${pref}-preview") est invisible pour ce controle, et on perd le filet qui
 * attrape les selecteurs mal tapes. Seul le CABLAGE est factorise, dans cablerEnvoi(). */

function openDrawer(locId) {
  const loc = byId('LOCATIONS', locId);
  if (!loc) return;
  const client = locClient(loc);
  const machine = locMachine(loc);
  const drawer = $('#drawer');
  const comms = DB.COMMUNICATIONS.filter(m => (m['Location'] || []).includes(loc.id));
  const controles = DB.CONTROLES.filter(k => (k['Location'] || []).includes(loc.id));
  const ext = rallonges(loc);
  /* Le selecteur ci-dessous ecrit le champ Étape ; la colonne du pipeline, elle, est
   * calculee (unite, signature, N° de suivi, dates, caution). Les deux ne coincident
   * pas toujours, et sans cette ligne l'operateur ne voit pas pourquoi. Les deux
   * valeurs passent par esc() a l'insertion, comme le reste du volet. */
  const place = Rental.placeV15(loc, DB.LOCATIONS, ymdLocal());

  drawer.innerHTML = `
    <div class="drawer-head">
      <div>
        <h2>${esc(loc['Référence'] || '')}</h2>
        <div class="r-sub">${esc(client ? client['Nom'] : '')}${client && client['Téléphone'] ? ' · ' + esc(client['Téléphone']) : ''}</div>
      </div>
      <button class="btn ghost" id="drawer-close">Fermer</button>
    </div>
    ${loc['Notes'] ? `<div class="note-flag">${esc(loc['Notes'])}</div>` : ''}
    <section>
      <h3>Machine</h3>
      <div class="field-grid">
        <div class="field"><label>Modèle</label>
          <select data-machine>
            <option value="">(non attribuée)</option>
            ${DB.FLOTTE.filter(m => m['Type'] === 'Exosquelette' && (statutCalcule(m) !== 'Vendu' || (machine && machine.id === m.id))).map(m => {
              const busy = machineBusy(m.id, loc) && !(machine && machine.id === m.id);
              /* Le libelle seul (Go 1, Ultra 2), demande de Gauthier du 02/09. Le N° serie
               * qui le precedait faisait 22 caracteres et poussait le nom de l'unite hors
               * du champ : on choisissait une machine sans voir laquelle. Le numero reste
               * lisible sur la fiche du parc, qui est sa place. */
              return `<option value="${m.id}" ${machine && machine.id === m.id ? 'selected' : ''} ${busy ? 'disabled' : ''}>${esc(m['Nom'] || '')}${busy ? ' (occupée)' : ''}</option>`;
            }).join('')}
          </select>
          <div id="machine-hint"></div>
        </div>
        <div class="field"><label>Étape</label>
          <select data-lf="Étape">${STEPS.map(s => `<option ${s === loc['Étape'] ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        </div>
      </div>
    </section>
    <section>
      <h3>Dates</h3>
      <div class="field-grid">
        ${drawerField(loc, 'Date début', 'date')}
        ${drawerField(loc, 'Date fin prévue', 'date')}
      </div>
      ${ext.length ? `<div class="r-sub" style="margin-top:10px">Rallongée par ${ext.map(r => esc(r['Référence'] || '')).join(', ')} · échéance réelle ${esc(fmtDate(finEffective(loc)) || '—')}</div>` : ''}
      ${(loc['Prolongation de'] || []).length ? `<div class="r-sub" style="margin-top:10px">Cette ligne est une rallonge de ${esc((byId('LOCATIONS', loc['Prolongation de'][0]) || {})['Référence'] || '')}</div>` : ''}
    </section>
    <section>
      <h3>Livraison</h3>
      <div class="field-grid">
        <div class="field"><label>Date de livraison</label>
          <input type="text" value="" placeholder="à créer, scan Chronopost" readonly title="Champ demandé par la maquette du 01/09. Il n'existe pas encore dans Airtable : il sera écrit par le webhook Chronopost « livré au point relais » et fera partir le compteur 72h d'accord tacite." ></div>
        ${drawerField(loc, 'Point relais')}
        ${drawerField(loc, 'Étiquette aller', 'url', { label: 'Lien étiquette aller', placeholder: 'https://... (étiquette Chronopost)' })}
        ${drawerField(loc, 'Étiquette retour', 'url', { label: 'Lien étiquette retour', placeholder: 'https://... (étiquette prépayée)' })}
        ${drawerField(loc, 'N° suivi aller')}
        ${drawerField(loc, 'N° suivi retour')}
      </div>
    </section>
    <section>
      <h3>QR Lumecav <span class="h3-note mut">envoi / retour</span></h3>
      <div class="field-grid">
        <div class="field"><label>Envoi — préparation carton</label>
          <img src="/api/edl-qr/${loc.id}/aller" alt="QR envoi" width="140" height="140">
          <input type="text" readonly value="${esc(location.origin)}/edl-public.html?loc=${esc(loc.id)}&sens=aller" onclick="this.select()"></div>
        <div class="field"><label>Retour — contrôle</label>
          <img src="/api/edl-qr/${loc.id}/retour" alt="QR retour" width="140" height="140">
          <input type="text" readonly value="${esc(location.origin)}/edl-public.html?loc=${esc(loc.id)}&sens=retour" onclick="this.select()"></div>
      </div>
      <div class="r-sub">À scanner ou transmettre à Lumecav : ouvre le questionnaire du dossier sans compte CRM.</div>
    </section>
    <section>
      <h3>Contact SAV <span class="h3-note mut">hors mails automatiques</span></h3>
      <div class="field-grid">
        <div class="field"><label>Canal</label>
          <input type="text" id="sav-canal" placeholder="téléphone, mail…"></div>
        <div class="field"><label>Horodatage</label>
          <input type="datetime-local" id="sav-horodatage"></div>
      </div>
      <div class="field"><label>Résumé</label>
        <textarea id="sav-resume" placeholder="Résumé de l'échange"></textarea></div>
      <div class="sms-actions"><button class="btn" id="sav-consigner">Consigner</button></div>
    </section>
    <section>
      <h3>Loyer &amp; caution</h3>
      <div class="field-grid">
        ${/* Bloque le 02/09 (Gauthier) : le loyer initial vient de la commande Shopify,
             le retoucher a la main desynchronise la facture du paiement encaisse.
             readonly garde data-lf, donc la valeur repart intacte a l'enregistrement. */''}
        ${drawerField(loc, 'Prix location', 'number', { label: 'Loyer initial', readonly: true })}
        ${drawerField(loc, 'Loyer final', 'number', { label: 'Loyer final (clôture)', readonly: true })}
        <div class="field"><label>Option caution</label>
          <select data-lf-bool="Option Sérénité">
            <option value="1"${loc['Option Sérénité'] ? ' selected' : ''}>Oui</option>
            <option value="0"${loc['Option Sérénité'] ? '' : ' selected'}>Non</option>
          </select></div>
        ${drawerField(loc, 'Caution', 'number', { label: 'Montant caution', readonly: true })}
        ${drawerField(loc, 'Montant Option Sérénité', 'number', { label: 'Montant option caution', readonly: true })}
      </div>
      <div class="calc" id="loyer-calc"></div>
      <div class="calc" id="caution-calc"></div>
      <div id="regul-slot"></div>
    </section>
    <section>
      <h3>SMS à envoyer</h3>
      <div class="field"><select id="sms-template"></select></div>
      <textarea class="sms-preview" id="sms-preview" placeholder="Texte du message (modifiable)"></textarea>
      <div class="cell-sub" id="sms-compteur"></div>
      <div class="sms-actions">
        <button class="btn" id="sms-copy">Copier</button>
        <button class="btn primary" id="sms-sent">Marquer envoyé</button>
      </div>
    </section>
    <section>
      <h3>Mail à envoyer</h3>
      <div class="field"><label>Modèle</label><select id="mail-template"></select></div>
      <div class="field" style="margin-top:14px"><label>Objet</label>
        <input type="text" id="mail-objet"></div>
      <textarea class="sms-preview" id="mail-preview" placeholder="Corps du mail (modifiable)"></textarea>
      <div class="cell-sub" id="mail-compteur"></div>
      <div class="sms-actions">
        <button class="btn primary" id="mail-sent">Envoyer &amp; horodater</button>
      </div>
    </section>
    <section id="comms-slot"></section>
    <section>
      <h3>Incidents &amp; entretiens liés</h3>
      ${ligneControles('Incidents', controles.filter(k => k['Type'] === 'Incident'))}
      ${ligneControles('Entretiens', controles.filter(k => k['Type'] !== 'Incident'))}
    </section>
    <details class="avance">
      <summary>Suivi détaillé, clôture et autres canaux</summary>
      <div class="field-grid">
        ${drawerField(loc, 'Date dépôt retour', 'date')}
        ${drawerField(loc, 'Date retour effective', 'date')}
        <div class="field"><label>Caution remboursée</label>
          <select data-lf="Caution remboursée">
            <option value=""></option>
            ${['Oui', 'Non', 'Partielle'].map(o => `<option ${o === loc['Caution remboursée'] ? 'selected' : ''}>${o}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Issue</label>
          <select data-lf="Issue">
            <option value=""></option>
            ${ISSUES.map(o => `<option ${o === loc['Issue'] ? 'selected' : ''}>${esc(o)}</option>`).join('')}
          </select></div>
        ${drawerField(loc, 'Montant rachat', 'number')}
      </div>
      <div id="rachat-action"></div>
      <div class="field"><label>Notes</label>
        <textarea data-lf="Notes">${esc(loc['Notes'] || '')}</textarea></div>
      <div class="drawer-actions">
        ${loc['Étape'] === '3. Préparation' ? `<button class="btn" id="btn-expedier">Confirmer l'expédition</button>` : ''}
        ${loc['Étape'] === '4. Expédié' ? `<button class="btn" id="btn-reception">Confirmer la réception</button>` : ''}
        ${['5. En location', '6. Rappel J-24h envoyé'].includes(loc['Étape']) ? `<button class="btn" id="btn-depot">Confirmer le dépôt retour</button>` : ''}
        ${loc['Étape'] === '7. Retour déposé' ? `<button class="btn" id="btn-recu">Retour reçu à Lumecav</button>` : ''}
        ${loc['Étape'] === '8. Retour reçu / contrôle' ? `<button class="btn" id="btn-cloturer">Clôturer, bon état</button>` : ''}
        ${loc['Étape'] === '3. Préparation' ? `<button class="btn" id="btn-edl-aller">${esc(libelleEdl(loc, 'Aller', 'Préparation du carton'))}</button>` : ''}
        ${loc['Étape'] === '8. Retour reçu / contrôle' ? `<button class="btn" id="btn-edl-retour">${esc(libelleEdl(loc, 'Retour', 'État des lieux retour'))}</button>` : ''}
      </div>
      <section>
        <h3>Placer dans une colonne <span class="h3-note mut">outil de test</span></h3>
        <div class="field-grid">
          <div class="field"><label>Colonne visée</label>
            <select id="forcer-colonne">${COLONNES_TEST.map(c =>
              `<option ${c === place.colonne ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        </div>
        <div class="sms-actions"><button class="btn" id="forcer-placer">Placer le dossier ici</button></div>
      </section>
      <section id="journal-slot"></section>
    </details>
    <div class="drawer-save"><button class="btn primary" id="save-loc">Enregistrer</button></div>`;

  // Chronologie retiree du volet le 11/09 (Gauthier : doublon de Communications).
  // remplirChrono/chronologie restent en place, testes ailleurs (test-timeline.js).
  remplirJournal($('#journal-slot'), loc, client);
  remplirComms($('#comms-slot'), comms);
  remplirRegul($('#regul-slot'), loc);

  // Compteur SMS : seul ce canal est segmente et facture au segment. Email et WhatsApp
  // n'ont pas de limite comparable, afficher un compteur la-bas serait du bruit.
  /* Cablage d'un bloc d'envoi. Un bloc = un canal, il n'y a plus de select « Canal »
   * dans le volet (maquette du 01/09). `canalDe()` existe pour le bloc « Autre », le seul
   * qui garde un choix, entre WhatsApp et Appel. */
  const cablerEnvoi = (pref, canalDe) => {
    const sel = $(`#${pref}-template`), zone = $(`#${pref}-preview`);
    if (!sel || !zone) return;
    const objet = $(`#${pref}-objet`);

    // Compteur GSM : seul le SMS est segmente et facture au segment. Ailleurs il mentirait.
    const majCompteur = () => {
      const box = $(`#${pref}-compteur`);
      if (!box) return;
      if (canalDe() !== 'SMS') { box.textContent = ''; return; }
      const g = gsmInfo(zone.value);
      const base = `${g.longueur} caractères · ${g.encodage} · ${g.segments} segment${g.segments > 1 ? 's' : ''}`;
      box.textContent = g.hors.length
        ? `${base} — hors GSM : ${g.hors.join(' ')} (ces caractères font tomber le SMS à 70 par segment)`
        : `${base}${g.segments > 1 ? ` — ${g.restant} caractères avant le segment suivant` : ''}`;
      box.style.color = g.segments > 1 ? 'var(--alert, #a5382a)' : '';
    };

    const autoGrow = () => ajusteHauteur(zone);

    const updatePreview = () => {
      const t = byId('MODELES', sel.value);
      if (t) zone.value = fillTemplate(t['Texte'] || '', loc);
      // L'objet vient du champ Objet, pas du nom du modele : le client recevrait sinon
      // « Email 5 - Rappel fin de location » au lieu de « Votre location se termine demain ».
      // Il passe par fillTemplate car les objets portent des variables ({{modele}}).
      if (t && objet && !objet.value) objet.value = fillTemplate(t['Objet'] || t['Nom'] || '', loc);
      majCompteur();
      autoGrow();
    };

    const fillTemplates = () => {
      const canal = canalDe();
      /* Tri par numero, demande de Gauthier du 02/09. Airtable rend les fiches dans
       * l'ordre de creation, donc la liste sortait « SMS 3, SMS 6, SMS 6bis, SMS 1 ... »
       * et il fallait la lire en entier pour trouver le bon. */
      const list = DB.MODELES.filter(t => t['Canal'] === canal)
        .sort((a, b) => cmpOrdreModele(a['Nom'], b['Nom']));
      sel.replaceChildren(...(list.length
        ? list.map(t => el('option', { value: t.id, text: t['Nom'] || '' }))
        : [el('option', { value: '', text: `(aucun modèle ${canal} dans Airtable)` })]));
      /* Preselection sur l'etape reelle du dossier : c'est presque toujours le message
       * que l'operateur veut, et un mauvais modele preselectionne se voit tout de suite
       * dans l'apercu. Sans correspondance, on laisse le premier de la liste. */
      const attendu = modelePourEtape(loc, canal, list);
      if (attendu) sel.value = attendu.id;
      if (objet) objet.value = '';
      updatePreview();
    };

    /* On vide l'objet AVANT de recalculer : updatePreview ne remplit l'objet que s'il
     * est vide, pour ne pas ecraser une reformulation ecrite a la main. Sans ce vidage,
     * changer de modele laissait l'ancien objet en place et on envoyait le MAIL 1 sous
     * l'objet du MAIL 4. Signale par Gauthier le 02/09, capture a l'appui. */
    sel.addEventListener('change', () => { if (objet) objet.value = ''; updatePreview(); });
    // Le texte est modifiable a la main : le compteur doit suivre la frappe, pas seulement
    // le choix du modele, sinon il ment des la premiere correction.
    zone.addEventListener('input', () => { majCompteur(); autoGrow(); });
    fillTemplates();
    return fillTemplates;
  };

  cablerEnvoi('sms', () => 'SMS');
  cablerEnvoi('mail', () => 'Email');

  /* Contact SAV (pop-up client 11/09) : saisie libre, hors mails automatiques,
   * remplace le bloc « Autre canal » (WhatsApp/Appel par modele) retire le meme jour.
   * Une ligne COMMUNICATIONS suffit, meme mecanique que le journal d'actions. */
  const btnSav = $('#sav-consigner');
  if (btnSav) btnSav.addEventListener('click', async () => {
    const canal = $('#sav-canal').value.trim();
    const resume = $('#sav-resume').value.trim();
    if (!canal || !resume) { toast('Renseigne le canal et le résumé.'); return; }
    const horo = $('#sav-horodatage').value;
    btnSav.disabled = true;
    try {
      await createRecord('COMMUNICATIONS', {
        'Titre': `Contact SAV - ${canal}`,
        'Canal': canal,
        'Statut': 'Fait',
        'Date': horo ? new Date(horo).toISOString() : new Date().toISOString(),
        'Contenu': resume,
        'Location': [loc.id],
        'Client': client ? [client.id] : [],
      });
      toast('Contact SAV consigné.');
      openDrawer(loc.id);
    } catch (e) { btnSav.disabled = false; toast(`Erreur : ${e.message}`); }
  });

  const hintEl = $('#machine-hint');
  if (hintEl && !machine) {
    const sug = suggestMachine(loc);
    if (sug) {
      hintEl.innerHTML = `<button type="button" class="btn" id="use-sug">Suggestion : ${esc(sug['Nom'])}</button>`;
      $('#use-sug').addEventListener('click', () => { $('[data-machine]', drawer).value = sug.id; });
    } else if (loc['Date début']) {
      hintEl.innerHTML = `<span class="hint-alert">Alerte : aucune ${esc(loc['Modèle commandé'] || 'machine')} libre sur ces dates</span>`;
    }
  }

  /* Loyer final : calcule, plus saisi. Le bouton « Calculer » a disparu avec la maquette
   * du 01/09, donc la valeur se pose ici a l'ouverture et part a l'enregistrement.
   * Hors grille tarifaire on ne pose rien : ecrire un total faux serait pire que vide. */
  const lf = loyerFinal(loc);
  const jourTarif = (TARIFS[loc['Modèle commandé']] || {}).jour;
  const champLF = $$('[data-lf]', drawer).find(x => x.dataset.lf === 'Loyer final');
  if (champLF && lf.tarifConnu) champLF.value = lf.total;
  $('#loyer-calc').textContent = lf.tarifConnu
    ? `${eur(lf.base)} loyer initial + ${eur(lf.ext)} extensions + ${lf.jr} jour(s) de retard × ${eur(jourTarif)} = ${eur(lf.total)}`
    : `Modèle « ${loc['Modèle commandé'] || 'non renseigné'} » hors grille : le retard ne peut pas être chiffré.`;

  /* Caution : la valeur vient de Shopify avec la commande, le CRM ne la recalcule pas.
   * On compare seulement a la grille des CGV de septembre 2026 et on signale l'ecart.
   * Ecraser effacerait ce qui a reellement ete debite au client. */
  const cAttendue = Rental.cautionAttendue(loc);
  const cReelle = Number(loc['Caution']);
  const boxC = $('#caution-calc');
  if (cAttendue === null) {
    boxC.textContent = `Modèle hors grille : montant de caution non vérifiable.`;
  } else if (!loc['Caution']) {
    boxC.textContent = `Attendu ${eur(cAttendue)} (CGV art. 2.3, caution ${loc['Option Sérénité'] ? 'réduite' : 'pleine'}). Rien reçu de Shopify.`;
  } else if (cReelle !== cAttendue) {
    boxC.textContent = `Écart : ${eur(cReelle)} débité, ${eur(cAttendue)} attendu par les CGV art. 2.3. Vérifier la commande, ne pas corriger à l'aveugle.`;
    boxC.classList.add('hint-alert');
  } else {
    boxC.textContent = `${eur(cReelle)} conforme aux CGV art. 2.3 (caution ${loc['Option Sérénité'] ? 'réduite' : 'pleine'}).`;
  }

  // Rachat : la machine quitte le parc, sinon elle resterait proposée aux locations suivantes.
  // Plus de bouton depuis le 23/08 : le statut parc est calcule, et statutCalcule() renvoie
  // deja Vendu des que Issue vaut "Rachat par le client". Ecrire FLOTTE.Statut a la main
  // n'aurait plus aucun effet a l'ecran, le bouton aurait menti. Il suffit d'enregistrer.
  const issueSel = $('[data-lf="Issue"]', drawer);
  const rachatBox = $('#rachat-action');
  const syncRachat = () => {
    rachatBox.replaceChildren();
    if (issueSel.value !== 'Rachat par le client') return;
    if (!machine) {
      rachatBox.append(el('span', { class: 'hint-alert', text: 'Aucune machine attribuée : impossible de la sortir du parc.' }));
      return;
    }
    if (statutCalcule(machine) === 'Vendu') {
      rachatBox.append(el('span', { class: 'r-sub', text: `${machine['Nom']} est déjà sortie du parc.` }));
      return;
    }
    rachatBox.append(el('span', { class: 'r-sub', text: `À l'enregistrement, ${machine['Nom']} sortira du parc et ne sera plus proposée.` }));
  };
  issueSel.addEventListener('change', syncRachat);
  syncRachat();

  /* Les boutons d'etape du V11 (ligne Déclencheur du xlsx). Un clic a un moment physique
   * remplace le choix d'une etape dans une liste, et chaque clic se journalise (regle 2).
   * Réception, dépôt et arrivée seront un jour déclenchés par Chronopost : le bouton
   * fait le MEME geste en attendant le webhook, la donnée écrite est identique.
   * Le remboursement de caution et la facture restent hors du bouton de clôture :
   * ecriture Shopify et generation de document, tous deux non construits et verrouilles. */
  const actionEtape = (btn, message, patch, titre, contenu) => {
    if (!btn) return;
    btn.addEventListener('click', async () => {
      if (!confirm(message)) return;
      btn.disabled = true;
      try {
        await patchRecord('LOCATIONS', loc.id, patch);
        await createRecord('COMMUNICATIONS', {
          'Titre': titre, 'Canal': 'Action', 'Statut': 'Fait',
          'Date': new Date().toISOString(), 'Contenu': contenu,
          'Location': [loc.id], 'Client': client ? [client.id] : [],
        });
        toast(titre + '.');
        renderAll(); openDrawer(loc.id);
      } catch (e) { btn.disabled = false; toast(`Erreur : ${e.message}`); }
    });
  };

  actionEtape($('#btn-reception'), 'Colis récupéré par le client au point relais ? La location passe à « 5. En location ».',
    { 'Étape': '5. En location' },
    'Réception confirmée', 'Bouton « Confirmer la réception » (V11 étape 5) — geste manuel en attendant le webhook Chronopost');
  actionEtape($('#btn-depot'), 'Colis déposé au point relais par le client ? La date de dépôt est posée à aujourd\'hui et le compteur de retard s\'arrête.',
    { 'Étape': '7. Retour déposé', 'Date dépôt retour': new Date().toISOString().slice(0, 10) },
    'Dépôt retour confirmé', 'Bouton « Confirmer le dépôt retour » (V11 étape 7) — geste manuel en attendant le webhook Chronopost');
  actionEtape($('#btn-recu'), 'Colis arrivé à Lumecav ? La date de retour effective est posée à aujourd\'hui, le contrôle peut commencer.',
    { 'Étape': '8. Retour reçu / contrôle', 'Date retour effective': new Date().toISOString().slice(0, 10) },
    'Retour reçu à Lumecav', 'Bouton « Retour reçu » (V11 étape 8) — geste manuel en attendant la notification Chronopost');

  const btnExp = $('#btn-expedier');
  if (btnExp) btnExp.addEventListener('click', async () => {
    if (!confirm('Carton scellé et photo prise ? La location passe à « 4. Expédié » et la date d\'envoi est posée à aujourd\'hui.')) return;
    btnExp.disabled = true;
    try {
      await patchRecord('LOCATIONS', loc.id, {
        'Étape': '4. Expédié',
        'Date envoi colis': new Date().toISOString().slice(0, 10),
      });
      await createRecord('COMMUNICATIONS', {
        'Titre': 'Expédition confirmée', 'Canal': 'Action', 'Statut': 'Fait',
        'Date': new Date().toISOString(),
        'Contenu': 'Bouton « Confirmer l\'expédition » (V11 étape 4) : carton scellé, photo prise',
        'Location': [loc.id], 'Client': client ? [client.id] : [],
      });
      toast('Expédition confirmée.');
      renderAll(); openDrawer(loc.id);
    } catch (e) { btnExp.disabled = false; toast(`Erreur : ${e.message}`); }
  });

  const btnEdlAller = $('#btn-edl-aller');
  if (btnEdlAller) btnEdlAller.addEventListener('click', () => ouvrirEdl(loc, 'aller'));
  const btnEdlRetour = $('#btn-edl-retour');
  if (btnEdlRetour) btnEdlRetour.addEventListener('click', () => ouvrirEdl(loc, 'retour'));

  const btnClo = $('#btn-cloturer');
  if (btnClo) btnClo.addEventListener('click', async () => {
    if (!confirm('Contrôle validé, bon état ? La location passe à « 9. Clôturée », le loyer final est figé et la séquence de clôture est mise en file. Rien ne part tant que l\'envoi n\'est pas activé.')) return;
    btnClo.disabled = true;
    try {
      const patch = { 'Étape': '9. Clôturée' };
      if (lf.tarifConnu) patch['Loyer final'] = lf.total;
      await patchRecord('LOCATIONS', loc.id, patch);
      /* Sequence de cloture V11 (mails 5.1 et 5.4). Les modeles actuels correspondants
       * sont Email 7 et Email 9 ; la facture (5.2) et la confirmation de remboursement
       * (5.3) n'existent pas encore, elles rejoindront la file quand elles existeront. */
      for (const nom of ['Email 7 - OK + retour caution 7j', 'Email 10 - Avis, prévu']) {
        const t = DB.MODELES.find(m => m['Nom'] === nom);
        if (!t) continue;
        await createRecord('COMMUNICATIONS', {
          'Titre': fillTemplate(t['Objet'] || t['Nom'] || '', loc),
          // Le Titre est l'objet du mail, pas le nom du modele : sans ce champ l'envoi
          // ne saurait pas quelles pieces jointes accompagnent ce message.
          'Modèle': t['Nom'] || '',
          'Canal': 'Email', 'Statut': 'À envoyer', 'Date': new Date().toISOString(),
          'Contenu': fillTemplate(t['Texte'] || '', loc),
          'Location': [loc.id], 'Client': client ? [client.id] : [],
        });
      }
      await createRecord('COMMUNICATIONS', {
        'Titre': 'Clôture bon état', 'Canal': 'Action', 'Statut': 'Fait',
        'Date': new Date().toISOString(),
        'Contenu': 'Bouton « Clôturer, bon état » (V11 étape 9) : loyer final figé, séquence de clôture mise en file',
        'Location': [loc.id], 'Client': client ? [client.id] : [],
      });
      toast('Location clôturée, messages de clôture mis en file.');
      renderAll(); openDrawer(loc.id);
    } catch (e) { btnClo.disabled = false; toast(`Erreur : ${e.message}`); }
  });

  $('#sms-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#sms-preview').value); toast('Texte copié.'); }
    catch { toast('Copie impossible, sélectionne le texte à la main.'); }
  });

  /* Enregistre une ligne COMMUNICATIONS, et pour « Envoyer & horodater » l'envoie dans la
   * foulee. L'envoi passe par /api/envoi, jamais en direct : c'est le seul chemin qui
   * respecte ENVOI_ACTIF, la configuration du canal, la redirection de test et le garde-fou
   * anti double-envoi. La ligne est donc creee « À envoyer » puis c'est le serveur qui la
   * bascule en « Envoyé » avec SON horodatage, celui de l'envoi reel et pas celui du clic.
   * Si l'envoi est refuse (canal coupe, adresse manquante), la ligne reste en file et
   * garde son bouton « Envoyer maintenant » : rien n'est perdu, rien n'est ecrit en trop. */
  const saveComm = async (pref, canal, statut, envoiDirect) => {
    const t = byId('MODELES', $(`#${pref}-template`).value);
    const texte = $(`#${pref}-preview`).value.trim();
    if (!texte) { toast('Le message est vide : choisis un modèle ou écris le texte.'); return; }
    const champObjet = $(`#${pref}-objet`);
    const objet = champObjet ? champObjet.value.trim() : '';
    try {
      const rec = await createRecord('COMMUNICATIONS', {
        'Titre': objet || `${t ? t['Nom'] : canal} - ${loc['Référence'] || ''}`,
        // Vide si l'operateur a ecrit le texte a la main sans partir d'un modele : dans
        // ce cas il n'y a pas de piece jointe attendue, et c'est la bonne reponse.
        'Modèle': t ? (t['Nom'] || '') : '',
        'Canal': canal,
        'Statut': envoiDirect ? 'À envoyer' : statut,
        'Date': new Date().toISOString(),
        'Contenu': texte,
        'Location': [loc.id],
        'Client': client ? [client.id] : [],
      });
      if (envoiDirect) {
        try {
          const r = await api(`/api/envoi/${rec.id}`, { method: 'POST' });
          // 207 : le message est parti chez le client mais Airtable n'a pas suivi. On le dit
          // tel quel, sinon quelqu'un renverra un message deja recu.
          if (r.traceEcrite === false) toast(r.error);
          else toast(r.test
            ? `TEST — redirigé vers l'adresse de test, pas envoyé à ${r.destinataire}.`
            : `Envoyé en ${r.canal} à ${r.destinataire}.`);
        } catch (e) {
          // Rien n'est parti : la ligne reste en file et son bouton la reprendra.
          toast(`Mis en file, non envoyé : ${e.message}`);
        }
        await load();
      } else {
        toast(statut === 'Envoyé' ? 'Message enregistré comme envoyé.' : 'Message mis en file.');
      }
      openDrawer(loc.id);
    } catch (e) { toast(`Erreur : ${e.message}`); }
  };
  $('#sms-sent').addEventListener('click', () => saveComm('sms', 'SMS', 'Envoyé'));
  $('#mail-sent').addEventListener('click', () => saveComm('mail', 'Email', 'Envoyé', true));


  // Les fiches incident et entretien renvoient vers leur onglet.
  $$('.lien-fiche', drawer).forEach(a => a.addEventListener('click', () => {
    closeDrawer(); showView(a.dataset.goto);
  }));


  $('#save-loc').addEventListener('click', async () => {
    const fields = {};
    $$('[data-lf]', drawer).forEach(el => {
      // readOnly = valeur calculee (loyer final, caution) : elle est recrite a chaque
      // enregistrement pour ne pas se perimer, c'est son role.
      if (!el.readOnly && !aChange(el)) return;
      fields[el.dataset.lf] = el.value === '' ? null : el.value;
    });
    $$('[data-lf-bool]', drawer).forEach(x => {
      if (aChange(x)) fields[x.dataset.lfBool] = x.value === '1';
    });
    // valeur calculee : on la recrit a chaque enregistrement pour qu'elle ne se perime pas
    const jr = joursRetard(loc);
    if (jr !== null) fields['Jours de retard'] = jr;
    const mSel = $('[data-machine]', drawer);
    fields['Machine envoyée'] = mSel.value ? [mSel.value] : [];
    try {
      await patchRecord('LOCATIONS', loc.id, fields);
      toast('Location enregistrée.');
      renderAll();
      openDrawer(loc.id);
    } catch (e) { toast(`Erreur : ${e.message}`); }
  });

  /* Outil de test demande par Gauthier le 08/09 : derouler le process de bout en bout
   * sans attendre qu'un vrai colis bouge. Il ECRASE de vrais champs, donc il enumere ce
   * qu'il va ecrire et fait confirmer, plutot que d'agir sur un simple clic.
   *
   * Le message final relit la colonne obtenue au lieu de l'annoncer : une rallonge dont
   * la date de fin depasse celle qu'on vient de poser garderait le dossier ailleurs, et
   * l'operateur doit le voir tout de suite, pas le decouvrir en cherchant sa carte. */
  $('#forcer-placer').addEventListener('click', async () => {
    const cible = $('#forcer-colonne').value;
    const patch = Rental.patchPourColonne(cible, loc, ymdLocal());
    if (patch.manque) { toast(`Impossible : ${patch.manque}`); return; }

    const lisible = (v) => (v === null ? '(vidé)' : Array.isArray(v) ? '(aucune)' : String(v));
    const resume = Object.entries(patch).map(([k, v]) => `  ${k} = ${lisible(v)}`).join('\n');
    if (!confirm(`Placer « ${loc['Référence'] || ''} » dans « ${cible} » va écrire :\n\n${resume}\n\nCes champs seront écrasés. Continuer ?`)) return;

    try {
      await patchRecord('LOCATIONS', loc.id, patch);
      const obtenue = Rental.placeV15(loc, DB.LOCATIONS, ymdLocal());
      toast(obtenue.colonne === cible
        ? `Dossier placé dans « ${cible} ».`
        : `Écrit, mais le dossier est dans « ${obtenue.colonne} » (${obtenue.raison}).`);
      renderAll();
      openDrawer(loc.id);
    } catch (e) { toast(`Erreur : ${e.message}`); }
  });

  $('#drawer-close').addEventListener('click', closeDrawer);
  $('#drawer-backdrop').hidden = false;
  drawer.hidden = false;

  /* Hauteur des apercus, mesuree APRES l'affichage. Le passage sur toggle rattrape le
   * bloc « Autre canal », replie au depart donc non mesurable a l'ouverture. */
  const ajusterApercus = () => $$('.sms-preview', drawer).forEach(ajusteHauteur);
  ajusterApercus();
  const avance = $('details.avance', drawer);
  if (avance) avance.addEventListener('toggle', ajusterApercus);

  drawer.focus();
}

function closeDrawer() { $('#drawer').hidden = true; $('#drawer-backdrop').hidden = true; }

/* Ce qui reste a regulariser, et par quel chemin. Affichage seul : aucun bouton ne
 * declenche quoi que ce soit chez Shopify tant que l'app n'a pas le scope write_orders,
 * et l'ordre des etapes est celui de Lukas, lien de paiement d'abord.
 *
 * Le decouvert au-dessus de la caution est la seule ligne vraiment importante ici : c'est
 * le montant pour lequel il n'existe aucun recours si le client ne paie pas. Il doit se
 * lire avant qu'on en arrive la, pas apres. */
function remplirRegul(slot, loc) {
  if (!slot) return;
  const p = Rental.planRecuperation(loc, DB.LOCATIONS);
  if (!p.montant) { slot.replaceChildren(); return; }

  slot.replaceChildren(el('div', { class: 'regul' + (p.decouvert > 0 ? ' danger' : '') },
    el('strong', { text: `Reste à régulariser : ${p.montant} €` }),
    !p.fiable ? el('div', { class: 'regul-warn', text: 'Modèle hors grille tarifaire : le montant est sous-évalué.' }) : null,
    p.etapes.map(e => el('div', { class: 'regul-etape' },
      el('span', { class: 'badge', text: String(e.ordre) }),
      el('span', { text: e.libelle }))),
    el('div', { class: 'regul-note', text: p.note })));
}

/* Etat de l'adaptateur d'envoi, demande une seule fois et garde. Il ne change pas en
 * cours de session : il depend de .env, qui demande un redemarrage du serveur. */
let etatEnvoi = null;
async function chargerEtatEnvoi() {
  if (etatEnvoi) return etatEnvoi;
  try { etatEnvoi = await api('/api/envoi/etat'); }
  catch (e) { etatEnvoi = { actif: false, canaux: {}, erreur: e.message }; }
  return etatEnvoi;
}

/* Liste des communications d'une location, avec le bouton d'envoi reel.
 *
 * Le bouton n'apparait QUE sur un message en « À envoyer », et il reste desactive tant
 * que l'adaptateur est coupe. C'est voulu : l'envoi vers un client attend l'accord de
 * Saad, et un bouton grise qui dit pourquoi vaut mieux qu'un bouton absent, sinon
 * personne ne sait que la machinerie existe.
 */
function remplirComms(slot, comms) {
  if (!slot) return;
  const tries = comms.slice().sort((a, b) => String(b['Date'] || '').localeCompare(String(a['Date'] || '')));

  const ligne = (m) => {
    const enFile = m['Statut'] === 'À envoyer';
    const bouton = enFile ? el('button', { class: 'btn', text: 'Envoyer maintenant' }) : null;
    if (bouton) {
      const canalOk = etatEnvoi && etatEnvoi.canaux && etatEnvoi.canaux[m['Canal']] === 'pret';
      if (!canalOk) {
        bouton.disabled = true;
        bouton.title = etatEnvoi && etatEnvoi.canaux
          ? `${m['Canal']} : ${etatEnvoi.canaux[m['Canal']] || 'canal inconnu'}`
          : "envoi coupé";
      }
      bouton.addEventListener('click', async () => {
        bouton.disabled = true;
        try {
          const r = await api(`/api/envoi/${m.id}`, { method: 'POST' });
          // 207 : le message est parti mais Airtable n'a pas pu etre mis a jour. Le bouton
          // RESTE desactive et le message reste affiche « À envoyer ». Reactiver ici ferait
          // renvoyer le message a un client qui l'a deja recu.
          if (r.traceEcrite === false) { toast(r.error); return; }
          // Le mode test redirige le reseau vers nous, mais r.destinataire reste le VRAI
          // client (calcule avant la redirection, pour la tracabilite). Sans ce message
          // explicite, le toast dirait « envoye a +33[vrai client] » alors que rien n'est
          // parti la-bas : de quoi faire douter a raison que la redirection marche.
          toast(r.test
            ? `TEST — redirigé vers l'adresse de test, pas envoyé à ${r.destinataire}.`
            : `Envoyé en ${r.canal} à ${r.destinataire}.`);
          await load();
          openDrawer((m['Location'] || [])[0]);
        } catch (e) {
          // Ici l'envoi a echoue, rien n'est parti : on peut reessayer sans risque.
          bouton.disabled = false;
          toast(`Non envoyé : ${e.message}`);
        }
      });
    }
    /* Maquette du 01/09 : une ligne par message, pastille de canal a gauche, titre au
     * milieu, horodatage a droite. Le corps du message passe dans un <details> : la
     * maquette ne le montre plus, mais Lukas avait demande le 25/08 « the exact content
     * of each message accessible in one click ». Les deux tiennent. */
    const CANAL_CLASSE = { SMS: 'c-sms', Email: 'c-mail', WhatsApp: 'c-wa', Appel: 'c-appel' };
    const entete = [
      el('span', { class: 'badge ' + (CANAL_CLASSE[m['Canal']] || ''), text: m['Canal'] || '' }),
      el('span', { class: 'c-titre', text: m['Titre'] || '' }),
      el('span', { class: 'c-quand', text: dtCourt(m['Date']) || '' }),
      // La file d'envoi tient sur sa propre ligne. Sur la meme ligne que le titre, le
      // statut et le bouton mangeaient toute la largeur et le titre finissait en « W… ».
      enFile ? el('span', { class: 'comm-file' },
        el('span', { class: 'badge bplan', text: 'à envoyer' }), bouton) : null,
    ].filter(Boolean);
    const corps = m['Contenu'] || '';
    if (!corps) return el('div', { class: 'comm-row' }, entete);
    return el('details', { class: 'comm-row comm-pliable' },
      el('summary', {}, entete),
      el('div', { class: 'comm-corps', text: corps }));
  };

  // replaceChildren() n'accepte que des noeuds : un tableau le fait lever, et un null y
  // devient le texte « null ». el() aplatit et filtre, replaceChildren non. D'ou le
  // filtrage explicite ici, et partout ailleurs dans ce fichier.
  const rendu = () => slot.replaceChildren(...[
    el('h3', {}, el('span', { text: 'Communications ' }),
      el('span', { class: 'h3-note mut', text: '· horodatage à l\'envoi' })),
    etatEnvoi && !etatEnvoi.actif && tries.some(m => m['Statut'] === 'À envoyer')
      ? el('div', { class: 'r-sub', text: "Envoi coupé : les messages restent en file jusqu'à activation." })
      : null,
    ...(tries.length ? tries.map(ligne) : [el('div', { class: 'r-sub', text: "Aucune pour l'instant." })]),
  ].filter(Boolean));

  rendu();
  // L'etat arrive apres coup : on redessine plutot que de bloquer l'ouverture du panneau.
  chargerEtatEnvoi().then(rendu);
}

/* Chronologie du panneau location. Construite en DOM : elle affiche des titres de messages
 * et des descriptions d'incidents, c'est-a-dire du texte saisi a la main.
 *
 * Elle ne montre pas que le passe. Un jalon a venir reste affiche, grise, parce que « la
 * fin est prevue dans deux jours » est justement ce qu'on veut voir en ouvrant le dossier.
 * La separation entre les deux est la ligne « aujourd'hui ». */
const CHRONO_PUCE = { jalon: '', message: 'Message', incident: 'Incident', controle: 'Contrôle', rallonge: 'Rallonge', action: 'Action' };

/* La ligne d'un evenement. Si l'evenement porte un contenu (le corps du message), la
 * ligne devient un <details> natif : le texte exact est a un clic, sans autre JS.
 * Demande de Lukas du 25/08 : « the exact content of each message accessible in one click ». */
function ligneChrono(e, classes) {
  const entete = [
    el('span', { class: 'chrono-date', text: dateEv(e.iso) }),
    el('span', { class: 'chrono-label', text: e.label }),
    e.detail ? el('span', { class: 'chrono-detail', text: e.detail }) : null,
    CHRONO_PUCE[e.type] ? el('span', { class: 'badge' + badgeStatut(e), text: CHRONO_PUCE[e.type] }) : null,
  ];
  if (!e.contenu) return el('div', { class: 'chrono-ev' + classes }, entete);
  return el('details', { class: 'chrono-ev chrono-pliable' + classes },
    el('summary', {}, entete),
    el('div', { class: 'chrono-contenu', text: e.contenu }));
}

// La couleur suit le statut : en attente (orange), parti (vert), geste fait (bleu).
function badgeStatut(e) {
  if (e.type === 'incident') return ' b-incident';
  if (e.statut === 'À envoyer') return ' b-attente';
  if (e.statut === 'Envoyé') return ' b-ok';
  if (e.type === 'action') return ' b-fait';
  return '';
}

/* Journal d'actions : consigner un geste d'operateur (etiquette creee, carton prepare...)
 * avec qui l'a fait. Regle 2 du pipeline V11. Chaque geste devient une ligne
 * COMMUNICATIONS Canal=Action Statut=Fait : la chronologie et la carte pipeline le
 * montrent sans autre travail, comme n'importe quel message. */
const ACTIONS_JOURNAL = ['Étiquette créée', 'Carton préparé', 'Colis remis au transporteur',
  'Colis reçu en retour', 'Contrôle retour fait', 'Autre'];
const OPERATEURS = ['Lucho', 'Benoit', 'Clémente', 'Jay', 'Lukasz', 'Saad'];

/* Trois actions du journal font aussi bouger le dossier, pas seulement le journal
 * (Gauthier, pop-up client 11/09, section 3 « cas réels ») : avant ce correctif,
 * consigner « Colis remis au transporteur » ou « Contrôle retour fait » ecrivait
 * une ligne COMMUNICATIONS mais ne touchait aucun champ LOCATIONS, donc la colonne
 * du pipeline (calculee depuis Étape/dates/N° de suivi/caution) ne bougeait jamais
 * — le dossier #1019 en est l'exemple reel. Chaque entree ci-dessous ecrit EXACTEMENT
 * le meme patch que le bouton d'etape equivalent (voir actionEtape plus haut), pour
 * garder un seul endroit qui decide ce qu'une etape signifie.
 * La sequence de cloture (mails, loyer final figé) reste reservee au bouton
 * « Clôturer, bon état » : consigner ici avance seulement l'étape.
 * « Carton préparé » et « Autre » restent des notes pures, rien ne les lit ailleurs. */
const PATCH_JOURNAL = {
  'Colis remis au transporteur': () => ({ 'Étape': '4. Expédié', 'Date envoi colis': new Date().toISOString().slice(0, 10) }),
  'Colis reçu en retour': () => ({ 'Étape': '8. Retour reçu / contrôle', 'Date retour effective': new Date().toISOString().slice(0, 10) }),
  'Contrôle retour fait': () => ({ 'Étape': '9. Clôturée' }),
};

function remplirJournal(slot, loc, client) {
  if (!slot) return;
  const selAction = el('select', {}, ACTIONS_JOURNAL.map(a => el('option', { text: a })));
  const libre = el('input', { type: 'text', placeholder: 'Précision (obligatoire si « Autre »)' });
  // « Étiquette créée » n'a pas de patch automatique : un numero de suivi est une
  // valeur, pas un booleen. Le champ n'apparait que pour cette action.
  const suivi = el('input', { type: 'text', placeholder: 'N° de suivi aller', hidden: true });
  const par = el('input', { type: 'text', list: 'journal-operateurs', placeholder: 'Qui' });
  const dl = el('datalist', { id: 'journal-operateurs' }, OPERATEURS.map(o => el('option', { value: o })));
  const btn = el('button', { class: 'btn', text: 'Consigner' });

  selAction.addEventListener('change', () => { suivi.hidden = selAction.value !== 'Étiquette créée'; });

  btn.addEventListener('click', async () => {
    const type = selAction.value;
    const precision = libre.value.trim();
    if (type === 'Autre' && !precision) { toast('Décris l action avant de consigner.'); return; }
    if (!par.value.trim()) { toast('Indique qui a fait l action.'); return; }
    btn.disabled = true;
    try {
      await createRecord('COMMUNICATIONS', {
        'Titre': type === 'Autre' ? precision : type,
        'Canal': 'Action',
        'Statut': 'Fait',
        'Date': new Date().toISOString(),
        'Contenu': type === 'Autre' ? '' : precision,
        'Par': par.value.trim(),
        'Location': [loc.id],
        'Client': client ? [client.id] : [],
      });
      let patch = PATCH_JOURNAL[type] ? PATCH_JOURNAL[type]() : null;
      if (type === 'Étiquette créée' && suivi.value.trim()) patch = { 'N° suivi aller': suivi.value.trim() };
      if (patch) await patchRecord('LOCATIONS', loc.id, patch);
      toast('Action consignée.');
      if (patch) renderAll();
      openDrawer(loc.id);
    } catch (e) { btn.disabled = false; toast(`Erreur : ${e.message}`); }
  });

  slot.replaceChildren(...[
    el('h3', { text: "Journal d'actions" }),
    el('div', { class: 'journal-form' }, selAction, libre, suivi, par, dl, btn),
  ]);
}

function remplirChrono(slot, loc) {
  if (!slot) return;
  const ev = chronologie(loc);
  const attente = enAttente(loc);
  const now = new Date();

  const liste = el('div', { class: 'chrono' });
  let separateurPose = false;
  for (const e of ev) {
    const futur = Rental.auMoment(e.iso) > now;
    // Une seule ligne « aujourd'hui », posee juste avant le premier evenement a venir.
    if (futur && !separateurPose) {
      separateurPose = true;
      liste.append(el('div', { class: 'chrono-now', text: "aujourd'hui" }));
    }
    liste.append(ligneChrono(e, (futur ? ' futur' : '') + (e.type === 'incident' ? ' incident' : '')));
  }

  slot.replaceChildren(...[
    el('h3', { text: 'Chronologie' }),
    attente.length
      ? el('div', { class: 'chrono-attente' },
          el('strong', { text: 'En attente' }),
          attente.map(s => el('div', { text: s })))
      : null,
    ev.length ? liste : el('div', { class: 'r-sub', text: 'Aucune date renseignée sur cette location.' }),
  ].filter(Boolean));
}

/* ------------------ PARC / ENTRETIEN ------------------ */
/* Ces vues sont construites en DOM (textContent) et non par template HTML :
   aucune donnée Airtable n'est interprétée comme du balisage. */

// el('td', {class:'x', text:'y', onclick:fn}, enfant, [enfants]) -> HTMLElement
function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'value') n.value = v;
    else if (k === 'checked' || k === 'selected') n[k] = !!v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c);
  return n;
}
const field = (label, input) => el('div', { class: 'field' }, el('label', { text: label }), input);
const sub = txt => el('span', { class: 'cell-sub', text: txt });

// Types d'entretien hors incident : l'onglet Incidents lira les lignes Type = Incident.
const ENT_TYPES = ['Nettoyage', 'Réparation', 'Contrôle départ', 'Contrôle retour'];
const ENT_STATUTS = ['Validé', 'Validé avec réserves', 'Non conforme'];
// Ne remplit plus aucun select depuis le 23/08 (statut calcule, saisie supprimee), mais
// test-schema.js lit cette liste pour verifier les valeurs du select Airtable en ligne.
// Ce n'est donc pas du code mort : la supprimer casse le test de schema.
const FLOTTE_STATUTS = ['Disponible', 'Réservé', 'En location', 'Retour en cours', 'Contrôle / Nettoyage', 'SAV / Réparation', 'Vendu'];

function machineLocs(m) { return DB.LOCATIONS.filter(l => (l['Machine envoyée'] || []).includes(m.id)); }
function machineControles(m) { return DB.CONTROLES.filter(k => (k['Machine'] || []).includes(m.id)); }
// Ligne la plus récente selon un champ date (format ISO : le tri texte suffit)
function lastBy(rows, key) {
  return rows.filter(r => r[key]).sort((a, b) => String(b[key]).localeCompare(String(a[key])))[0] || null;
}
function machineLastLoc(m) { return lastBy(machineLocs(m), 'Date début'); }
// Un controle depart/retour est une inspection, pas un entretien ; un incident non plus.
const ENT_TRAVAIL = ['Nettoyage', 'Réparation'];
function machineLastEntretien(m) { return lastBy(machineControles(m).filter(k => ENT_TRAVAIL.includes(k['Type'])), 'Date'); }

function statutBadge(s) {
  if (s === 'SAV / Réparation') return 'balert';
  if (s === 'Disponible') return 'b9';
  if (s === 'En location' || s === 'Retour en cours') return 'b5';
  return '';
}

/* Statut parc calcule. Decision de Lukas du 22/08 : "ce qui rend une location valide,
 * c'est le paiement accepte sur Shopify", et le calcul doit aussi lire le registre des
 * incidents, sinon un appareil casse ne peut jamais sortir du parc (il n'a pas de
 * location active mais n'est pas Disponible pour autant).
 *
 * Deux points restent a confirmer par Lukas, isoles ici pour etre changes en une ligne :
 *  - PAIEMENTS_VALIDES : #1009 est PARTIALLY_REFUNDED et sa location a bien eu lieu,
 *    donc l'argent a ete accepte. Un remboursement total, lui, defait la location.
 *  - HORS_SERVICE : la flotte n'a pas de valeur "Hors service", SAV / Reparation est
 *    la plus proche.
 * Rachat gagne sur tout : une machine vendue ne revient jamais dans le parc. C'est le
 * lien avec la branche que Lukas a repoussee en V12 : le champ Issue doit rester. */
const PAIEMENTS_VALIDES = new Set(['PAID', 'PARTIALLY_PAID', 'PARTIALLY_REFUNDED']);
const HORS_SERVICE = 'SAV / Réparation';

/* Ou se trouve physiquement l'appareil, deduit de l'etape et d'elle seule. Les dates ne
 * repondent pas a cette question : #1013 a depasse sa date de fin sans etre revenue, la
 * machine est toujours dehors ; #1014 est dans ses dates mais encore en preparation, la
 * machine est toujours a l'atelier. L'etape, elle, ne se trompe sur aucun des deux. */
const OCCUPATION = {
  '1. Commande': 'Réservé', '2. Contrat': 'Réservé', '3. Préparation': 'Réservé',
  '4. Expédié': 'En location', '5. En location': 'En location', '6. Rappel J-24h envoyé': 'En location',
  'Anomalie réception (5.1)': 'En location',  // l'appareil est chez le client
  'Retard retour (7.1)': 'En location',       // pas encore revenu
  '7. Retour déposé': 'Retour en cours', '8. Retour reçu / contrôle': 'Retour en cours',
  'Litige état (9.1)': 'Retour en cours',
};
const FORCE = ['En location', 'Retour en cours', 'Réservé']; // du plus occupant au moins

function statutCalcule(m) {
  const locs = machineLocs(m);

  // Une machine vendue ne revient jamais dans le parc. Gagne sur tout le reste, y compris
  // un incident ouvert : c'est le lien avec la branche repoussee en V12, Issue doit rester.
  if (locs.some(l => l['Issue'] === 'Rachat par le client')) return 'Vendu';

  // Sans ca un appareil casse ne peut jamais sortir du parc : il n'a pas de location
  // active mais n'est pas Disponible pour autant. Demande explicite de Lukas.
  if (machineControles(m).some(k => k['Type'] === 'Incident' && k['Statut incident'] === 'Ouvert')) return HORS_SERVICE;

  // OCCUPATION ne contient ni 9. Cloturee ni Annulee : une location fermee n'occupe
  // rien, et c'est l'absence dans la table qui le dit. Pas de second garde-fou sur
  // CLOSED ici, deux mecanismes pour une meme regle finissent par diverger.
  const etats = locs
    .filter(l => PAIEMENTS_VALIDES.has(l['Statut paiement']))
    .map(l => OCCUPATION[l['Étape']])
    .filter(Boolean);

  return FORCE.find(s => etats.includes(s)) || 'Disponible';
}

/* Pourquoi la machine est dans cet etat. Necessaire depuis que le statut ne se saisit
 * plus : sans ca l'operateur voit "SAV / Reparation" sans savoir quel incident le cause,
 * et n'a plus aucun moyen d'agir dessus. Suit exactement l'ordre de statutCalcule(). */
function statutRaison(m) {
  const locs = machineLocs(m);

  const rachat = locs.find(l => l['Issue'] === 'Rachat par le client');
  if (rachat) return `Rachetée par le client (${rachat['Référence'] || 'location sans référence'})`;

  const inc = machineControles(m).find(k => k['Type'] === 'Incident' && k['Statut incident'] === 'Ouvert');
  if (inc) return `Incident ouvert du ${fmtDate(inc['Date']) || '?'} : ${inc['Description'] || 'sans description'}`;

  const active = locs
    .filter(l => PAIEMENTS_VALIDES.has(l['Statut paiement']))
    .find(l => OCCUPATION[l['Étape']]);
  if (active) return `${active['Référence'] || 'Location'} — étape « ${active['Étape']} »`;

  return 'Aucune location en cours, aucun incident ouvert';
}

/* ------------------ VENTES ------------------ */
/* Une machine sort du stock par le rachat : Issue = « Rachat par le client » sur sa
 * location, et le statut calcule la marque Vendu partout (plus jamais proposee, plus
 * de conflit possible). Cet onglet est la LISTE de ces sorties, demande Lukas 25/08 :
 * il ne supprime rien de plus, la suppression du stock est deja automatique.
 * Le materiel vendu hors location (statut Airtable Vendu sans rachat) figure aussi. */
function venteLignes(locations, flotte, clients) {
  const lignes = [];
  for (const l of locations) {
    if (l['Issue'] !== 'Rachat par le client') continue;
    const m = flotte.find(x => x.id === (l['Machine envoyée'] || [])[0]);
    const c = clients.find(x => x.id === (l['Client'] || [])[0]);
    lignes.push({ machine: m ? m['Nom'] : '(machine non attribuée)', serie: m ? m['N° série'] || '' : '',
      modele: m ? m['Modèle'] : l['Modèle commandé'] || '', acheteur: c ? c['Nom'] : '',
      date: l['Date retour effective'] || l['Date fin prévue'] || '', montant: l['Montant rachat'] || null,
      locId: l.id });
  }
  const vendues = new Set(lignes.map(x => x.machine));
  for (const m of flotte) {
    if (m['Statut'] === 'Vendu' && !vendues.has(m['Nom'])) {
      lignes.push({ machine: m['Nom'], serie: m['N° série'] || '', modele: m['Modèle'] || '',
        acheteur: '', date: '', montant: null, locId: null });
    }
  }
  return lignes.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function renderVentes() {
  const table = $('#ventes-table');
  if (!table) return;
  const lignes = venteLignes(DB.LOCATIONS, DB.FLOTTE, DB.CLIENTS);
  const head = el('tr', {}, ['Machine', 'N° série', 'Modèle', 'Acheteur', 'Date', 'Montant'].map(c => el('th', { text: c })));
  const rows = lignes.map(v => el('tr', v.locId ? { class: 'clickable', tabindex: '0', onclick: () => openDrawer(v.locId) } : {},
    el('td', { text: v.machine }), el('td', { text: v.serie }), el('td', { text: v.modele }),
    el('td', { text: v.acheteur }), el('td', { text: fmtDate(v.date) || '' }),
    el('td', { text: v.montant != null ? `${v.montant} €` : '' })));
  table.replaceChildren(...[head, ...rows,
    lignes.length ? null : el('tr', {}, el('td', { colspan: '6', class: 'cell-sub', text: 'Aucune vente pour le moment.' }))].filter(Boolean));
}

/* Questionnaire « Nouvel appareil » (etape 0 du V11) : la reception d'un appareil cree
 * sa fiche FLOTTE, et une anomalie constatee ouvre un incident qui bloque l'appareil
 * Hors service par le statut calcule — pas d'ecriture directe du statut, il se deduit.
 * V11 : « ce questionnaire remplit le dossier de l'appareil ET sert de check aller pour
 * la toute premiere location ». Les photos vont dans Lien photos (un seul champ URL). */
const INTAKE_MODELES = ['Hypershell X Go', 'Hypershell X Pro', 'Hypershell X Carbon', 'Hypershell X Ultra', 'Autre'];

function parcIntake(slot) {
  const champ = (label, input) => el('div', { class: 'field' }, el('label', { text: label }), input);
  const nom = el('input', { type: 'text', placeholder: 'ex. Ultra 3' });
  const serie = el('input', { type: 'text' });
  const modele = el('select', {}, INTAKE_MODELES.map(m => el('option', { text: m })));
  const achat = el('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
  const fournisseur = el('input', { type: 'text' });
  const photos = el('input', { type: 'url', placeholder: 'Lien dossier photos (châssis, sangles, électronique, batterie, emballage)' });
  /* Q9 et Q10 du questionnaire V11 en cases structurees : une verification laissee a un
   * texte libre est une verification qui saute. Serialisees dans Remarques, la table
   * FLOTTE n'a pas de champs dedies — un « NON » reste visible dans la fiche. */
  const caseOpt = t => { const c = el('input', { type: 'checkbox' }); return { c, row: el('label', { class: 'intake-check' }, c, el('span', { text: t })) }; };
  const vConnect = caseOpt("Connectivité : appareil appairé à l'application");
  const vCharge = caseOpt('Batterie pleinement chargée');
  const vCable = caseOpt('Emballage vérifié : câble + chargeur inclus');
  const remarques = el('textarea', { placeholder: 'Remarques libres' });
  const anomalie = el('textarea', { placeholder: 'Anomalie constatée — laisser vide si rien. Remplie, elle ouvre un incident et bloque l appareil.' });
  const par = el('input', { type: 'text', list: 'journal-operateurs-parc', placeholder: 'Qui' });
  const dl = el('datalist', { id: 'journal-operateurs-parc' }, ['Lucho', 'Benoit', 'Clémente'].map(o => el('option', { value: o })));
  const btn = el('button', { class: 'btn primary', text: "Créer l'appareil" });
  const fermer = el('button', { class: 'btn ghost', text: 'Annuler', onclick: () => slot.replaceChildren() });

  btn.addEventListener('click', async () => {
    if (!nom.value.trim()) { toast('Donne un libellé à l appareil.'); return; }
    if (!serie.value.trim()) { toast('Le N° de série est obligatoire.'); return; }
    if (!par.value.trim()) { toast('Indique qui fait la réception.'); return; }
    btn.disabled = true;
    try {
      const machine = await createRecord('FLOTTE', {
        'Nom': nom.value.trim(), 'Type': 'Exosquelette', 'Modèle': modele.value,
        'N° série': serie.value.trim(), 'Statut': 'Disponible',
        'Date achat': achat.value || undefined, 'Fournisseur': fournisseur.value.trim() || undefined,
        'Lien photos': photos.value.trim() || undefined,
        'Remarques': [[vConnect, 'Connectivité app'], [vCharge, 'Batterie chargée à 100%'], [vCable, 'Câble et chargeur inclus']]
          .map(([o, t]) => `${t} : ${o.c.checked ? 'oui' : 'NON'}`).join(' · ')
          + (remarques.value.trim() ? '\n' + remarques.value.trim() : ''),
      });
      if (anomalie.value.trim()) {
        await createRecord('CONTROLES', {
          'Titre': `Anomalie à la réception - ${nom.value.trim()}`,
          'Type': 'Incident', 'Statut incident': 'Ouvert',
          'Date': new Date().toISOString().slice(0, 10),
          'Description': anomalie.value.trim(), 'Réalisé par': par.value.trim(),
          'Machine': [machine.id],
        });
        toast('Appareil créé, incident ouvert : il est Hors service jusqu à résolution.');
      } else {
        toast('Appareil créé, Disponible.');
      }
      slot.replaceChildren();
      renderAll();
    } catch (e) { btn.disabled = false; toast(`Erreur : ${e.message}`); }
  });

  slot.replaceChildren(el('div', { class: 'card' },
    el('h2', { text: 'Nouvel appareil — réception' }),
    el('div', { class: 'field-grid' },
      champ('Libellé', nom), champ('N° série', serie), champ('Modèle', modele),
      champ("Date d'acquisition", achat), champ('Fournisseur', fournisseur), champ('Réalisé par', par)),
    champ('Photos', photos), dl,
    el('div', { class: 'field', style: 'margin-top:6px' }, el('label', { text: 'Vérifications (Q9-Q10 du questionnaire V11)' }),
      vConnect.row, vCharge.row, vCable.row),
    champ('Remarques libres', remarques),
    champ('Anomalie constatée', anomalie),
    el('div', { style: 'margin-top:10px;display:flex;gap:8px' }, btn, fermer)));
}

function renderParc() {
  // HTML absent (vieux index.html en cache) : on saute cette vue au lieu de casser renderAll
  if (!$('#parc-table') || !$('#parc-exo-only')) return;
  const exoOnly = $('#parc-exo-only').checked;
  const machines = DB.FLOTTE
    .filter(m => !exoOnly || m['Type'] === 'Exosquelette')
    .sort((a, b) => (a['Modèle'] || '').localeCompare(b['Modèle'] || '') || (a['Nom'] || '').localeCompare(b['Nom'] || ''));

  // « Nombre de locations » et pas « Loc. » : Lukas ne comprenait pas l'abreviation (25/08).
  const cols = ['Machine', 'N° série', 'Modèle', 'Statut', 'Nombre de locations', 'Dernière location', 'Dernier entretien', 'Acquisition'];
  const head = el('tr', {}, cols.map((c, i) => el('th', { text: c, class: i === 4 ? 'num' : null })));

  const rows = machines.map(m => {
    const last = machineLastLoc(m);
    const ent = machineLastEntretien(m);
    const calc = statutCalcule(m);
    return el('tr', { class: 'clickable', tabindex: '0', onclick: () => openMachineDrawer(m.id) },
      el('td', { class: 'strong', text: m['Nom'] || '' }),
      el('td', { class: 'mono', text: m['N° série'] || '—' }),
      el('td', { text: m['Modèle'] || '' }),
      // Statut calcule, pas le champ stocke : decision de Lukas, plus de saisie manuelle.
      // Tant qu'on n'ecrit pas le calcul dans Airtable, on signale l'ecart au lieu de le
      // masquer, sinon la base et l'ecran racontent deux histoires differentes.
      el('td', {}, el('span', { class: `badge ${statutBadge(calc)}`, text: calc }),
        calc !== m['Statut'] ? sub(`Airtable : ${m['Statut'] || 'vide'}`) : null),
      el('td', { class: 'num', text: String(machineLocs(m).length) }),
      el('td', last ? { class: 'linkcell', onclick: e => { e.stopPropagation(); openDrawer(last.id); } } : {},
        last ? [last['Référence'] || '', sub(fmtDate(last['Date début']))] : sub('—')),
      el('td', {}, ent ? [fmtDate(ent['Date']), sub(ent['Type'] || '')] : sub('jamais')),
      el('td', { text: fmtDate(m['Date achat']) || '—' }));
  });

  const empty = el('tr', {}, el('td', { colspan: cols.length, class: 'center-msg', text: 'Aucune machine.' }));
  $('#parc-table').replaceChildren(el('thead', {}, head), el('tbody', {}, rows.length ? rows : empty));
}

/* Questionnaire de contrôle, dans la fiche machine.
 *
 * Pourquoi ici alors que l'onglet Entretien fait deja la meme saisie : l'onglet part d'un
 * formulaire vide ou il faut retrouver la machine dans une liste. Le controle se fait
 * l'appareil en main, en regardant sa fiche. La machine, et la location a laquelle le
 * rattacher, sont deja connues a cet endroit, donc rien a rechercher et rien a se tromper.
 *
 * Les sept categories viennent de CHECKLIST, la meme constante que l'onglet Entretien.
 * L'ecriture passe par controleFields(), la meme fonction. */
function controleSection(m, locs) {
  const type = el('select', {}, ENT_TYPES.map(t => el('option', { text: t, selected: t === 'Contrôle retour' })));
  const date = el('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
  const par = el('input', { type: 'text' });
  const statut = el('select', {}, ENT_STATUTS.map(s => el('option', { text: s })));
  // La location la plus recente de cette machine est proposee d'office : un controle
  // retour concerne presque toujours celle qui vient de finir.
  const loc = el('select', {},
    el('option', { value: '', text: '(aucune)' }),
    locs.map((l, i) => el('option', { value: l.id, text: l['Référence'] || l.id, selected: i === 0 })));
  const description = el('textarea', {});
  const cout = el('input', { type: 'number', step: '0.01' });

  const champs = {};
  const lignes = Object.keys(CHECKLIST).map(nom => {
    champs[nom] = el('textarea', {});
    return field(nom, champs[nom]);
  });

  const bouton = el('button', { class: 'btn primary', text: 'Enregistrer le contrôle' });
  bouton.addEventListener('click', async () => {
    const checklist = {};
    for (const nom of Object.keys(CHECKLIST)) checklist[nom] = champs[nom].value.trim();
    bouton.disabled = true;
    try {
      await createRecord('CONTROLES', controleFields({
        type: type.value, machineId: m.id, machineNom: m['Nom'],
        date: date.value, statut: statut.value, par: par.value,
        description: description.value, cout: cout.value,
        locationId: loc.value || null, checklist,
      }));
      toast('Contrôle enregistré.');
      renderAll();
      openMachineDrawer(m.id);
    } catch (e) {
      bouton.disabled = false;
      toast(`Erreur : ${e.message}`);
    }
  });

  return el('section', {},
    el('h3', { text: 'Nouveau contrôle' }),
    el('div', { class: 'field-grid' },
      field('Type', type), field('Date', date), field('Réalisé par', par),
      field('Statut global', statut), field('Location concernée', loc)),
    el('div', { class: 'field', style: 'margin-top:10px' }, el('label', { text: 'Description' }), description),
    el('details', { class: 'ent-details' },
      el('summary', { text: 'Détail des 7 points (optionnel)' }),
      el('div', { class: 'field-grid' }, lignes, field('Coût (€)', cout))),
    el('div', { style: 'margin-top:10px' }, bouton));
}

function openMachineDrawer(mid) {
  const m = byId('FLOTTE', mid);
  if (!m) return;
  const drawer = $('#drawer');
  const locs = machineLocs(m).sort((a, b) => String(b['Date début'] || '').localeCompare(String(a['Date début'] || '')));
  const ents = machineControles(m).sort((a, b) => String(b['Date'] || '').localeCompare(String(a['Date'] || '')));

  const input = (name, type) => el('input', { type, 'data-mf': name, value: m[name] || '' });

  // Statut en lecture seule : decision 2 de Lukas, il se calcule et ne se saisit plus.
  // Pas de data-mf, donc l'enregistrement ne l'envoie pas : le champ Airtable reste tel
  // quel, simplement plus personne ne le lit. On ne le recopie pas non plus, ce serait
  // une deuxieme source de verite (meme raison que Type caution).
  const calc = statutCalcule(m);
  const statutRO = el('div', {},
    el('span', { class: `badge ${statutBadge(calc)}`, text: calc }),
    calc !== m['Statut'] ? sub(`Airtable : ${m['Statut'] || 'vide'} — valeur historique, plus utilisée`) : null,
    sub(statutRaison(m)));
  const remarques = el('textarea', { 'data-mf': 'Remarques' });
  remarques.value = m['Remarques'] || '';

  const fiche = el('section', {},
    el('h3', { text: 'Fiche machine' }),
    el('div', { class: 'field-grid' },
      field('N° série', input('N° série', 'text')),
      field('Statut', statutRO),
      field('Date acquisition', input('Date achat', 'date')),
      field('Fournisseur', input('Fournisseur', 'text')),
      field('Lien photos', input('Lien photos', 'url'))),
    el('div', { class: 'field', style: 'margin-top:10px' }, el('label', { text: 'Remarques' }), remarques),
    el('div', { style: 'margin-top:10px' },
      el('button', {
        class: 'btn primary',
        text: 'Enregistrer',
        onclick: async () => {
          const fields = {};
          $$('[data-mf]', drawer).forEach(x => { fields[x.dataset.mf] = x.value === '' ? null : x.value; });
          try {
            await patchRecord('FLOTTE', m.id, fields);
            toast('Machine enregistrée.');
            renderAll();
            openMachineDrawer(m.id);
          } catch (e) { toast(`Erreur : ${e.message}`); }
        },
      })));

  const locSection = el('section', {},
    el('h3', { text: `Locations (${locs.length})` }),
    locs.length ? locs.map(l => el('div', { class: 'row-line', role: 'button', tabindex: '0', onclick: () => openDrawer(l.id) },
      el('span', { class: 'r-main', text: l['Référence'] || '' }),
      el('span', { class: 'r-sub', text: `${fmtDate(l['Date début'])} → ${fmtDate(l['Date fin prévue'])}` }),
      el('span', { class: `badge ${badgeClass(l['Étape'])}`, text: l['Étape'] || '' })))
      : el('div', { class: 'r-sub', text: 'Jamais louée.' }));

  const entSection = el('section', {},
    el('h3', { text: `Entretiens et incidents (${ents.length})` }),
    ents.length ? ents.map(k => el('div', { class: 'row-line' },
      el('span', { class: 'r-main', text: k['Type'] || k['Titre'] || '' }),
      el('span', { class: 'r-sub', text: fmtDate(k['Date']) + (k['Réalisé par'] ? ' · ' + k['Réalisé par'] : '') }),
      el('span', { class: 'badge', text: k['Statut global'] || '' })))
      : el('div', { class: 'r-sub', text: 'Aucun entretien enregistré.' }));

  drawer.replaceChildren(
    el('div', { class: 'drawer-head' },
      el('div', {},
        el('h2', { text: m['Nom'] || '' }),
        el('div', { class: 'r-sub', text: (m['Modèle'] || m['Type'] || '') + (m['N° série'] ? ' · ' + m['N° série'] : '') })),
      el('button', { class: 'btn ghost', text: 'Fermer', onclick: closeDrawer })),
    fiche, controleSection(m, locs), locSection, entSection);

  $('#drawer-backdrop').hidden = false;
  drawer.hidden = false;
  drawer.focus();
}

/* ------------------ ENTRETIEN ------------------ */
function renderEntretien() {
  if (!$('#ent-table') || !$('#ent-machine')) return;
  // Les selects sont reconstruits à chaque rendu : on conserve la saisie en cours.
  const keep = { m: $('#ent-machine').value, t: $('#ent-type').value, s: $('#ent-statut').value };
  $('#ent-machine').replaceChildren(...DB.FLOTTE
    .filter(m => statutCalcule(m) !== 'Vendu')
    .sort((a, b) => (a['Nom'] || '').localeCompare(b['Nom'] || ''))
    .map(m => el('option', { value: m.id, text: m['Nom'] || '', selected: m.id === keep.m })));
  $('#ent-type').replaceChildren(...ENT_TYPES.map(t => el('option', { text: t, selected: t === (keep.t || 'Nettoyage') })));
  $('#ent-statut').replaceChildren(...ENT_STATUTS.map(s => el('option', { text: s, selected: s === (keep.s || 'Validé') })));
  if (!$('#ent-date').value) $('#ent-date').value = new Date().toISOString().slice(0, 10);

  const cols = ['Date', 'Machine', 'Type', 'Statut', 'Réalisé par', 'Description'];
  const head = el('tr', {}, cols.map(c => el('th', { text: c })));
  const rows = DB.CONTROLES
    .filter(k => k['Type'] !== 'Incident')
    .sort((a, b) => String(b['Date'] || '').localeCompare(String(a['Date'] || '')))
    .map(k => {
      const m = byId('FLOTTE', (k['Machine'] || [])[0]);
      return el('tr', {},
        el('td', { class: 'mono', text: fmtDate(k['Date']) || '—' }),
        el('td', { class: 'strong', text: m ? (m['Nom'] || '') : (k['Titre'] || '—') }),
        el('td', { text: k['Type'] || '' }),
        el('td', {}, el('span', { class: 'badge', text: k['Statut global'] || '' })),
        el('td', { text: k['Réalisé par'] || '' }),
        el('td', { class: 'wrap', text: k['Description'] || '' }));
    });

  const empty = el('tr', {}, el('td', { colspan: cols.length, class: 'center-msg', text: 'Aucun entretien enregistré.' }));
  $('#ent-table').replaceChildren(el('thead', {}, head), el('tbody', {}, rows.length ? rows : empty));
}

// Questionnaire de controle : champ Airtable -> id du textarea dans le formulaire.
const CHECKLIST = {
  'Structure': 'ent-structure', 'Sangles & tissu': 'ent-sangles', 'Électronique': 'ent-electro',
  'Batterie': 'ent-batterie', 'Connectivité': 'ent-connect', 'Emballage': 'ent-emballage',
  'Usures existantes': 'ent-usures',
};

/* Le corps d'une ligne CONTROLES ENTRETIENS. Deux ecrans en creent : l'onglet Entretien et
 * le questionnaire de la fiche machine. Une seule fonction pour que les deux ecrivent
 * exactement les memes champs, sinon un jour l'un des deux oubliera « Statut global » et
 * le contrôle sortira vide du filtre de l'autre. */
function controleFields(v) {
  const fields = {
    'Titre': `${v.type} - ${v.machineNom || ''}`,
    'Type': v.type,
    'Date': v.date || null,
    'Statut global': v.statut,
    'Réalisé par': v.par || null,
    'Description': v.description || null,
    'Machine': [v.machineId],
  };
  if (v.locationId) fields['Location'] = [v.locationId];
  for (const [name, val] of Object.entries(v.checklist || {})) if (val) fields[name] = val;
  if (v.cout !== '' && v.cout !== null && v.cout !== undefined) fields['Coût'] = Number(v.cout);
  return fields;
}

async function saveEntretien() {
  const m = byId('FLOTTE', $('#ent-machine').value);
  if (!m) { toast('Choisis une machine.'); return; }
  const type = $('#ent-type').value;
  const checklist = {};
  for (const [name, id] of Object.entries(CHECKLIST)) checklist[name] = $('#' + id).value.trim();
  const fields = controleFields({
    type, machineId: m.id, machineNom: m['Nom'],
    date: $('#ent-date').value,
    statut: $('#ent-statut').value,
    par: $('#ent-par').value,
    description: $('#ent-desc').value,
    cout: $('#ent-cout').value,
    checklist,
  });

  try {
    await createRecord('CONTROLES', fields);
    // on vide la saisie, on garde machine / type / date pour un enchainement rapide
    [...Object.values(CHECKLIST), 'ent-desc', 'ent-cout'].forEach(id => { $('#' + id).value = ''; });
    toast('Entretien enregistré.');
    renderAll();
  } catch (e) { toast(`Erreur : ${e.message}`); }
}

/* ------------------ INCIDENTS ------------------ */
/* Un incident est une ligne de CONTROLES ENTRETIENS avec Type = Incident.
   Pas de table separee : cette table porte deja Date, Description, Machine,
   Location et Photos. Resolution et Montant sont volontairement absents,
   Lukas les a places en seconde phase. */
const INC_STATUTS = ['Ouvert', 'Résolu'];

function incidents() { return DB.CONTROLES.filter(k => k['Type'] === 'Incident'); }

function renderIncidents() {
  if (!$('#inc-table') || !$('#inc-machine')) return;

  const keep = { m: $('#inc-machine').value, l: $('#inc-loc').value, s: $('#inc-statut').value };
  $('#inc-machine').replaceChildren(...DB.FLOTTE
    .filter(m => statutCalcule(m) !== 'Vendu')
    .sort((a, b) => (a['Nom'] || '').localeCompare(b['Nom'] || ''))
    .map(m => el('option', { value: m.id, text: m['Nom'] || '', selected: m.id === keep.m })));
  $('#inc-loc').replaceChildren(
    el('option', { value: '', text: '(aucune)' }),
    ...DB.LOCATIONS
      .slice()
      .sort((a, b) => String(b['Date début'] || '').localeCompare(String(a['Date début'] || '')))
      .map(l => el('option', { value: l.id, text: l['Référence'] || '', selected: l.id === keep.l })));
  $('#inc-statut').replaceChildren(...INC_STATUTS.map(v => el('option', { text: v, selected: v === (keep.s || 'Ouvert') })));
  if (!$('#inc-date').value) $('#inc-date').value = new Date().toISOString().slice(0, 10);

  const openOnly = $('#inc-open-only').checked;
  const cols = ['Date', 'Machine', 'N° série', 'Location', 'Description', 'Photos', 'Statut'];
  const head = el('tr', {}, cols.map(c => el('th', { text: c })));
  const rows = incidents()
    .filter(k => !openOnly || k['Statut incident'] !== 'Résolu')
    .sort((a, b) => String(b['Date'] || '').localeCompare(String(a['Date'] || '')))
    .map(k => {
      const m = byId('FLOTTE', (k['Machine'] || [])[0]);
      const l = byId('LOCATIONS', (k['Location'] || [])[0]);
      const st = k['Statut incident'] || '';
      return el('tr', {},
        el('td', { class: 'mono', text: fmtDate(k['Date']) || '—' }),
        el('td', { class: 'strong', text: m ? (m['Nom'] || '') : '—' }),
        el('td', { class: 'mono', text: m && m['N° série'] ? m['N° série'] : '—' }),
        el('td', l ? { class: 'linkcell', onclick: () => openDrawer(l.id) } : {},
          l ? (l['Référence'] || '') : '—'),
        el('td', { class: 'wrap', text: k['Description'] || k['Titre'] || '' }),
        el('td', {}, k['Lien photos']
          ? el('a', { href: k['Lien photos'], target: '_blank', rel: 'noopener noreferrer', text: 'ouvrir' })
          : '—'),
        el('td', {}, el('span', { class: 'badge ' + (st === 'Résolu' ? 'b9' : st ? 'balert' : ''), text: st || '(non renseigné)' })));
    });

  const empty = el('tr', {}, el('td', { colspan: cols.length, class: 'center-msg', text: 'Aucun incident enregistré.' }));
  $('#inc-table').replaceChildren(el('thead', {}, head), el('tbody', {}, rows.length ? rows : empty));
}

async function saveIncident() {
  const m = byId('FLOTTE', $('#inc-machine').value);
  if (!m) { toast('Choisis une machine.'); return; }
  const desc = $('#inc-desc').value.trim();
  if (!desc) { toast('Décris le problème constaté.'); return; }
  const locId = $('#inc-loc').value;
  const fields = {
    'Titre': `Incident - ${m['Nom']}`,
    'Type': 'Incident',
    'Date': $('#inc-date').value || null,
    'Statut incident': $('#inc-statut').value,
    'Description': desc,
    'Lien photos': $('#inc-photos').value.trim() || null,
    'Machine': [m.id],
  };
  if (locId) fields['Location'] = [locId];
  try {
    await createRecord('CONTROLES', fields);
    $('#inc-desc').value = '';
    $('#inc-photos').value = '';
    toast('Incident enregistré.');
    renderAll();
  } catch (e) { toast(`Erreur : ${e.message}`); }
}

/* ------------------ NAV / INIT ------------------ */
function renderAll() {
  renderPlanning();
  renderPipeline();
  renderClients();
  renderClientDetail();
  renderParc();
  renderVentes();
  renderEntretien();
  renderIncidents();
}

function showView(name) {
  $$('.tab').forEach(t => {
    const on = t.dataset.view === name;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  $$('.view').forEach(v => { v.hidden = v.id !== `view-${name}`; });
}

document.addEventListener('DOMContentLoaded', () => {
  $('#today-label').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  $$('.tab').forEach(t => t.addEventListener('click', () => showView(t.dataset.view)));
  $('#refresh').addEventListener('click', () => load(true));
  $('#logout').addEventListener('click', async () => {
    try { await fetch('/api/logout', { method: 'POST' }); } catch (e) { /* on sort quand meme */ }
    window.location.replace('/login.html');
  });
  $('#hide-closed').addEventListener('change', renderPipeline);
  // Vue compacte : ref + bande de statut, une ligne par carte. Pur CSS, rien a redessiner.
  if ($('#kb-compact')) $('#kb-compact').addEventListener('change',
    e => $('#kanban').classList.toggle('compact', e.target.checked));
  $('#client-search').addEventListener('input', renderClients);
  $('#parc-exo-only').addEventListener('change', renderParc);
if ($('#parc-nouvel-appareil')) $('#parc-nouvel-appareil').addEventListener('click', () => parcIntake($('#parc-intake-slot')));
  $('#plan-unsigned').addEventListener('change', renderPlanning);
  $('#ent-save').addEventListener('click', saveEntretien);
  $('#inc-save').addEventListener('click', saveIncident);
  $('#inc-open-only').addEventListener('change', renderIncidents);
  $('#range-prev').addEventListener('click', () => { rangeStart = addDays(rangeStart, -7); renderPlanning(); });
  $('#range-next').addEventListener('click', () => { rangeStart = addDays(rangeStart, 7); renderPlanning(); });
  $('#range-today').addEventListener('click', () => { rangeStart = addDays(startOfDay(new Date()), -7); renderPlanning(); });
  /* Glisser le calendrier a la souris ou au trackpad (retour Karol 26/08), comme le
   * board pipeline qui defile. Le pas est la colonne-jour : les pixels se convertissent
   * en jours et decalent rangeStart, le rendu suit. Un vrai deplacement avale le clic
   * qui le termine, sans quoi lacher la souris sur une barre ouvrirait son volet. */
  const gantt = $('#gantt');
  const largeurJour = () => Math.max(20, (gantt.clientWidth - 220) / RANGE_DAYS);
  let dragX = null, dragReste = 0, dragBouge = false;
  gantt.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    dragX = e.clientX; dragReste = 0; dragBouge = false;
  });
  window.addEventListener('pointermove', e => {
    if (dragX === null) return;
    dragReste += e.clientX - dragX; dragX = e.clientX;
    const jours = Math.trunc(dragReste / largeurJour());
    if (!jours) return;
    dragReste -= jours * largeurJour(); dragBouge = true;
    rangeStart = addDays(rangeStart, -jours); renderPlanning();
  });
  window.addEventListener('pointerup', () => { dragX = null; });
  gantt.addEventListener('click', e => {
    if (!dragBouge) return;
    dragBouge = false; e.stopPropagation(); e.preventDefault();
  }, true);
  /* Meme geste au trackpad et a la molette horizontale. deltaX positif = defiler vers
   * la droite = voir les jours suivants. */
  gantt.addEventListener('wheel', e => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    dragReste -= e.deltaX;
    const jours = Math.trunc(dragReste / largeurJour());
    if (!jours) return;
    dragReste -= jours * largeurJour();
    rangeStart = addDays(rangeStart, -jours); renderPlanning();
  }, { passive: false });
  /* Board pipeline : defilement au glisser, sans fleches (retour Saad 27/08). Le
   * conteneur defile deja en overflow-x, le glisser tire simplement scrollLeft.
   * Seuil de 4px : un clic normal sur une carte reste un clic, un vrai deplacement
   * avale le clic qui le termine pour ne pas ouvrir le volet en lachant la souris. */
  const board = $('#kanban');
  let kbX = null, kbBouge = false;
  board.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    kbX = e.clientX; kbBouge = false;
  });
  window.addEventListener('pointermove', e => {
    if (kbX === null) return;
    const dx = e.clientX - kbX;
    if (!kbBouge && Math.abs(dx) < 4) return;
    kbBouge = true; board.scrollLeft -= dx; kbX = e.clientX;
  });
  window.addEventListener('pointerup', () => { kbX = null; });
  board.addEventListener('click', e => {
    if (!kbBouge) return;
    kbBouge = false; e.stopPropagation(); e.preventDefault();
  }, true);
  /* Fermeture du panneau : le fond et la touche Echap. Les deux fermaient trop vite.
   *
   * Echap servait aussi a refermer une liste deroulante ouverte (le select Modele des
   * blocs message). Le navigateur refermait la liste ET laissait passer la touche, donc
   * le panneau entier disparaissait, brouillon compris. Premier Echap : on sort du
   * champ. Second : on ferme. Le geste attendu marche, l'autre reste possible.
   *
   * Le fond ecoute mousedown et non click : une selection de texte commencee dans le
   * message et relachee au-dessus du fond compte comme un clic, et fermait tout. Un
   * mousedown sur le fond, lui, ne peut pas venir d'un geste commence dans le panneau. */
  $('#drawer-backdrop').addEventListener('mousedown', closeDrawer);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const actif = document.activeElement;
    if (actif && actif.closest('#drawer') && actif.matches('select, input, textarea')) {
      actif.blur();
      return;
    }
    closeDrawer();
  });
  // Clavier : Entree ou Espace vaut clic sur les elements rendus focusables par l'audit du 30/08.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target;
    if (!t || !t.matches) return;
    if (t.matches('.g-bar, .kb-card, .kb-col-mince, .row-line, tr.clickable, #client-ul li')) { e.preventDefault(); t.click(); }
  });
  showView('planning');
  load();
});

/* Export pour les tests Node (ignoré par le navigateur, qui n'a pas de `module`). */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DB, aChange, carte15, lignes15, machineLocs, machineControles, lastBy, machineLastLoc, machineLastEntretien, statutBadge,
    rallonges, finEffective, joursRetard, statutCalcule, statutRaison, gsmInfo, signatureEtat, nonSigne,
    chronologie, derniereAction, enAttente, dateEv, controleFields, CHECKLIST,
    remplirChrono, remplirComms, remplirRegul, controleSection, cardChrono, remplirJournal, cardLabel, parcIntake, venteLignes, cardStrip };
}
