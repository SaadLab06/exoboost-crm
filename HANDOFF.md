# CRM Exoboost — état au 21 août 2026

Reprise de contexte pour une nouvelle session. Lire en entier avant de toucher au code.

> **11/09, pas de doc de session dediee, lire le log git (`git log --oneline` depuis
> `9cccedd`) et la memoire Claude (`project_crm_etat_des_lieux_next.md`,
> `project_crm_drive_photo_upload.md`).** En resume, tout deploye (`deploy-20260911-1105`) :
> pop-up client reordonne/nettoye selon la demande de Gauthier, journal d'actions qui bouge
> enfin la colonne du pipeline (dossiers 1011/1019), pieces jointes reelles sur les mails
> 7/8/9, portail public Lumecav avec QR code (etat des lieux sans compte CRM), et upload de
> photo direct vers Drive depuis le questionnaire. Seul point encore ouvert : dossier 1011,
> validation du rachat (aucune UI de validation proposee/approuvee n'existe, a definir avec
> Gauthier avant de construire).
>
> **Le plus récent avant ça : `docs/SESSION-2026-09-09.md`.** Retours de Gauthier des 08 et
> 09/09 traités et déployés : la colonne du pipeline est calculée et le volet dit désormais
> pourquoi, un outil place un dossier dans n'importe quelle colonne pour dérouler le process
> en test, sept textes de modèles corrigés, et les pièces jointes des mails existent enfin
> (champ `Modèle` sur COMMUNICATIONS, guides dans `pj/`). Deux choses vérifiées plutôt que
> supposées : le tracking de liens de Brevo ne peut PAS être désactivé (trois contournements
> testés, tous échoués), et « l'ancien CRM » de Gauthier est une fausse alerte, les 15 vraies
> locations sont déjà dans le CRM. **La section 5 est le brief du chantier suivant : les
> questionnaires d'état des lieux (étapes 4 et 10) et la génération de PDF, rien n'existe.**
>
> Avant cela : `docs/SESSION-2026-09-04-soir.md`. Trois chantiers, tous
> déployés en prod (5 déploiements, tous vérifiés en live) : fournisseurs SMS (SMSFactor)
> et Email (Klaviyo) câblés mais sans compte encore, avec un mode test qui redirige tout
> envoi vers un numéro/email à nous (posé sur le VPS avec les coordonnées de Gauthier) ;
> système de signature de contrat en interne (page publique, contrat V13 intégral, preuve
> SHA-256/IP/UA côté serveur), **relecture juridique du texte encore due** ; table
> ABANDONS créée nous-mêmes plutôt que d'attendre le Sheets de Gauthier, mais **pas encore
> branchée** au thème Shopify ni au planificateur de relances. Deux bugs réels trouvés en
> ouvrant la page live (pas seulement par les tests) et corrigés.
>
> Avant cela : `docs/SESSION-2026-09-04.md` (matin), les 7 retours de Gauthier sur
> l'aperçu du 02/09 appliqués : point relais, déclenchement livraison, lien état des lieux,
> MAIL 4, MAIL 10 à J+10 ouvrés, numérotation SMS. Airtable portait alors 20 modèles.
>
> Avant cela : `docs/SESSION-2026-09-02.md`, sections 8 à 13 : contrat V13 et CGV V5 devenus
> la référence juridique, renumérotation V15 injectée dans Airtable.

---

## 1. Ce que c'est

CRM de location d'exosquelettes, Express + Airtable, déployé en Docker sur un VPS Hostinger.
Il lit les commandes Shopify et les pousse dans Airtable, et sert une interface de suivi.

- **Code** : `E:/Saad/shopify/crm-exoboost/` — git, remote `github.com/SaadLab06/exoboost-crm` (privé), branche `master`
- **Live** : https://exoboost.srv1048592.hstgr.cloud
- **Base Airtable** : `CRM Locations EXOBOOST` — `app7tXpjXMPS5vRni`, 7 tables (ABANDONS ajoutée le 04/09)
- **Boutique Shopify** : `exoskeletonworld`
- Dernier commit à la rédaction : `f4390af`

Le thème Shopify est un projet séparé, dans `E:/Saad/shopify/full store files/`. **Toujours éditer
`full store files/`, jamais `current/`** : seul le premier est déployé. Demander à l'utilisateur de
puller depuis l'admin Shopify avant d'éditer, il modifie les fichiers en direct dans l'admin.

---

## 2. Accès (valeurs jamais dans git)

