/* Execute REELLEMENT les fonctions de rendu DOM ajoutees le 24/08, sur les vraies donnees
 * de la derniere sauvegarde, avec un faux `document` d'une quarantaine de lignes.
 *
 * Pourquoi ce fichier existe : aucun navigateur n'est autorise ici, et les autres suites
 * ne testent que du calcul. Une faute de frappe dans remplirChrono ou remplirRegul ne se
 * verrait donc nulle part avant que quelqu'un ouvre le CRM. `node --check` ne l'attrape
 * pas non plus : il verifie la syntaxe, pas qu'une fonction appelee existe.
 *
 * Ce test ne juge PAS l'apparence. Il repond a une seule question : est-ce que ca tourne
 * sans lever, et est-ce que le texte attendu apparait. Le rendu reste a regarder a l'oeil.
 *
 * Usage : node test-rendu.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

let ok = 0;
const check = (label, cond) => { assert.ok(cond, 'ECHEC : ' + label); console.log('  OK ' + label); ok++; };

/* ---- Faux DOM, le minimum dont el() et les fonctions de rendu ont besoin ---- */
function noeud(tag) {
  return {
    tagName: tag, className: '', textContent: '', value: '', disabled: false, title: '', hidden: false,
    style: {}, dataset: {}, children: [], attrs: {}, ecouteurs: {},
    setAttribute(k, v) { this.attrs[k] = v; if (k === 'style') this.style.cssText = v; },
    addEventListener(t, f) { (this.ecouteurs[t] = this.ecouteurs[t] || []).push(f); },
    append(...k) { for (const x of k) if (x !== null && x !== undefined && x !== false) this.children.push(x); },
    /* STRICT, comme le vrai DOM, et c'est le coeur de ce fichier.
     * replaceChildren() n'accepte que des noeuds ou des chaines. Un tableau la fait lever,
     * et un null y devient le texte « null » affiche a l'ecran. el() aplatit et filtre,
     * replaceChildren non, et les deux se ressemblent assez pour qu'on s'y trompe.
     * Le 24/08 ce controle a trouve les deux seuls appels fautifs du fichier, tous deux
     * ecrits le jour meme. Ne pas assouplir cette verification. */
    replaceChildren(...k) {
      for (const x of k) {
        if (Array.isArray(x)) throw new TypeError('replaceChildren a recu un TABLEAU : etaler et filtrer avant');
        if (x === null || x === undefined) throw new TypeError('replaceChildren a recu ' + x + ' : il deviendrait le texte "' + x + '"');
      }
      this.children = []; this.append(...k);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}
// Tout le texte d'un sous-arbre, pour pouvoir affirmer sur le contenu.
function texte(n) {
  if (n === null || n === undefined || typeof n !== 'object') return '';
  return (n.textContent || '') + (n.children||[]).map(texte).join(' ');
}
function classes(n, out = []) {
  if (n && typeof n === 'object') { if (n.className) out.push(n.className); (n.children||[]).forEach(c => classes(c, out)); }
  return out;
}

global.document = { addEventListener() {}, createElement: noeud };
const app = require('./public/app.js');
const { DB } = app;

/* ---- Vraies donnees ---- */
const dir = path.join(__dirname, 'backups');
const file = fs.readdirSync(dir).filter(f => f.startsWith('airtable-full-')).sort().pop();
const backup = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
console.log('Donnees :', file);
for (const [cle, table] of Object.entries({ FLOTTE: 'FLOTTE', CLIENTS: 'CLIENTS', LOCATIONS: 'LOCATIONS',
  COMMUNICATIONS: 'COMMUNICATIONS', CONTROLES: 'CONTROLES ENTRETIENS', MODELES: 'MODELES MESSAGES' })) {
  DB[cle].length = 0;
  (backup.data[table] || []).forEach(r => DB[cle].push({ id: r.id, ...r.fields }));
}
console.log(DB.LOCATIONS.length + ' locations, ' + DB.FLOTTE.length + ' machines');

console.log('');
console.log('# la chronologie tourne sur les ' + DB.LOCATIONS.length + ' locations reelles');

let vides = 0;
for (const loc of DB.LOCATIONS) {
  const slot = noeud('section');
  app.remplirChrono(slot, loc);   // leve si une fonction appelee n'existe pas
  const t = texte(slot);
  assert.ok(t.includes('Chronologie'), 'titre absent sur ' + loc['Référence']);
  if (!/\d{2}\/\d{2}\/\d{4}/.test(t)) vides++;
}
check('aucune location ne fait lever remplirChrono', true);
check('toutes portent au moins une date', vides === 0);

// Une location vide ne doit pas casser le panneau : elle existe des qu'une commande arrive.
const slotVide = noeud('section');
app.remplirChrono(slotVide, { id: 'recVIDE' });
check('une location sans aucune date affiche un message au lieu de lever',
  /Aucune date renseignée/.test(texte(slotVide)));

// La ligne « aujourd'hui » ne doit sortir qu'une fois, sinon la frise est illisible.
const futur = { id: 'recF', 'Date début': '2027-01-01', 'Date fin prévue': '2027-01-10' };
const slotF = noeud('section');
app.remplirChrono(slotF, futur);
check("la ligne aujourd'hui n'apparait qu'une fois",
  classes(slotF).filter(c => c === 'chrono-now').length === 1);

console.log('');
console.log('# la regularisation');

const affichees = [];
for (const loc of DB.LOCATIONS) {
  const slot = noeud('div');
  app.remplirRegul(slot, loc);
  if (slot.children.length) affichees.push(String(loc['Référence'] || ''));
}
check('aucune location ne fait lever remplirRegul', true);
/* Verifie le 24/08 : #1009 doit quelque chose. Un compte fige (=== 1) a pourri le 27/08
 * quand les saisies reelles du soir (retours, jours de retard) ont donne un reste a
 * d'autres locations, ce que remplirRegul DOIT afficher. Meme lecon que le statut parc :
 * on verifie la presence, pas un compte fige sur des donnees vivantes. */
check('#1009 affiche un reste a regulariser', affichees.some(r => r.startsWith('1009')));
console.log('  (affichent un reste : ' + affichees.join(', ') + ')');

const slotDette = noeud('div');
app.remplirRegul(slotDette, DB.LOCATIONS.find(l => String(l['Référence'] || '').startsWith('1009')));
const td = texte(slotDette);
check('elle annonce un montant', /Reste à régulariser/.test(td));
check('et les deux etapes dans l ordre de Lukas',
  td.indexOf('lien de paiement') < td.indexOf('caution') && /lien de paiement/.test(td));

console.log('');
console.log('# les communications');

const slotC = noeud('section');
app.remplirComms(slotC, []);
check('sans communication, un message au lieu d une liste vide',
  /Aucune pour l'instant/.test(texte(slotC)));

// Un message en file doit porter un bouton, et ce bouton doit etre DESACTIVE tant que
// l'envoi est coupe. C'est la verification qui compte : un bouton actif ici enverrait
// pour de vrai a un client.
const enFile = [{ id: 'c1', 'Location': ['recX'], 'Canal': 'SMS', 'Statut': 'À envoyer', 'Titre': 'Rappel', 'Contenu': 'Bonjour' }];
const slotB = noeud('section');
app.remplirComms(slotB, enFile);
const boutons = [];
(function creuse(n) { if (n && typeof n === 'object') { if (n.tagName === 'button') boutons.push(n); (n.children||[]).forEach(creuse); } })(slotB);
check('un message en file porte un bouton', boutons.length === 1);
check('et ce bouton est desactive tant que l envoi est coupe', boutons[0].disabled === true);

const envoye = [{ id: 'c2', 'Location': ['recX'], 'Canal': 'SMS', 'Statut': 'Envoyé', 'Contenu': 'Deja parti' }];
const slotE = noeud('section');
app.remplirComms(slotE, envoye);
const boutons2 = [];
(function creuse(n) { if (n && typeof n === 'object') { if (n.tagName === 'button') boutons2.push(n); (n.children||[]).forEach(creuse); } })(slotE);
check('un message deja envoye ne porte aucun bouton', boutons2.length === 0);

console.log('');
console.log('# le questionnaire de controle de la fiche machine');

for (const m of DB.FLOTTE) {
  const s = app.controleSection(m, app.machineLocs(m));  // leve si un symbole manque
  assert.ok(texte(s).includes('Nouveau contrôle'), 'titre absent sur ' + m['Nom']);
}
check('aucune machine ne fait lever controleSection', true);
const sec = app.controleSection(DB.FLOTTE[0], app.machineLocs(DB.FLOTTE[0]));
const tsec = texte(sec);
check('les 7 categories sont presentes',
  Object.keys(app.CHECKLIST).every(n => tsec.includes(n)));

console.log('');
console.log('# la chronologie sur carte pipeline (25/08)');

for (const loc of DB.LOCATIONS) {
  app.cardChrono(loc); // leve si un symbole manque
}
check('aucune location ne fait lever cardChrono', true);

// Une carte doit montrer les evenements passes, jamais les futurs.
const locTest = { id: 'recCARD', 'Référence': 'TEST', 'Date début': '2026-08-01', 'Date fin prévue': '2099-01-01' };
const commsCarte = [
  { id: 'c1', 'Location': ['recCARD'], 'Titre': 'SMS confirmation', 'Canal': 'SMS', 'Statut': 'Envoyé', 'Date': '2026-08-01T14:02:00Z', 'Contenu': 'corps du sms' },
  { id: 'c2', 'Location': ['recCARD'], 'Titre': 'Étiquette créée', 'Canal': 'Action', 'Statut': 'Fait', 'Par': 'Jay', 'Date': '2026-08-02T09:00:00Z' },
  { id: 'c3', 'Location': ['recCARD'], 'Titre': 'Relance future', 'Canal': 'Email', 'Statut': 'À envoyer', 'Date': '2099-01-01T10:00:00Z' },
];
DB.COMMUNICATIONS.push(...commsCarte);
const carte = app.cardChrono(locTest);
const tCarte = texte(carte);
check('la carte montre le message envoye', tCarte.includes('SMS confirmation'));
check('la carte montre le geste d operateur', tCarte.includes('Étiquette créée'));
check('la carte ne montre pas un evenement futur', !tCarte.includes('Relance future'));
check('le statut colore la ligne', classes(carte).some(c => c.includes('b-ok')) && classes(carte).some(c => c.includes('b-fait')));
// Redesign 25/08 : les jalons ne sont plus sur la carte (ils doublonnent la ligne de dates),
// et le plus recent sort en premier.
check('aucun jalon sur la carte', !tCarte.includes('Début de location') && !tCarte.includes('Fin prévue'));
check('le plus recent en premier', tCarte.indexOf('Étiquette créée') < tCarte.indexOf('SMS confirmation'));
// Au-dela de 4 evenements, les anciens passent sous un pli.
for (let i = 0; i < 5; i++) DB.COMMUNICATIONS.push({ id: 'cx' + i, 'Location': ['recCARD'],
  'Titre': 'Message ' + i, 'Canal': 'SMS', 'Statut': 'Envoyé', 'Date': '2026-08-0' + (3 + i) + 'T10:00:00Z' });
const cartePleine = app.cardChrono(locTest);
const plis = [];
(function creuse(n) { if (n && typeof n === 'object') { if (n.tagName === 'details') plis.push(n); (n.children||[]).forEach(creuse); } })(cartePleine);
check('au-dela de 4, les anciens sont sous un pli', plis.length === 1 && texte(plis[0]).includes('plus ancien'));
DB.COMMUNICATIONS.splice(DB.COMMUNICATIONS.length - 5, 5);

console.log('');
console.log('# la bande de statut (redesign 25/08)');

const strip1 = app.cardStrip(locTest, null);
const tStrip1 = texte(strip1);
check('sans machine, la bande reclame « machine ? »', tStrip1.includes('machine ?'));
check('un message en file compte dans la bande', tStrip1.includes('1 à envoyer'));
check('contrat non signe reste gris a l etape commande',
  (() => { const cl = classes(strip1); return !cl.some(c => c.includes('t-bad')); })());
check('contrat non signe passe au rouge en preparation',
  classes(app.cardStrip({ ...locTest, 'Étape': '3. Préparation' }, null)).some(c => c.includes('t-bad')));
check('avec machine, la bande porte son nom',
  texte(app.cardStrip(locTest, { 'Nom': 'Ultra 2' })).includes('Ultra 2'));
check('caution non remboursee apres retour = chip violette',
  classes(app.cardStrip({ ...locTest, 'Étape': '9. Clôturée' }, null)).some(c => c.includes('t-violet')));
// L'auteur et le detail passent en infobulle : la ligne reste sur une seule ligne.
const titres = [];
(function creuse(n) { if (n && typeof n === 'object') { if (n.attrs && n.attrs.title) titres.push(n.attrs.title); (n.children||[]).forEach(creuse); } })(carte);
check('l auteur du geste est dans l infobulle', titres.some(t => t.includes('par Jay')));
// Le raccourcissement des titres auto : prefixe [auto], nom de modele et reference retires.
const locRef = { 'Référence': '1014 - Collardey - Ultra 2j' };
check('un titre auto devient court sur la carte',
  app.cardLabel({ label: '[auto J+2] Email 6bis - Palier retard - 1014 - Collardey - Ultra 2j' }, locRef)
  === 'Palier retard (J+2)');
check('un titre sans prefixe auto reste entier',
  app.cardLabel({ label: 'Étiquette créée' }, locRef) === 'Étiquette créée');

console.log('');
console.log('# le contenu d un message a un clic dans la chronologie du panneau');

const slotChrono = noeud('section');
app.remplirChrono(slotChrono, locTest);
const pliables = [];
(function creuse(n) { if (n && typeof n === 'object') { if (n.tagName === 'details') pliables.push(n); (n.children||[]).forEach(creuse); } })(slotChrono);
check('un message avec contenu devient un details pliable', pliables.length >= 1);
check('le corps exact du message est dedans', pliables.some(d => texte(d).includes('corps du sms')));

console.log('');
console.log('# le journal d actions');

const slotJournal = noeud('section');
app.remplirJournal(slotJournal, locTest, { id: 'recCLI' }); // leve si un symbole manque
const tJournal = texte(slotJournal);
check('le bloc journal se construit', tJournal.includes("Journal d'actions") && tJournal.includes('Consigner'));
DB.COMMUNICATIONS.splice(DB.COMMUNICATIONS.length - 3, 3); // remise en etat

console.log('');
console.log('# l onglet Ventes (demande Lukas 25/08)');

const venteFlotte = [{ id: 'mV', 'Nom': 'Carbon 9', 'N° série': 'SER9', 'Modèle': 'Hypershell X Carbon', 'Statut': 'Disponible' },
  { id: 'mHors', 'Nom': 'Batterie X', 'N° série': '', 'Modèle': 'Autre', 'Statut': 'Vendu' }];
const venteLocs = [
  { id: 'lV', 'Issue': 'Rachat par le client', 'Machine envoyée': ['mV'], 'Client': ['cV'],
    'Date retour effective': '2026-08-20', 'Montant rachat': 850 },
  { id: 'lN', 'Issue': 'Retour normal', 'Machine envoyée': ['mV'] },
];
const ventes = app.venteLignes(venteLocs, venteFlotte, [{ id: 'cV', 'Nom': 'François Collardey' }]);
check('un rachat devient une ligne de vente avec acheteur et montant',
  ventes.some(v => v.machine === 'Carbon 9' && v.acheteur === 'François Collardey' && v.montant === 850));
check('un retour normal n est pas une vente', !ventes.some(v => v.locId === 'lN'));
check('le materiel vendu hors location figure aussi', ventes.some(v => v.machine === 'Batterie X'));
check('la couleur caution existe dans la feuille de style',
  fs.readFileSync(path.join(__dirname, 'public', 'styles.css'), 'utf8').includes('--bar-caution'));

console.log('');
console.log('# le questionnaire Nouvel appareil (etape 0 du V11)');

const slotIntake = noeud('div');
app.parcIntake(slotIntake); // leve si un symbole manque
const tIntake = texte(slotIntake);
check('le formulaire de reception se construit',
  tIntake.includes('Nouvel appareil') && tIntake.includes('N° série') && tIntake.includes("Créer l'appareil"));
check('l anomalie y a sa place (elle ouvre un incident)', tIntake.includes('Anomalie constatée'));

console.log('');
console.log('# Enregistrer ne renvoie que ce qui a ete touche');

/* Le bug que ceci empeche : un onglet ouvert depuis un moment affiche une Étape
 * perimee, et Enregistrer la reecrivait par-dessus la vraie valeur d'Airtable.
 * On decrit ici des elements tels que le navigateur les expose apres rendu. */
const inputRendu = (rendu, saisi) => ({ tagName: 'INPUT', defaultValue: rendu, value: saisi });
const selectRendu = (rendu, choisi, opts) => ({
  tagName: 'SELECT',
  value: choisi,
  options: opts.map(o => ({ value: o, defaultSelected: o === rendu })),
});
const ETAPES_T = ['1. Commande', '7. Retour déposé', '9. Clôturée'];

check('un champ texte non touche n est pas renvoye', !app.aChange(inputRendu('Paris', 'Paris')));
check('un champ texte modifie est renvoye', app.aChange(inputRendu('Paris', 'Lyon')));
check('un champ vide est renvoye (effacement volontaire)', app.aChange(inputRendu('Paris', '')));
check('une etape affichee et non touchee n est pas renvoyee',
  !app.aChange(selectRendu('7. Retour déposé', '7. Retour déposé', ETAPES_T)));
check('une etape reellement changee est renvoyee',
  app.aChange(selectRendu('7. Retour déposé', '9. Clôturée', ETAPES_T)));
/* Le cas qui ecrasait les donnees : rien de preselectionne, le navigateur retombe sur
 * la premiere option. Sans ce garde, Enregistrer ecrivait « 1. Commande ». */
check('un select sans option preselectionnee ne renvoie rien',
  !app.aChange(selectRendu(null, '1. Commande', ETAPES_T)));

console.log('');
console.log('# le volet porte les champs etiquette de Jay (etape 3 v15)');
const srcVolet = fs.readFileSync(path.join(__dirname, 'public', 'app.js'), 'utf8');
check('le lien etiquette aller est saisissable',
  srcVolet.includes("drawerField(loc, 'Étiquette aller', 'url'"));
check('le lien etiquette retour est saisissable',
  srcVolet.includes("drawerField(loc, 'Étiquette retour', 'url'"));
check('drawerField sait poser un placeholder', srcVolet.includes('opts.placeholder'));

console.log('');
console.log(ok + ' verifications OK. Le rendu reste a regarder a l oeil, ceci prouve seulement');
console.log('que le code tourne et que le texte attendu sort.');
