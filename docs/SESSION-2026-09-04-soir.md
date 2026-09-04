# Session du 4 septembre 2026 (après-midi/soir) : fournisseurs, signature, abandons

Suite de `docs/SESSION-2026-09-04.md` (retours de Gauthier sur l'aperçu du 02/09, matin).
Cette session couvre trois chantiers distincts, tous déployés en prod pendant la session.

---

## 1. Fournisseurs SMS et Email

Lukas veut **SMSFactor** pour le SMS, Saad a choisi **Klaviyo** pour l'email. Comptes
demandés le 04/09, **pas encore créés**, donc rien ne part réellement.

- `sender.js` porte les deux adaptateurs. SMSFactor : endpoint fixe
  `https://api.smsfactor.com/send`, jeton Bearer, numéros normalisés vers le format
  `33...` (Airtable mélange `0781678469` / `+33618374396` / `06 61 84 56 00`), et un check
  du champ `status` du corps JSON (SMSFactor peut répondre HTTP 200 sur un échec logique).
- Klaviyo n'a **aucun endpoint d'envoi direct** : l'API ne fait que poser un événement sur
  le profil du client. **Un Flow doit être créé à la main dans Klaviyo** (déclenché par
  l'événement `Message CRM Exoboost`, sujet/corps = `{{ event.properties.subject }}` /
  `{{ event.properties.text }}`) une fois le compte prêt, sinon l'API répond 202 et rien ne
  part, sans que rien ne le signale.
- Variables `.env` à remplir quand les comptes existent : `SMS_KEY`, `EMAIL_KEY`
  (+ `EMAIL_KLAVIYO_METRIC` si le nom d'événement change).

### Mode test : redirection sûre

Saad a demandé un moyen de tester sur de vrais numéros sans jamais risquer un vrai client.
`SMS_TEST_NUMERO` / `WHATSAPP_TEST_NUMERO` / `EMAIL_TEST_ADRESSE` dans `.env` : si posée,
**tout** envoi sur ce canal est redirigé vers cette adresse, quel que soit le dossier
avancé, le vrai destinataire restant lisible dans le texte (`[TEST pour ...]`). Visible sur
`GET /api/envoi/etat`. Ne contourne pas `ENVOI_ACTIF`.

**Actuellement posé sur le VPS** : `SMS_TEST_NUMERO=+33689280413`,
`EMAIL_TEST_ADRESSE=gauthier.milla@gmail.com` (numéro/email de Gauthier, à sa demande — il
fait le test en situation). **Ne pas oublier de les retirer avant l'envoi réel.**

Un bug a été trouvé et corrigé pendant les tests : le toast de confirmation dans le CRM
affichait le VRAI numéro du client même quand le message était redirigé en test (le vrai
destinataire est calculé pour l'audit avant la redirection). Corrigé : le toast dit
maintenant clairement « TEST — redirigé vers vous ».

---

## 2. Système de signature de contrat (nouveau, en interne)

Gauthier (message du 04/09) : il n'a pas de système de signature, demande qu'on développe
« un système en interne, qui récupère les champs du CRM et remplit le contrat ». Un
arbitrage antérieur (fin août, `docs/sources/contrat-location-v6.md`) avait déjà tranché la
forme : **la plus simple possible, sans OTP, hébergée sur le CRM**.

**Construit et déployé** :

- `public/contrat-x-series-v13.html` : texte intégral du contrat V13 (20 articles, 14bis,
  3 annexes, tableaux compris), extrait automatiquement du docx source. **Pas encore relu
  mot à mot par un humain** — la structure est vérifiée, le contenu ne l'a pas été.
- `Rental.varsSignature()` (rental.js, partagé navigateur/serveur) : les 15 variables
  documentées. `date_naissance` et `numero_serie_batterie` (abandonnées par Gauthier)
  rendent un tiret, jamais un `{{motif brisé}}` visible par un vrai client.
- `Rental.remplirHtml()` : variante HTML-safe de `remplir()`, échappe chaque valeur avant
  insertion (une adresse client contenant `<` ne peut pas s'injecter comme balise).
- `public/signature.html` + `signature.js` : page publique (aucune session CRM), adressée
  par l'id Airtable de la LOCATION (`?loc=recXXX`), même principe que le reste de l'app.
  Défilement complet + 2 cases (lu / accepté) + bouton Signer, exactement le parcours
  décrit dans la Convention de preuve du contrat lui-même.
- `GET /api/signature-data/:id` et `POST /api/signature/:id` (server.js, déclarées AVANT le
  garde de session donc réellement publiques). L'empreinte SHA-256 est calculée
  **côté serveur**, jamais reçue du navigateur. Signer deux fois = 409, cocher une seule
  case = 400.
- 3 champs Airtable ajoutés (`Signature IP`, `Signature navigateur`, `Signature empreinte`)
  via `apply-signature-fields.js` — script étroit, ne touche pas aux autres champs en
  attente dans `add-airtable-fields.js`. Les 4 champs signature déjà prévus depuis le 22/08
  (`Signature statut`, `Signature envoyée le`, `Signature signée le`, `Contrat PDF`)
  existaient déjà dans le schéma mais étaient vides sur toutes les fiches.
- `{{lien_signature}}` résolu partout (avant : littéral et jamais rempli, ni côté
  planificateur ni côté composeur manuel).
- `test-signature.js` : 34 vérifications, dont un vrai cycle de signature sur une VRAIE
  location (remise en état après).

**Deux vrais bugs trouvés en ouvrant la page live** (pas seulement par les tests) :
`/rental.js` manquait de la liste des fichiers publics (le garde de session servait
`login.html` à la place, le navigateur essayait de l'exécuter comme script → erreur
« Unexpected token '<' ») ; `nom_prenom_locataire` doublait le prénom
(`{{Prénom}} {{Nom}}` alors que `Nom` porte déjà le nom complet). Les deux corrigés et
redéployés, vérifiés en live.

**Reste dû avant qu'un vrai client voie ça** :
1. Relecture juridique complète du texte extrait (Gauthier ou Saad).
2. Confirmation de Gauthier que « CRM hébergé, sans OTP » reste ce qu'il veut, maintenant
   qu'il demande la version complète.

---

## 3. Table ABANDONS (remplace l'attente du fichier Sheets de Gauthier)

Plutôt que d'attendre l'accès au Sheets de Gauthier, décision prise de construire notre
propre point de capture. Vérifié sur les vrais modèles Airtable : `SMS 0 - Relance` et
`Email 0 - Relance` n'utilisent que `{{prenom}}`, `{{modele}}` et `{{lien_checkout}}`.

- Table `ABANDONS` créée (`create-abandons-table.js`) : Prénom, Email, Téléphone, Modèle,
  Lien checkout, Date abandon, Relance envoyée le, Source. Séparée de LOCATIONS
  (raisonnement du matin : un abandon n'a ni commande ni paiement, et LOCATIONS est
  parcourue partout par du code qui ne doit pas reconnaître un faux dossier).
- `POST /api/abandon` (public, server.js) : écrit une ligne, valide `modele` +
  (email ou téléphone). `test-abandon.js` : 9 vérifications sur la vraie table.
- Enregistrée dans `TABLES` de server.js, visible via `/api/bootstrap`.

**Reste dû, rien n'est branché en amont** :
1. `eligibility-check.liquid` (thème Shopify **live**) doit appeler ce endpoint. Pas fait,
   volontairement : c'est un fichier client-facing en prod, attend confirmation avant d'y
   toucher.
2. Le planificateur (`public/scheduler.js`, fonction `messagesDus()`) ne lit que
   LOCATIONS aujourd'hui. Il faut lui ajouter la lecture d'ABANDONS pour que les relances
   se mettent réellement en file.

---

## 4. Déploiements de la session

Cinq déploiements, tous verts, tous vérifiés en live après coup :
`deploy-20260904-1037` (fournisseurs + mode test), `deploy-20260904-1109` (toast TEST),
`deploy-20260904-1146` (système de signature v1), `deploy-20260904-1150` (2 bugs signature
corrigés), `deploy-20260904-1218` (table ABANDONS). Retour arrière : `bak-<tag>` sur le VPS.

## 5. Ce qui reste ouvert

- **Gauthier** : relecture juridique du contrat V13 extrait ; confirmation de l'approche
  signature (simple, sans OTP) ; accès Sheets devenu optionnel maintenant qu'ABANDONS
  existe, mais toujours utile s'il a d'autres champs qu'on ignore.
- **Lukas / Saad** : création des comptes SMSFactor et Klaviyo (bloque tout envoi réel).
- **Saad** : go pour brancher `eligibility-check.liquid` sur `POST /api/abandon`.
- **Technique** : `messagesDus()` doit lire ABANDONS ; retirer `SMS_TEST_NUMERO` /
  `EMAIL_TEST_ADRESSE` du `.env` VPS une fois les tests de Gauthier terminés.
