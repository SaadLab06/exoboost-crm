# CRM Locations Exoboost

Front séparé au-dessus de la base Airtable « CRM Locations EXOBOOST » (app7tXpjXMPS5vRni).
3 écrans : Planning du parc, Pipeline des locations, Fiches clients. Envoi SMS manuel assisté (texte prérempli + copier + log dans COMMUNICATIONS).

## Déploiement sur le VPS

Prérequis : Node.js 18+.

```bash
# 1. Copier le dossier sur le VPS, par ex. /opt/exoboost-crm
cd /opt/exoboost-crm
npm install

# 2. Configurer
cp .env.example .env
nano .env   # coller la clé API Airtable (token personnel avec accès à la base)
```

Créer le token sur https://airtable.com/create/tokens avec les scopes
`data.records:read`, `data.records:write` et l'accès à la base « CRM Locations EXOBOOST ».

```bash
# 3. Lancer
node server.js
# ou en service : pm2 start server.js --name exoboost-crm
```

## Caddy (reverse proxy)

Ajouter au Caddyfile puis `systemctl reload caddy` :

```
crm.exoboost.fr {
    reverse_proxy localhost:3010
}
```

`APP_USER` / `APP_PASS` dans le `.env` activent une protection par mot de passe (recommandé).

## Workflow SMS (manuel, V1)

1. Ouvrir une location (planning ou pipeline).
2. Choisir le modèle de SMS : le texte se remplit avec le prénom, le modèle, les dates, le point relais.
3. Copier, envoyer depuis le téléphone, puis « Marquer envoyé » : le message est loggé dans COMMUNICATIONS et visible sur la fiche client.

## V2 prévue

Automatisations n8n (création de location depuis Shopify, rappels J-24h, escalade retard, webhook Yousign), WhatsApp Business API, suivi colis par API transporteur.

## Synchro Shopify → Airtable

`shopify-sync.js` lit les commandes Shopify (GraphQL Admin API, 60 derniers jours) et
alimente CLIENTS + LOCATIONS. Déclenchée par le bouton **Actualiser** du CRM
(`POST /api/sync-shopify`), par `SYNC_INTERVAL_MIN` (toutes les N minutes) ou à la main :

```bash
node shopify-sync.js        # premier run de contrôle
node test-sync.js           # auto-test du mapping (sans réseau)
```

Règles : clé d'idempotence = `N° commande` ; en création la fiche est remplie
(Référence, Client, Modèle, dates, durée, prix, caution, Notes, Étape = « 1. Commande ») ;
en mise à jour seuls les champs **vides** sont complétés — les saisies manuelles (Étape,
Notes, Machine envoyée…) ne sont jamais écrasées. Exception : une commande annulée côté
Shopify passe en « Annulée ». Les clients sont rapprochés par Email puis par Nom.

`.env` : `AIRTABLE_API_KEY` doit avoir `data.records:write` (le token lecture seule du CRM
ne suffit pas) ; côté Shopify, soit `SHOPIFY_ACCESS_TOKEN`, soit `SHOPIFY_CLIENT_ID` +
`SHOPIFY_CLIENT_SECRET` (app Dev Dashboard, scopes `read_orders`, `read_customers`,
accès « Protected customer data » activé sinon nom/email/téléphone arrivent vides).