| Quoi | Où | État |
|---|---|---|
| Airtable PAT, Shopify creds, basic auth | `crm-exoboost/.env` (gitignored) | OK |
| Airtable, niveau de permission | compte utilisateur sur la base | **`create`** depuis le 21/08, l'écriture de schéma marche |
| Shopify Admin API | app « CRM Sync », client credentials | **lecture seule** : `read_orders`, `read_customers` |
| SSH VPS | alias `exoboost` dans `~/.ssh/config`, clé `~/.ssh/exoboost_vps` | OK, sans passphrase |
| n8n `srv1048592` (webhook `/webhook/rent`) | **SSH**, conteneur `root-n8n-1` | **OK depuis le 24/08.** `ssh exoboost "docker exec root-n8n-1 n8n list:workflow"`. Le MCP `n8n-exoboost` demande un OAuth impossible en session non interactive, la voie SSH le remplace |
| n8n `srv1116452` | MCP `n8n-mcp` (user) | connecté mais **ce n'est pas la bonne instance** (17 workflows perso/ExoWatch, pas de webhook rent), ne rien y chercher. Revérifié le 24/08, toujours vrai |

Empreinte SSH vérifiée hors bande : `SHA256:t3tSuwXLQtlK1dJt0cyfhwupP/d2E9pxHPLprRP5/MM`.
Si SSH crie que la clé a changé, vérifier via la **Web console Hostinger**
(`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) avant de toucher `known_hosts`.

---

## 3. Déploiement — le piège principal

**`/opt/exoboost-crm` sur le VPS n'est PAS un dépôt git.** Il a été déposé par SFTP. `git pull` n'y
fonctionne pas. Le Dockerfile ne copie qu'une liste explicite : `package*.json`, `server.js`,
`shopify-sync.js`, `sender.js` et `public/`. **Tout fichier require par `server.js` doit y figurer**,
sinon le conteneur boucle sur un crash au démarrage. Un garde-fou 0 dans `deploy.sh` le vérifie
depuis le 24/08, avant même de toucher au VPS.

**Déployer = `./deploy.sh`, jamais un scp à la main.** Exigé par l'utilisateur le 22/08 après un
déploiement raté. Le script refuse un arbre git sale, sauvegarde `public/` sur le VPS, envoie les
fichiers, rebuild, puis pose un tag `deploy-AAAAMMJJ-HHMM`. Chaque état en production correspond
donc à un commit taggé.

```bash
# retour arrière : restaurer la dernière sauvegarde puis rebuild
ssh exoboost "cd /opt/exoboost-crm && ls -d public.bak-* | tail -1"
ssh exoboost "cd /opt/exoboost-crm && cp public.bak-XXXX/app.js public.bak-XXXX/styles.css public/ \
  && docker compose -f docker-compose.vps.yml up -d --build"
```

**Un changement visuel ne se déploie qu'après validation de l'utilisateur sur son écran.**
Les tests vérifient la logique et la géométrie, pas le rendu : le 22/08, des étiquettes de noms
posées à côté des barres passaient tous les tests et rendaient le planning illisible.

La machine fait tourner **11 conteneurs**, dont le n8n de production, Traefik et le CRM cbdoo.
**Ne jamais toucher autre chose que `exoboost-crm`.** Même règle à l'intérieur de n8n : ce
conteneur porte **164 workflows**, en grande majorité ceux d'autres clients. Un seul nous
concerne, `djRbLzaS8xdrVPY9`. Il y a aussi une instance **Evolution API** (`evolution-api-uwjz-api-1`)
qui envoie déjà du WhatsApp pour le workflow rent, voir `TODO.md` paquet 3.

Vérifier après déploiement en s'authentifiant puis en appelant `/`, `/app.js` et `/api/bootstrap`.

---

## 4. Décisions d'architecture à ne pas défaire

**Une rallonge est une autre location.** Le champ `Prolongation de` d'une LOCATION pointe sur la
location d'origine. L'échéance réelle est donc la fin de la **dernière rallonge**, pas `Date fin prévue`.
Exemple réel : #1005 finit le 10/08 et a été rendue le 18/08 — soit 8 jours de retard en apparence —
mais elle est rallongée jusqu'au 21/08, donc **0 jour de retard**, rendue 3 jours en avance. Calculer
le retard sur `Date fin prévue` facturerait 8 jours à tort. Verrouillé par `test-location.js`.

**Les incidents n'ont pas de table.** Ce sont les lignes de `CONTROLES ENTRETIENS` avec `Type = Incident`.
Cette table portait déjà Date, Description, Photos, Coût, Machine et Location. Onglet Entretien et
onglet Incidents = deux vues filtrées de la même table. `Résolution` et `Montant` sont volontairement
absents, Lukas les a mis en seconde phase.

**`Type caution` (Complète / Réduite) n'est pas stocké**, il se déduit d'`Option Sérénité` et le CRM
l'affiche. Deux sources de vérité pour la même information finissent toujours par diverger.
**`Montant Option Sérénité` est stocké**, lui, parce que c'est un prix : une commande doit garder le
tarif du jour même s'il change ensuite.

**Le tarif suit le variant facturé, pas l'attribut `Modele`.** Cet attribut est réécrit à la main.
Cas réel #1006 : `"Hypershell X Carbon (surclassement du a rupture de stock modele X Pro)"` alors que
le client a payé un Pro. Un surclassement ne doit pas changer ce qui est facturé.

**La synchro ne remplit que les champs vides** en mise à jour. Elle n'écrase jamais une saisie
manuelle (Étape, Notes, Machine). Clé d'idempotence : `N° commande`.

---

## 5. Pièges rencontrés, à ne pas refaire

**`String.replace(from, to)` corrompt `$$`.** Dans une chaîne de remplacement, `$$` est la séquence
d'échappement d'un `$` littéral. Deux patchs ont ainsi transformé `$$('[data-x]')` en `$('[data-x]')`,
donc `forEach` sur un élément unique, donc TypeError à chaque enregistrement — cassé en production
pendant plusieurs heures. **Toujours passer une fonction : `s.replace(from, () => to)`.**
`test-selectors.js` échoue si le cas revient.

**Un hook bloque l'écriture de tout fichier contenant `.innerHTML`.** Les vues Parc, Entretien et
Incidents sont donc construites en DOM (`el()` + `textContent`), ce qui est de toute façon plus sûr.
Les parties anciennes du fichier utilisent encore des templates avec `esc()` — ne pas mélanger les
deux styles dans une même fonction.

**Un heredoc bash mange un antislash, meme entre quotes.** `python - <<'PYEOF'` devrait etre
litteral, il ne l'est pas ici : `\\n` arrive a Python comme `\n`, que Python transforme
en vrai retour a la ligne. Le 23/08 cela a coupe un `console.log('...')` en deux lignes et casse
le fichier de test. Meme famille que le piege `$$` plus haut. **Ne jamais faire passer un antislash
par un heredoc** : utiliser l'outil Edit, ou un jeton de remplacement (`chr(92)`, un placeholder
puis `.replace()`), ou reecrire le code sans antislash du tout (`console.log('')` sur sa propre ligne).

**Ne jamais utiliser Playwright ni aucun rendu navigateur.** Règle explicite de l'utilisateur, les
captures coûtent énormément de tokens. Vérifier en lisant le HTML/CSS produit, avec grep, ou avec les
tests. Une seule capture, et seulement si elle est demandée dans le message même.

**`rtk` intercepte `grep`** et renvoie un format maison qui casse les scripts. Préférer l'outil Grep
ou un script node pour tout traitement automatisé.

**Airtable limite à 5 requêtes/seconde par base.** Enchaîner les suites de tests provoque des échecs
transitoires sur `/api/bootstrap`. Relancer avant de conclure à un bug.

---

## 6. Ce qui est construit et en ligne

Onglets : **Planning, Pipeline, Clients, Parc, Entretien, Incidents**.

- **Page de connexion** (`public/login.html`) avec session cookie signée HMAC-SHA256, 12 h, HttpOnly +
  Secure + SameSite=Lax. Le secret dérive du mot de passe : changer `APP_PASS` révoque toutes les
  sessions. Blocage 15 min après 8 échecs par IP. Remplace l'ancienne popup basic auth.
- **Parc** : tableau du parc, fiche machine éditable, colonnes calculées depuis les liens Airtable
  (nb de locations, dernière location cliquable, dernier entretien). « Dernier entretien » ne compte
  que `Nettoyage` et `Réparation` — un contrôle est une inspection, pas un entretien.
- **Entretien** : historique + saisie reprenant le questionnaire d'inspection en 7 points déjà présent
  dans la table, replié dans un `<details>`.
- **Incidents** : registre filtrable « ouverts uniquement », saisie avec lien photos.
- **Volet location** : N° de série, loyer initial, Option Sérénité et son montant, caution, type de
  caution calculé, échéance réelle, jours de retard (écrits dans Airtable à chaque enregistrement pour
  ne pas se périmer), loyer final.
- **Bloc message** : 4 canaux (SMS, Email, WhatsApp, Appel), modèles filtrés par canal, texte éditable,
  bouton **Programmer** qui enregistre en `À envoyer` avec sa date prévue — c'est la demande de Lukas
  de voir les messages avant leur envoi.
- **Fiche client** : adresse (remplie automatiquement par la synchro) + bloc conditions d'éligibilité.
- **Synchro** : `Option Sérénité` et son montant remplis rétroactivement sur les 11 commandes.

**12 champs créés dans Airtable** le 21/08 via `add-airtable-fields.js` (idempotent, `--apply` pour
écrire). Contrôle de non-régression fait : rien de renommé, supprimé ni retypé.

N° de série saisis (fournis par Lukas) : Go 1 `002020557SHGX400WNYL00`, Go 2 `002010257SHGX400WNYL00`,
Carbon 1 `002020357NHCX800WGTX00`.

---

## 7. Tests

```bash
node test-selectors.js   # aucun $() utilisé comme collection
node test-schema.js      # chaque nom de champ et valeur de select existe dans la base en ligne
node test-location.js    # rallonges, échéance réelle, jours de retard
node test-parc.js        # colonnes calculées du parc
node test-auth.js        # 20 cas : sans session, mauvais identifiants, cookie falsifié, expiré
node test-write.js       # 18 écritures RÉELLES sur la base puis remise en état complète
node backup-airtable.js  # schéma + tous les enregistrements -> backups/
```

**Toujours lancer `backup-airtable.js` avant toute modification de schéma.**
`test-write.js` écrit vraiment dans la base puis restaure — vérifié, aucune donnée altérée.

---

## 8. Ce qui reste

### Bloqué sur Lukas
- **Pénalité de retard par jour et tarif journalier d'une rallonge.** Sans ça, `Loyer final` reste un
  champ vide. C'est le dernier point de sa propre demande qui n'est pas terminé.
- Les 5 N° de série manquants : Pro 1, Pro 2, Carbon 2, Ultra 1, Ultra 2.
- Les modèles de messages Email : `MODELES MESSAGES` contient 11 SMS et **0 Email**. Le bloc mail
  fonctionne mais n'a rien à proposer. C'est du contenu, pas du code.

### Bloqué sur une décision de l'utilisateur
- ~~**Accès n8n `srv1048592`.**~~ **Débloqué le 24/08 par SSH**, plus par le MCP. Le workflow est
  `djRbLzaS8xdrVPY9`, « exoboost rent », actif, il sert `/rent` et `/pre-order`. Il écrit dans
  **Google Sheets, pas dans Airtable** : les 6 champs d'éligibilité sont vides parce que rien
  ne les a jamais écrits. `submissionId` existe en sortie du nœud Code et disparaît dans
  `Edit Fields`, donc un nœud Airtable branché **sur le nœud Code** récupère la clé de jointure
  gratuitement (`submissionId` = attribut `Ref` de la commande Shopify). Détail complet dans
  `TODO.md` section E. Reste à trancher : les mensurations d'une 2e location s'écrasent ou non
  (la synchro ne remplit que les champs vides), et `Contre-indications` n'est **pas** dans le
  payload du thème, seulement le booléen `eligibilityDeclarationAccepted`.
- **Créneaux réservés du thème** (`blocked_go/pro/carbon/ultra`, vides) : ce n'est **pas** une demande
  de Lukas, c'est un reste de travaux antérieurs. Le site ignore le stock et accepterait une commande
  de trop. Soit on maintient la liste à la main, soit on la calcule depuis le CRM — l'utilisateur n'a
  pas encore tranché, ne rien construire sans son accord.

### Côté utilisateur / équipe, dans les admins
- Supprimer la fiche client Shopify en double `10251746836643` (0 commande) une fois que François
  Collardey confirme voir sa commande. **La commande #1014 est réparée** et vérifiée.
- #1014 est encore `Unfulfilled`, échéance dépassée, location du 21 au 23 août.
- Dans Airtable : Go 1, Go 2 et Pro 2 sont marquées `En location` sans aucune location rattachée.
- 7 locations sur 11 n'ont pas de machine attribuée — le planning ne peut pas détecter les conflits.

---

## 8bis. Reprise du 21/08 au soir — par où commencer

1. **Vérifier le MCP `n8n`** (nouveau, niveau projet) : chercher le workflow du webhook `/webhook/rent`.
   S'il n'y est pas, c'est encore la mauvaise instance — la bonne est `srv1048592`.
2. **Tâche en cours : câbler l'éligibilité.** Ajouter au workflow rent une écriture Airtable
   (base `app7tXpjXMPS5vRni`) : stocker le payload (âge, taille, poids, contre-indications,
   conditions d'usage, horodatage) avec `submissionId` = attribut `Ref` de la commande Shopify.
   La synchro CRM fait déjà la jointure côté lecture. **Avant de toucher : backup-airtable.js,
   plan, montrer le plan.** Trancher aussi : pour une 2e location d'un même client, les mensurations
   doivent-elles s'écraser ? (la synchro actuelle ne remplit que les champs vides).
3. **Lukas** : un message lui a été rédigé (pénalité/jour, tarif rallonge, 5 N° de série, modèles
   email). Attendre ses réponses pour `Loyer final`.
4. **Créneaux réservés** : guide donné à l'utilisateur (Theme settings, « Dates indisponibles »,
   format `YYYY-MM-DD:YYYY-MM-DD` séparés par virgules ; bloquer un jour seulement si les DEUX
   machines du modèle sont louées). Proposition en attente : générer les 4 chaînes depuis Airtable.
5. **Dimanche** : vérifié dans le code, aucune règle ne bloque le dimanche dans le configurateur.
   Gauthier doit confirmer côté logistique. Rien à changer si les lockers font l'affaire.
6. **Style de réponse : messages courts et directs.** L'utilisateur l'a exigé le 21/08.

## 8ter. Sources — les documents de Lukas

Convertis en markdown dans `docs/sources/`, originaux `.docx` dans `docs/sources/original/`.
Les lire avant de dire qu'une information manque : le 23/08, les modèles email ont été
réclamés à Lukas alors qu'ils étaient déjà écrits dans ces documents.

| Fichier | Ce qu'il contient |
|---|---|
| `original/pipeline-locations-exoboost-v15.html` | **LA SPEC depuis le 30/08.** Pipeline 13 étapes, mockup + bloc « connexions à construire » par étape. Règle absolue de Lukas : ce que le HTML représente ne doit pas changer, implémenter étape par étape. Supersède `pipeline-v11.md` et les PDF `lukas-process/` là où ils divergent |
| `questionnaire-etat-des-lieux-retour.md` | Questionnaire séquentiel état des lieux retour (détail de l'étape 10 du v15), verbatim du docx du 30/08 |
| `contrat-x-series-v13.md` | **LE CONTRAT depuis le 02/09.** Un seul document pour les 4 modèles, 15 champs de fusion (Gauthier : « faut juste changer les champs pour modèle »). Supersède le V6. Contient la table champ par champ avec sa source CRM, les 2 variables sans source (`date_naissance`, `numero_serie_batterie`), le piège `{{date_signature }}` avec son espace, et la contradiction art. 14bis contre l'escalade supprimée du pipeline v15 |
| `cgv-v5.md` | **LES CGV depuis le 02/09.** Remplacent celles du 01/09. Aucun montant ne bouge, `test-cgv.js` passe tel quel. 5 écarts textuels : art. 2.2 perd la fenêtre de 24h avant pénalité, la rétractation location part de la validation de commande, la médiation de la consommation et l'encadré garanties légales D.211-2 sont supprimés (obligations légales, à signaler), délai B2B ramené à 30 jours fin de mois |
| `contrat-location-v6.md` | Contrat V6, **obsolète (Lukas 30/08, remplacé par le V13 le 02/09)**, gardé pour contexte. En bas du fichier : les arbitrages rendus par WhatsApp (retard = tarif 1j dérivé du 2j donc grille v15 ok, signature simple sans OTP, pas de retenue batterie, 25 € = location d'une batterie supplémentaire, dépôts = ceux du checkout) |
| `email-templates-v3.md` | 10 modèles email, objet + corps verbatim + déclencheur + variables. Les textes inline du v15 priment en cas d'écart |
| `whatsapp-templates-v2.md` | 13 messages WhatsApp, corps verbatim + déclencheur, plus les contraintes Meta |
| `automation-proposal-v1.md` | Le mapping déclencheur par déclencheur, les 3 points à trancher, le travail côté Shopify |

`automation-proposal-v1.md` est **partiellement périmé** : il propose Brevo + Supabase, or on a
construit Airtable + Express. L'avertissement est en tête du fichier. Ce qui reste valable :
le mapping des déclencheurs, le fait que Chronopost n'a pas de webhook push (il faut interroger),
et surtout que **le débit d'un jour supplémentaire est impossible tel qu'écrit** dans le contrat
et les emails de retard : Shopify ne conserve pas la carte. On retient sur la caution déjà payée
et on envoie un lien de paiement pour le reste. Le contrat et les emails devront être reformulés.

Non encore dépouillés, dans `C:/Users/LENOVO/Downloads/shopify-docs/` : `Grille_Tarifaire_Scenarios_V1`,
`pipeline-v11-build-plan`, `pipeline`, `pricing-suggestion`.

---

## 8quater. Architecture ajoutee le 23/08

**`public/rental.js` est partage entre le navigateur et le serveur.** Enveloppe UMD, pas
d'etape de build : `<script>` cote navigateur (charge AVANT app.js dans index.html),
`require()` cote serveur. Il porte STEPS, CLOSED, RENDUES, TARIFS, et surtout le calcul
de l'echeance reelle avec rallonges. `app.js` ne garde que des passe-plats qui lui
fournissent `DB.LOCATIONS`. **Ne pas recopier une de ces fonctions ailleurs.**

**`public/scheduler.js` est une fonction pure.** `messagesDus(locations, communications,
maintenant)` ne lit ni horloge, ni base, ni DOM. C'est ce qui permet de tester un 3e jour
de retard sans attendre trois jours. Toute nouvelle regle de relance va la, pas dans
server.js, qui ne fait que lire et ecrire.

**Le moteur met en file, il n'envoie pas.** `RELANCES_INTERVAL_MIN` dans `.env`, coupe par
defaut. `POST /api/relances?dry=1` montre ce qu'un passage proposerait sans rien ecrire.
Aucun fournisseur d'envoi n'est configure : `.env` ne contient qu'Airtable et Shopify.

**`deploy.sh` envoie une liste EXPLICITE de fichiers.** Un nouveau fichier dans `public/`
ne part pas tout seul. Le 23/08 rental.js et scheduler.js ont failli manquer alors que
server.js les require : le conteneur aurait boucle sur un crash. Une etape 2b verifie
desormais chaque `require('./...')` sur le VPS avant le rebuild, mais **il faut quand
meme ajouter tout nouveau fichier a la ligne scp.**

**Une option de single select ne s'ajoute pas par l'API de schema.** Le PATCH renvoie un
422 qui parle a tort de changement de type, meme en renvoyant les choix existants avec
leur id et leur couleur. La voie qui marche est `typecast: true` a l'ecriture d'un
enregistrement : Airtable cree l'option manquante. Voir `seed-modeles.js`.

---

## 8quinquies. Ce qui a ete construit le 24/08

Six commits. Les paquets 1 a 6 sont clos cote code, le 7 volontairement pas commence.
16 suites de tests. Detail dans `TODO.md`, ce qui reste est en section F.

**Trois modules coupes par defaut, tous sur le meme modele : deux verrous, transport
injectable, et des tests qui ne laissent sortir aucun octet.**

- `sender.js` — envoi email, SMS, WhatsApp. `ENVOI_ACTIF=1` plus un fournisseur configure.
  WhatsApp n'a besoin d'aucune inscription, l'Evolution API du VPS sert deja au workflow n8n
- `shopify-write.js` — lien de paiement et remboursement de caution. `SHOPIFY_ECRITURE=1`
  plus le scope `write_orders`, que l'app n'a pas. **Jamais execute contre Shopify.**
  Formes GraphQL verifiees par introspection de la vraie API, pas recopiees d'une doc
- `suivi.js` — La Poste Suivi v2. Lecture seule, donc un seul verrou, la cle

**Deux bugs trouves par les VRAIES DONNEES, pas par les tests.** C'est la lecon du jour :
les suites passaient au vert dans les deux cas.

1. La regularisation comparait le loyer a `Prix total`. Or `Prix total` = `Prix location` +
   `Caution` sur les onze locations. Elle annoncait un trop-percu de 600 euros sur chacune.
   Le test passait parce que sa location fictive portait `Prix total` = `Prix location`, ce
   qui n'arrive jamais. **Les fixtures des tests d'argent sont maintenant de vrais chiffres.**
2. La chronologie declarait #1017 « echeance depassee » le jour meme de sa fin, alors que le
   planificateur ne relance qu'a J+1, et reclamait encore la signature de #1005, rendue
   depuis six jours.

**Piege de deploiement evite.** `server.js` require `sender.js`, que le Dockerfile ne copiait
pas : le conteneur aurait boucle sur un crash, exactement le cas `rental.js` du 23/08.
L'etape 2b de `deploy.sh` ne l'aurait pas vu, elle verifie le disque du VPS et pas l'image.
Un garde-fou 0 compare desormais les `require` de `server.js` a la ligne `COPY` du Dockerfile,
avant tout acces au VPS. Le Dockerfile part aussi au scp, sinon le rebuild utilise l'ancien.

**Apres un envoi reussi, plus rien ne peut rattraper le message.** L'endpoint marque ensuite
la ligne « Envoyé » dans Airtable, et cette ecriture peut echouer : Airtable limite a 5 requetes
par seconde et l'endpoint en a deja fait trois. Un `catch` unique aurait rendu 500, le CRM aurait
affiche « Non envoyé » et reactive le bouton, et le client aurait recu le message DEUX fois.
D'ou un `catch` separe qui rend **207** avec `traceEcrite: false` : l'envoi a reussi, seule la
trace manque. Cote CRM le bouton **reste desactive** dans ce cas. **Ne jamais fusionner ces deux
catch.** L'ordre general a retenir : tout ce qui peut echouer doit echouer AVANT l'envoi, et ce
qui vient apres ne doit jamais ressembler a un echec d'envoi.

**`replaceChildren()` n'accepte QUE des noeuds.** Un tableau la fait lever, un `null` y devient
le texte « null » affiche a l'ecran. `el()`, lui, aplatit et filtre. Les deux se ressemblent assez
pour qu'on melange les deux regimes : `slot.replaceChildren(a, b ? c : null, liste.map(...))` a
l'air correct et casse. Etaler et filtrer : `replaceChildren(...[a, b, ...liste].filter(Boolean))`.
Trouve le 24/08 par `test-rendu.js` sur les deux seules fonctions ecrites ce jour-la ; tous les
appels anterieurs du fichier etaient corrects.

**`test-rendu.js` execute le vrai code de rendu avec un faux `document` d'une quarantaine de
lignes.** C'est la seule verification possible du DOM sans navigateur, qui reste interdit. Son
`replaceChildren` est volontairement STRICT et leve exactement la ou le vrai DOM leverait :
c'est ce qui a attrape le bug ci-dessus. **Ne pas assouplir ce controle.** Il ne juge pas
l'apparence, seulement que le code tourne et que le texte attendu sort ; le rendu reste a
regarder a l'oeil. `node --check` ne remplace pas ce test : il verifie la syntaxe, pas qu'une
fonction appelee existe.

**`rental.js` a grossi et c'est voulu.** Il porte maintenant la signature, la chronologie, ce
qui attend quelqu'un, et la regularisation. Chaque montee a la meme raison : la regle etait
coincee dans `app.js` alors que le serveur en avait besoin. `PAIEMENTS_VALIDES` y est monte
aussi, `scheduler.js` le lit au lieu d'en garder une copie.

---

## 8sexies. Le 30/08 : le pipeline v15 devient la spec, premiers cablages

**Spec of record** : `docs/sources/original/pipeline-locations-exoboost-v15.html` (13 etapes) +
`docs/sources/questionnaire-etat-des-lieux-retour.md`. Regle absolue de Lukas : ce que le HTML
represente ne change pas, on implemente etape par etape. Redesign de forme autorise
(« for design purposes, but the content must be the same »).

**Fait ce jour, tout en LOCAL, rien n'est deploye :**
- Onglet Pipeline : 13 colonnes v15 (`ETAPES_V15` + `versV15`, mapping d'affichage, le champ
  Étape garde les anciens noms), cartes au format du bloc v15 (pastilles + horodatages +
  MAIL/SMS depliables sur `Contenu`), puces de phase avec point rouge « bloquants »,
  colonnes vides amincies, legende sous le board.
- Audit /impeccable : contrastes (grey-400 -> #646a80, encres ok/danger), focus clavier
  partout, roles ARIA onglets + drawer, tokens d'etat dans styles.css.
- **Argent, arbitrage Lukas 30/08** : jour de retard = tarif 1j derive du 2j, soit la grille
  v15 etape 8 (Go 65 · Pro 85 · Carbon 120 · Ultra 170). `TARIFS.jour` mis a jour partout
  (rental.js + copie-tripwire de test-extensions). Plus de retenue batterie non chargee ;
  25 € = prix de LOCATION d'une batterie supplementaire (offre a part, pas encore dans le CRM).
- Mise en demeure J+5 REACTIVEE (v15 etape 8) : regle `demeure J+5` dans scheduler.js avec
  `valeur_remplacement` + `jours_retard` ; modeles Email 4ter et Email 9BIS ajoutes a
  seed-modeles.js. **Le seed --apply n'a PAS ete lance : accord requis avant d'ecrire en base.**
- `VALEURS_REMPLACEMENT` (grille v15 : 720/832/1279/1500) et `BAREME_ART12` charges dans
  rental.js. **Ecart signale : FLOTTE porte 799/999/1399/1899 (prix Shopify 25/08), a trancher.**
- Contrat V6 obsolete (Lukas). Signature = la plus simple possible, sans OTP, page CRM.
  Nouveaux contrats par modele : en attente de relecture Lukas.
- Maquette partageable : `node build-share-crm.js` -> `crm-pipilinefix.html` (gitignore).
  Presentation de la spec : `docs/pipeline-locations-v15-redesign.html` (contenu v15 verbatim,
  verifie par script, 704 segments).

**En attente de reponses (ne pas re-demander, deja pose) :** les 10 questions du message
WhatsApp (drive, chronopost, sms, avis, eligibilite, rallonge...), la case de renonciation
aux 14 jours (Gauthier), les nouveaux contrats, les textes MAIL 2bis/2ter. `test-location.js`
casse AVANT les travaux du jour (rental.js non commite du 27/08 ou fixture perimee), a reparer.

### Décision de Lukas, 24/08 : aucun SMS automatique

Mot pour mot : *« don't send any automatic sms for now. »*

Cela confirme le montage au lieu de le changer : le moteur met en file et n'envoie rien,
`ENVOI_ACTIF` est absent de `.env`, aucun fournisseur n'est configuré. **Ne pas relancer le sujet
du choix d'un fournisseur email ou SMS**, il est explicitement repoussé. Les adaptateurs restent
écrits et testés, coupés.

Attention : cela ne règle pas le piège du backlog. Voir `TODO.md` F7, 32 messages attendent,
dont 11 pour un seul client.

### Règle absolue, posée le 24/08 : ne rien changer sur le VPS sans accord

**Lecture seule tant que Saad n'a pas donné son accord.** `ssh exoboost` pour lire, oui :
lister les conteneurs, `n8n list:workflow`, `n8n export:workflow`, lire les logs et les fichiers.

Interdit sans accord explicite : `./deploy.sh`, un scp, `docker compose`, redémarrer ou
reconstruire un conteneur, éditer un fichier sur la machine, importer ou activer quoi que ce
soit dans n8n. La machine porte 11 conteneurs dont ceux d'autres clients, et `/opt/exoboost-crm`
n'est pas un dépôt git, donc il n'existe pas de retour arrière propre.

On construit en local, on commit, on pousse sur GitHub. Le déploiement est une étape à part,
et elle se demande.

### Règle absolue, posée le 24/08 : ne jamais atteindre un client

**Aucun envoi à un client, aucune modification de ses données ou de sa commande, aucune prise de
contact.** Le montage se construit, l'**activation finale attend l'accord explicite de Saad**.

Ce que cela interdit concrètement :

- appeler un point d'envoi, email, SMS ou WhatsApp, **même pour un test**. L'instance Evolution API
  du VPS est hors limites en envoi
- activer le moteur de relances. `RELANCES_INTERVAL_MIN` reste vide, on se sert de
  `POST /api/relances?dry=1`. Le moteur met en file, il n'envoie pas, cela reste vrai
- toute écriture Shopify : facture de draft order, remboursement de caution, édition d'une commande
  ou d'un client, suppression du client en double. Ce sont des gestes que Saad fait lui-même dans l'admin
- activer un nouveau branchement sur le workflow n8n `djRbLzaS8xdrVPY9`, qui prend de vraies
  réservations. Le préparer, oui. L'allumer, seulement après accord
- lancer `test-write.js` sans demander : il écrit dans la base Airtable qui porte les fiches clients

Construire, planifier, migrer et faire tourner à blanc restent libres. La limite est le moment où
quelque chose sort du système vers une personne.

### Le reste

- **Répondre en anglais**, toujours, même s'il écrit en français. Pas d'emoji. Pas de tirets dans la prose.
- Ne proposer un changement que si on est certain qu'il fonctionne : vérifier la chaîne complète d'abord.
- Ne rien ajouter qui n'a pas été demandé (pas de hover, d'animation ni de « polish » spontané).
- Pour un changement simple sur un seul fichier, appliquer directement sans demander confirmation.
- Pour tout ce qui touche au schéma ou à la production : **sauvegarder, planifier, montrer le plan,
  puis appliquer, puis tester**. Il l'a demandé explicitement.
- Le mockup `CRM Locations Mockup.dc.html` sert **uniquement** à lister les informations attendues.
  Lukas a écrit deux fois de ne pas en reprendre le design : « on garde le design que tu a fais ».
