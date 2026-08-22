# CRM Exoboost — reste à faire

État vérifié en direct le 22 août 2026 contre Airtable, Shopify et le code en production (`ca49778`).
Rien ici n'est déduit de la documentation : chaque ligne a été contrôlée dans les données.

Complément : `HANDOFF.md` pour le contexte, les décisions verrouillées et les pièges.

---

## A. En attente de quelqu'un d'autre

| # | Quoi | Qui | Bloque |
|---|---|---|---|
| A1 | **Barème de dommages** | Lukas (probablement Gauthier) | Étapes 8, 9 et 10 de bout en bout. Pièce portante de toute la retenue |
| A2 | **Valeur de remplacement par appareil** | Lukas | Le mail de mise en demeure J+5 |
| A3 | **Comptes utilisateurs** pour la validation de retenue | Lukas | Étape 10 entièrement. Un seul mot de passe partagé aujourd'hui |
| A4 | **5 N° de série** : Pro 1, Pro 2, Carbon 2, Ultra 1, Ultra 2 | Lukas | Traçabilité du parc. Vérifié : toujours vides |
| A5 | **17 gabarits email** | Lukas | `MODELES MESSAGES` contient 11 SMS et 0 email. Le canal mail n'a rien à proposer |
| A6 | **Lien avis** (une constante) | Lukas | Le mail de demande d'avis |
| A7 | `SAV / Réparation` est-il le statut « hors service » ? Quels incidents le déclenchent ? | Lukas | Le calcul du statut parc, décision 2 |
| A8 | `PARTIALLY_REFUNDED` compte-t-il comme payé ? | Lukas | Le calcul du statut parc. Cas réel : **#1009 est exactement dans cet état** |
| A9 | **Chronopost** : quelles API exactement, suivi en push ou en poll, environnement de test | Karol | Les 5 déclencheurs Chronopost |

## B. En attente de Saad

| # | Quoi | État vérifié |
|---|---|---|
| B1 | Supprimer le client Shopify en double `10251746836643` | **Toujours présent**, 0 commande. Le bon est `10236989669539`, 1 commande |
| B2 | Créneaux réservés du thème (`blocked_go/pro/carbon/ultra`) | **Toujours vides.** Le site ignore le stock et accepterait une commande de trop. Décision : liste à la main, ou calculée depuis le CRM |
| B3 | Autoriser le MCP n8n `srv1048592` | Impossible en session non interactive. Sans ça, l'éligibilité ne peut pas être câblée |
| B4 | Attribuer une machine aux locations qui n'en ont pas | **7 locations sur 11.** Le planning ne peut pas détecter les conflits sans ça |
| B5 | Faire valider le rendu visuel avant chaque déploiement | Règle permanente, pas une tâche ponctuelle |

## C. Construction, dans l'ordre

### Lot 1 — Fondations, aucune dépendance externe
- [x] Champ **statut de paiement** sur LOCATIONS. N'existe pas : la synchro lit `displayFinancialStatus`, s'en sert seulement pour écarter EXPIRED/VOIDED, puis l'enterre dans une note texte. Sans ce champ, la règle « calculé depuis les locations payées » de Lukas est inapplicable
- [x] **Axe signature** : statut, date d'envoi, date de signature, lien PDF. Sortir la signature du champ `Étape`
- [~] ~~Étendre `Étape`~~ — abandonné volontairement. L'étape 0 concerne un appareil, pas une location ; l'étape 10 a déjà `Litige état (9.1)`. Modifier un select référencé par 11 enregistrements est l'opération de schéma la plus risquée, et rien dans le lot 1 n'en a besoin
- [x] Champs manquants : prénom, valeur de remplacement, montant proposé, montant validé, validé par, date de validation, résolution d'incident
- [x] **Statut parc calculé** depuis les locations payées + le registre des incidents. Doit aussi lire `Issue` : sans ça une machine rachetée repasse Disponible à la synchro suivante
- [ ] **Badge signature + filtre « non signés »** dans le Planning (demande explicite de Lukas)
- [ ] Questionnaire d'entrée d'appareil sur l'onglet Parc, en réutilisant les 7 catégories existantes
- [ ] ~~Sélecteur de dommages~~ — bloqué sur A1

### Lot 2 — Pipeline, moitié jalons
- [ ] Timeline dérivée des champs de dates existants, aucune table d'événements
- [ ] Carte : dernière action + date, et ce qui est en attente en couleur d'alerte
- [ ] Volet : timeline chronologique complète
- Marche immédiatement sur les locations historiques, contrairement à une table d'événements

### Lot 3 — Moteur d'envoi (clé de voûte, débloque 11 tâches sur 20)
- [ ] Travailleur périodique sur `COMMUNICATIONS` : prend `À envoyer` dont la date est passée, envoie, bascule en `Envoyé`
- [ ] Planificateurs : J+1 / J+3 signature, J-24h, 20h puis 10h quotidien pour le retard
- [ ] Saisie des 17 gabarits email (dépend de A5)
- [ ] **Validation GSM + un seul segment** dans l'éditeur de gabarit. Testé : faisable à 132-155 caractères. Attention, ce n'est pas « enlever tous les accents » : é è à ù ì ä ö ñ ü et É Ä Ö Ñ Ü Ç passent ; î ê ô û â, ç minuscule et À ne passent pas
- [ ] Réconcilier les 11 SMS existants avec les 7 de la V11

### Lot 4 — Pipeline, moitié messages
- [ ] Afficher les lignes `COMMUNICATIONS` dans la timeline. Quasiment gratuit une fois le lot 3 en place

### Lot 5 — Écritures Shopify
- [ ] Remboursement de caution, total et partiel
- [ ] **Calcul du solde** : jours de retard et rallonges non payées se déduisent de la caution. C'est le mécanisme de facturation retenu par Lukas, pas seulement une étape de clôture
- [ ] La caution est déjà encaissée comme 2e ligne de commande, pas une empreinte bancaire. Donc « prendre sur la caution » est une soustraction au remboursement, pas un nouveau prélèvement

### Lot 6 — Chronopost (débloqué, dépend de A9)
- [ ] Étiquette, recherche de point relais, 3 déclencheurs de suivi

### Lot 7 — Le reste
- [ ] Signature électronique (Lukas a confirmé que non signé n'est pas grave, donc priorité basse)
- [ ] Factures, mail entrant
- [ ] Lien de paiement rallonge en libre-service (Lukas : version légère d'abord, on prend sur la caution)

---

## D. Réglé, sorti de la liste

- **Grille tarifaire** — validée par Lukas et Gauthier le 22/08, `Loyer final` n'est plus bloqué
- **Dimanche** — les lockers permettent le dépôt, rien à changer dans le configurateur
- **Corrections 1 à 5** — Lukas a tranché le 22/08 : axe signature OK, statut calculé OK, rallonge libre-service option A mais version légère d'abord, branches annulation/fin repoussées en V12, SMS un seul segment
- **Accès en écriture au schéma Airtable** — réglé le 21/08, c'était le niveau de permission du compte
- **#1008 et #1010 absentes du CRM** — fausse alerte. Ce sont des **ventes**, pas des locations : pas d'attributs `Dates/Modele/Ref`, pas de ligne caution. La synchro les écarte correctement
- **#1014 « Unfulfilled »** — fausse alerte. **Toutes** les commandes de la boutique sont Unfulfilled, y compris les locations clôturées. Le statut de préparation Shopify n'est simplement pas utilisé
