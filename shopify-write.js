/* Les ecritures Shopify : creer un lien de paiement, rembourser une caution.
 *
 * =========================================================================
 *  COUPE PAR DEFAUT, deux verrous comme sender.js :
 *    1. SHOPIFY_ECRITURE=1 dans .env, absent par defaut
 *    2. l'app Shopify doit porter le scope write_orders
 *  L'app est en lecture seule aujourd'hui (read_orders, read_customers), donc
 *  meme le premier verrou leve, Shopify refuserait. C'est voulu : le montage se
 *  construit, l'activation se demande. Regle de Saad du 24/08.
 * =========================================================================
 *
 * AUCUN CONTACT CLIENT ICI, et ce n'est pas un hasard :
 *
 *   - draftOrderCreate cree un brouillon et rend son invoiceUrl. Personne n'est
 *     prevenu. Le lien part ensuite par nos propres messages, qui ont leur propre
 *     verrou dans sender.js. draftOrderInvoiceSend, lui, envoie un email depuis
 *     Shopify : il n'est volontairement PAS implemente.
 *   - refundCreate accepte notify. Il est force a false, en dur, plus bas. Le laisser
 *     a la main de l'appelant serait une facon d'ecrire a un client par distraction.
 *
 * Les formes GraphQL ont ete verifiees le 24/08 par introspection de la vraie API en
 * 2026-07, pas recopiees d'une doc. A noter : le prix d'une ligne de brouillon passe par
 * originalUnitPriceWithCurrency (MoneyInput), l'ancien originalUnitPrice n'existe plus.
 *
 * JAMAIS EXECUTE contre Shopify : sans write_orders, impossible. Les tests verifient la
 * requete envoyee, pas la reponse de Shopify. Prevoir une vraie passe le jour du scope.
 */
'use strict';

const SHOP = (process.env.SHOPIFY_SHOP || 'exoskeletonworld').replace(/\.myshopify\.com$/, '');
const API_VERSION = process.env.SHOPIFY_API_VERSION || '2026-07';

function blocageEcriture(env) {
  const e = env || process.env;
  if (String(e.SHOPIFY_ECRITURE) !== '1') return 'ecriture Shopify desactivee (SHOPIFY_ECRITURE absent de .env)';
  if (!e.SHOPIFY_ACCESS_TOKEN && !(e.SHOPIFY_CLIENT_ID && e.SHOPIFY_CLIENT_SECRET)) {
    return 'aucun identifiant Shopify dans .env';
  }
  return null;
}

const M_DRAFT = `mutation($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) {
    draftOrder { id name invoiceUrl totalPriceSet { shopMoney { amount currencyCode } } }
    userErrors { field message }
  }
}`;

const M_REFUND = `mutation($input: RefundInput!) {
  refundCreate(input: $input) {
    refund { id totalRefundedSet { shopMoney { amount currencyCode } } }
    userErrors { field message }
  }
}`;

/* Appel GraphQL, transport injectable. Rend { data } ou leve avec un message lisible.
 * Les userErrors de Shopify sont des echecs metier renvoyes dans un 200 : les ignorer
 * ferait passer un remboursement refuse pour un remboursement reussi. */
async function appel(query, variables, deps) {
  const d = deps || {};
  const env = d.env || process.env;
  const transport = d.transport || fetch;
  const token = d.token || env.SHOPIFY_ACCESS_TOKEN;
  const shop = env.SHOPIFY_SHOP ? String(env.SHOPIFY_SHOP).replace(/\.myshopify\.com$/, '') : SHOP;
  const version = env.SHOPIFY_API_VERSION || API_VERSION;

  const res = await transport(`https://${shop}.myshopify.com/admin/api/${version}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors) throw new Error(`Shopify ${res.status}: ${JSON.stringify(body.errors || body).slice(0, 300)}`);
  return body.data;
}

const erreurs = (bloc) => (bloc && bloc.userErrors || []).map(e => e.message).join(' ; ');

/* Etape 1 du plan de Lukas : un lien de paiement pour ce qui est du.
 * Ne previent personne. Rend l'URL, a nous de la transmettre par nos propres canaux. */
async function creerLienPaiement({ montant, devise = 'EUR', email, titre, note, reference }, deps) {
  const raison = blocageEcriture((deps || {}).env);
  if (raison) return { cree: false, raison };
  if (!(Number(montant) > 0)) return { cree: false, raison: 'montant nul ou negatif' };

  const input = {
    email: email || undefined,
    note: note || undefined,
    tags: ['CRM', 'regularisation'],
    visibleToCustomer: true,
    customAttributes: reference ? [{ key: 'Location', value: String(reference) }] : undefined,
    lineItems: [{
      title: titre || 'Régularisation de location',
      quantity: 1,
      requiresShipping: false,
      taxable: false,
      originalUnitPriceWithCurrency: { amount: String(montant), currencyCode: devise },
    }],
  };

  const data = await appel(M_DRAFT, { input }, deps);
  const bloc = data.draftOrderCreate;
  const msg = erreurs(bloc);
  if (msg || !bloc.draftOrder) return { cree: false, raison: msg || 'Shopify n a rendu aucun brouillon' };
  return {
    cree: true,
    id: bloc.draftOrder.id,
    nom: bloc.draftOrder.name,
    lien: bloc.draftOrder.invoiceUrl,
    // Rappel volontaire dans la reponse : ce lien n'est parti nulle part.
    envoye: false,
  };
}

/* Remboursement de caution, total ou partiel.
 * notify force a false : Shopify n'ecrit pas au client, c'est nous qui decidons quoi
 * dire et quand. Ne pas rendre ce parametre configurable. */
async function rembourserCaution({ orderId, montant, devise = 'EUR', gateway, parentTransactionId, note }, deps) {
  const raison = blocageEcriture((deps || {}).env);
  if (raison) return { rembourse: false, raison };
  if (!orderId) return { rembourse: false, raison: 'orderId absent' };
  if (!(Number(montant) > 0)) return { rembourse: false, raison: 'montant nul ou negatif' };
  // Shopify rembourse une transaction, pas une commande : sans la transaction d'origine
  // il ne sait pas quel moyen de paiement crediter.
  if (!parentTransactionId) return { rembourse: false, raison: 'transaction d origine absente' };

  const input = {
    orderId,
    currency: devise,
    note: note || 'Retenue sur caution (CRM)',
    notify: false,
    transactions: [{
      orderId,
      amount: String(montant),
      kind: 'REFUND',
      gateway: gateway || undefined,
      parentId: parentTransactionId,
    }],
  };

  const data = await appel(M_REFUND, { input }, deps);
  const bloc = data.refundCreate;
  const msg = erreurs(bloc);
  if (msg || !bloc.refund) return { rembourse: false, raison: msg || 'Shopify n a rendu aucun remboursement' };
  return { rembourse: true, id: bloc.refund.id, montant: Number(montant) };
}

function etatEcriture(env) {
  const raison = blocageEcriture(env);
  return { actif: !raison, raison, scopeRequis: 'write_orders' };
}

module.exports = { creerLienPaiement, rembourserCaution, blocageEcriture, etatEcriture, M_DRAFT, M_REFUND };
