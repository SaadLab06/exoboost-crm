/* Facture de location : lignes, ventilation HT/TVA/TTC, numerotation, rendu PDF.
 *
 * ------------------------------------------------------------------------------------
 * CE MODULE N'INVENTE AUCUN PARAMETRE FISCAL, ET REFUSE DE PRODUIRE SANS EUX.
 * ------------------------------------------------------------------------------------
 * Une facture est une piece comptable et fiscale. Trois informations manquent partout
 * dans le projet, verifie le 09/09 sur le contrat V13, les CGV V5, tous les documents de
 * docs/sources et le schema Airtable complet :
 *
 *   1. le REGIME de TVA (assujetti, ou franchise en base de l'article 293 B du CGI),
 *   2. le TAUX applicable a la location de biens meubles corporels si assujetti,
 *   3. le numero de TVA intracommunautaire, mention obligatoire des que l'on facture
 *      avec de la TVA.
 *
 * Tout le projet affiche des prix TTC (grille tarifaire de l'article 3, penalites de
 * l'article 5, bareme de l'article 12, « Montant TTC » de la fiche d'etat des lieux) :
 * la ventilation HT/TVA se DEDUIT donc du TTC, et un taux faux fausse la ligne de TVA
 * d'une piece comptable. Les CGV parlent par ailleurs d'une « responsabilite plafonnee
 * au HT paye », ce qui SUGGERE un assujettissement sans le dire : une suggestion ne
 * suffit pas pour un document fiscal.
 *
 * D'ou `fiscalManquant()` : tant que la configuration n'est pas fournie, rien ne se
 * genere. Meme geste que le contrat, qui refuse de sortir avec une {{variable}} vide.
 * Ce qui est connu, lui, est bien la : l'identite de l'emetteur vient du contrat V13,
 * les montants viennent de Rental.loyerFinal(), et la structure des mentions obligatoires
 * suit le code (art. 242 nonies A de l'annexe II au CGI, art. L441-9 du code de commerce)
 * -- ca, c'est la loi, pas une preference commerciale, et ca se code sans rien deviner.
 */
'use strict';

/* Identite de l'emetteur, RECOPIEE du contrat V13 (Conditions particulieres, « Le
 * Loueur »), qui est la source legale validee du projet. Les chaines sont verbatim, y
 * compris la ponctuation du nom commercial : c'est une identite juridique, pas de la
 * prose a reformuler. */
const EMETTEUR = {
  societe: '36BLUE — Exoboost',
  forme: 'EURL au capital de 5 000,00 €',
  rcs: 'R.C.S. Paris n° 89814638600013',
  adresse: '25 RUE TRONCHET 75008 PARIS',
  email: 'contact@exoboost.fr',
  site: 'exoboost.fr',
  rcPro: 'RC Pro souscrite auprès de MMA PRO-PME n° 150489632',
};

/* Ce qu'il faut demander a Gauthier avant qu'une seule facture ne sorte. La description
 * sert de question telle quelle : elle part dans le message d'erreur de la route. */
const FISCAL_REQUIS = {
  regime: "Régime de TVA : « tva » (assujetti) ou « franchise » (art. 293 B du CGI, aucune TVA facturée)",
  prefixeNumero: 'Préfixe de numérotation des factures, ex. « FA »',
};
const FISCAL_REQUIS_SI_TVA = {
  tauxTva: 'Taux de TVA applicable à la location de biens meubles, en % (les prix affichés sont TTC)',
  numeroTvaIntra: 'N° de TVA intracommunautaire (mention obligatoire dès lors que la TVA est facturée)',
};

/* Les cles absentes de la configuration. Vide = on peut facturer. */
function fiscalManquant(config) {
  const c = config || {};
  const manque = [];
  for (const [cle, question] of Object.entries(FISCAL_REQUIS)) {
    if (c[cle] === undefined || c[cle] === null || c[cle] === '') manque.push({ cle, question });
  }
  if (c.regime === 'tva') {
    for (const [cle, question] of Object.entries(FISCAL_REQUIS_SI_TVA)) {
      if (c[cle] === undefined || c[cle] === null || c[cle] === '') manque.push({ cle, question });
    }
  } else if (c.regime !== undefined && c.regime !== '' && c.regime !== 'franchise') {
    manque.push({ cle: 'regime', question: `Régime inconnu « ${c.regime} » : attendu « tva » ou « franchise »` });
  }
  return manque;
}

