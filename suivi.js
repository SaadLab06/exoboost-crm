/* Suivi des colis, via La Poste Suivi v2 (Okapi).
 *
 * Pourquoi celle-ci et pas Chronopost : Karol a dit « il n'y a pas d'API Chronopost ». Il
 * parlait de Chronotrace, le portail du service client, qui n'en est pas une. Deux vraies
 * routes existent, verifiees le 23/08 :
 *   - La Poste Suivi v2, REST, JSON, cle API, palier gratuit, et elle harmonise
 *     explicitement les envois Chronopost. En libre-service, donc c'est celle-ci.
 *   - Chronopost TrackingServiceWS, SOAP, plus riche, mais il faut un numero de contrat
 *     et un mot de passe que Chronopost doit activer.
 * Aucune des deux n'est en push : les deux s'interrogent, comme la proposition le supposait.
 *
 * =========================================================================
 *  Coupe par defaut : sans LAPOSTE_KEY dans .env, rien n'est interroge.
 *  C'est une API de LECTURE. Elle ne contacte aucun client, elle lit un etat de
 *  colis. Le seul verrou est donc la cle, il n'y a pas de second verrou a lever.
 * =========================================================================
 *
 * Ce que ce suivi sert vraiment : faire TAIRE la sequence de retard quand le colis est
 * deja reparti. Sans lui, la file peut proposer une relance a quelqu'un qui a rendu son
 * exosquelette la veille. Le garde-fou humain devant la file evite deja l'accident ; ceci
 * reduit seulement le nombre de faux messages qu'un humain doit tuer a la main.
 */
'use strict';

const BASE = 'https://api.laposte.fr/suivi/v2/idships';

/* Les etats La Poste qui nous interessent, ramenes a trois questions.
 * On ne recopie pas la nomenclature complete : seules comptent les trois reponses dont
 * le CRM fait quelque chose. */
const RENDU = new Set(['DI1', 'DI2', 'DO1', 'DO2', 'DO3', 'RE1']); // livre ou remis
const EN_ROUTE = new Set(['PC1', 'PC2', 'ET1', 'ET2', 'ET3', 'ET4', 'EE1', 'EE2']);

function blocageSuivi(env) {
  const e = env || process.env;
  if (!e.LAPOSTE_KEY) return 'suivi desactive (LAPOSTE_KEY absente de .env)';
  return null;
}

/* Interroge un numero de suivi. Ne leve jamais : un transporteur injoignable est une
 * donnee a afficher, pas un plantage qui coupe la boucle. */
async function suivre(idship, deps) {
  const d = deps || {};
  const env = d.env || process.env;
  const raison = blocageSuivi(env);
  if (raison) return { connu: false, raison };
  if (!idship) return { connu: false, raison: 'numero de suivi absent' };

  const transport = d.transport || fetch;
  try {
    const res = await transport(`${BASE}/${encodeURIComponent(idship)}?lang=fr_FR`, {
      headers: { 'X-Okapi-Key': env.LAPOSTE_KEY, Accept: 'application/json' },
    });
    const body = await res.json().catch(() => ({}));
    // 404 veut dire « ce numero n'existe pas encore chez eux », ce qui est normal dans les
    // heures qui suivent le depot. Ce n'est pas une panne, et surtout pas « rendu ».
    if (res.status === 404) return { connu: false, raison: 'numero inconnu du transporteur', idship };
    if (!res.ok) return { connu: false, raison: `La Poste a repondu ${res.status}`, idship };

    const s = body.shipment || {};
    const evenements = Array.isArray(s.event) ? s.event : [];
    const dernier = evenements[0] || null;
    const code = (dernier && dernier.code) || null;

    return {
      connu: true,
      idship,
      code,
      libelle: (dernier && dernier.label) || '',
      date: (dernier && dernier.date) || null,
      // s.isFinal est l'avis du transporteur ; le code reste la source la plus lisible.
      rendu: !!(code && RENDU.has(code)) || s.isFinal === true,
      enRoute: !!(code && EN_ROUTE.has(code)),
      evenements: evenements.length,
    };
  } catch (e) {
    return { connu: false, raison: `La Poste injoignable : ${e.message}`, idship };
  }
}

/* Les colis a interroger : ceux dont on attend encore quelque chose.
 *
 * Un numero de suivi RETOUR compte plus qu'un aller : c'est lui qui fait taire les
 * relances. Attention, il n'est rempli nulle part automatiquement aujourd'hui, les
 * etiquettes retour sont fabriquees a la main dans le portail Chronopost. Tant que
 * personne ne saisit ce numero, cette fonction ne rendra rien pour le retour. */
function aInterroger(locations, Rental) {
  const out = [];
  for (const l of locations || []) {
    if (Rental.CLOSED.includes(l['Étape'] || '')) continue;
    if (l['N° suivi retour'] && !l['Date retour effective']) {
      out.push({ locId: l.id, sens: 'retour', idship: l['N° suivi retour'] });
    } else if (l['N° suivi aller'] && Rental.encoreDehors(l) && !l['Date début']) {
      out.push({ locId: l.id, sens: 'aller', idship: l['N° suivi aller'] });
    }
  }
  return out;
}

module.exports = { suivre, blocageSuivi, aInterroger, RENDU, EN_ROUTE };