const centimes = (n) => Math.round(Number(n) * 100) / 100;

/* Ventilation d'un montant TTC. Le sens du calcul compte : tous les prix du projet sont
 * donnes TTC (grille de l'article 3), donc le HT se DEDUIT du TTC et jamais l'inverse.
 * Calculer TTC = HT x (1 + taux) a partir d'un HT lui-meme arrondi ferait deriver le
 * total de quelques centimes par rapport au prix reellement paye par le client, ce qui
 * sur une facture est une erreur, pas un arrondi. */
function ventiler(ttc, config) {
  const montant = centimes(ttc || 0);
  if (!config || config.regime === 'franchise') return { ht: montant, tva: 0, ttc: montant, taux: 0 };
  const taux = Number(config.tauxTva);
  const ht = centimes(montant / (1 + taux / 100));
  return { ht, tva: centimes(montant - ht), ttc: montant, taux };
}

/* Les lignes facturables d'une location. `lf` est le resultat de Rental.loyerFinal() :
 * une seule definition du loyer final dans le projet, celle qui sert deja a la cloture
 * et aux mails. Le refacturer autrement ici produirait deux verites sur ce que doit le
 * client. `extras` porte ce que l'appelant decide d'ajouter (retenue validee sur la
 * caution, option), parce que ce rattachement-la est une decision de gestion. */
function lignes(loc, lf, extras) {
  const out = [];
  const modele = loc['Modèle commandé'] || 'Exosquelette';
  const debut = loc['Date début'] || '';
  const fin = loc['Date fin prévue'] || '';
  const jours = loc['Durée (jours)'];
  const periode = debut && fin ? ` du ${debut} au ${fin}` : '';
  out.push({
    libelle: `Location ${modele}${periode}${jours ? ` (${jours} jours)` : ''}`,
    quantite: 1,
    ttc: centimes(lf.base),
  });
  if (lf.ext) out.push({ libelle: 'Prolongation de location', quantite: 1, ttc: centimes(lf.ext) });
  if (lf.retard) {
    out.push({
      libelle: `Pénalités de retard de restitution (${lf.jr} jour${lf.jr > 1 ? 's' : ''}, art. 5)`,
      quantite: lf.jr,
      ttc: centimes(lf.retard),
    });
  }
  const option = Number(loc['Montant Option Sérénité']) || 0;
  if (option) out.push({ libelle: 'Option Sérénité', quantite: 1, ttc: centimes(option) });
  for (const e of extras || []) out.push({ libelle: e.libelle, quantite: e.quantite || 1, ttc: centimes(e.ttc) });
  return out;
}

/* Totaux d'un jeu de lignes, ventiles par taux. Un seul taux aujourd'hui, mais la
 * structure par taux est celle qu'exige une facture des qu'il y en a deux, et elle ne
 * coute rien a poser maintenant. */
function totaux(listeLignes, config) {
  const parTaux = new Map();
  let ht = 0; let tva = 0; let ttc = 0;
  for (const l of listeLignes) {
    const v = ventiler(l.ttc, config);
    ht = centimes(ht + v.ht);
    tva = centimes(tva + v.tva);
    ttc = centimes(ttc + v.ttc);
    const p = parTaux.get(v.taux) || { taux: v.taux, ht: 0, tva: 0 };
    p.ht = centimes(p.ht + v.ht);
    p.tva = centimes(p.tva + v.tva);
    parTaux.set(v.taux, p);
  }
  return { ht, tva, ttc, parTaux: [...parTaux.values()] };
}

/* Numero de facture. La loi impose une suite CHRONOLOGIQUE et SANS TROU : le rang vient
 * donc d'un compteur persistant (la table FACTURES), jamais d'un horodatage ni d'un
 * hasard, et une facture annulee reste dans la suite avec un avoir plutot que d'etre
 * effacee. Le format, lui, est un choix : d'ou le prefixe en configuration. */
const numero = (prefixe, annee, rang) => `${prefixe}-${annee}-${String(rang).padStart(4, '0')}`;

const euros = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`;

/* La facture en blocs pdf.js. Les mentions obligatoires y sont toutes : identification
 * des parties, numero, date d'emission, designation, prix unitaire HT, taux et montant
 * de TVA, totaux HT et TTC, conditions de reglement. */
function blocs(facture, config, largeurTotale) {
  const L = largeurTotale || 483;
  const t = totaux(facture.lignes, config);
  const franchise = !config || config.regime === 'franchise';
  const out = [];

  out.push(['titre', `Facture ${facture.numero}`]);
  out.push(['tableau', { colonnes: [Math.round(L / 2), L - Math.round(L / 2)] }, [
    [{ texte: 'Émetteur', gras: true }, { texte: 'Client', gras: true }],
    [
      [EMETTEUR.societe, EMETTEUR.forme, EMETTEUR.adresse, EMETTEUR.rcs,
        config && config.numeroTvaIntra ? `TVA intracom. : ${config.numeroTvaIntra}` : null,
        EMETTEUR.email].filter(Boolean).join('\n'),
      [facture.client.nom, facture.client.adresse, facture.client.email].filter(Boolean).join('\n'),
    ],
  ]]);

  out.push(['tableau', { colonnes: [Math.round(L / 3), Math.round(L / 3), L - 2 * Math.round(L / 3)] }, [
    [{ texte: "Date d'émission", gras: true }, { texte: 'Référence dossier', gras: true }, { texte: 'Règlement', gras: true }],
    [facture.date, facture.reference || '-', facture.reglement || 'Payé à la commande'],
  ]]);

  out.push(['bandeau', 'Détail']);
  const colsLignes = franchise
    ? [Math.round(L * 0.62), Math.round(L * 0.13), L - Math.round(L * 0.62) - Math.round(L * 0.13)]
    : [Math.round(L * 0.46), Math.round(L * 0.10), Math.round(L * 0.16), Math.round(L * 0.12), 0];
  if (!franchise) colsLignes[4] = L - colsLignes.slice(0, 4).reduce((a, b) => a + b, 0);

  const entetes = franchise
    ? ['Désignation', 'Qté', 'Montant']
    : ['Désignation', 'Qté', 'Total HT', 'TVA', 'Total TTC'];
  const rangs = facture.lignes.map((l) => {
    const v = ventiler(l.ttc, config);
    return franchise
      ? [l.libelle, String(l.quantite || 1), euros(v.ttc)]
      : [l.libelle, String(l.quantite || 1), euros(v.ht), `${v.taux} %`, euros(v.ttc)];
  });
  out.push(['tableau', {
    colonnes: colsLignes,
    aligne: franchise ? ['gauche', 'centre', 'centre'] : ['gauche', 'centre', 'centre', 'centre', 'centre'],
    entetes,
  }, rangs]);

  const totauxRangs = franchise
    ? [[{ texte: 'Total à payer', gras: true }, { texte: euros(t.ttc), gras: true }]]
    : [
      ['Total HT', euros(t.ht)],
      ...t.parTaux.map(p => [`TVA ${p.taux} % sur ${euros(p.ht)}`, euros(p.tva)]),
      [{ texte: 'Total TTC', gras: true }, { texte: euros(t.ttc), gras: true }],
    ];
  out.push(['tableau', {
    colonnes: [Math.round(L * 0.7), L - Math.round(L * 0.7)],
    aligne: ['gauche', 'centre'],
  }, totauxRangs]);

  if (franchise) out.push(['ligne', 'TVA non applicable, article 293 B du CGI.']);
  if (facture.mentions) for (const m of facture.mentions) out.push(['ligne', m]);
  out.push(['ligne', EMETTEUR.rcPro]);
  return out;
}

const MARQUE_FACTURE = {
  droite: 'FACTURE',
  sousGauche: 'exoboost.fr · Vente et location',
  sousDroite: '36BLUE · Exoboost',
  pied: 'Exoboost · exoboost.fr · Facture',
};

module.exports = {
  EMETTEUR, FISCAL_REQUIS, FISCAL_REQUIS_SI_TVA, MARQUE_FACTURE,
  fiscalManquant, ventiler, lignes, totaux, numero, blocs, euros,
};
