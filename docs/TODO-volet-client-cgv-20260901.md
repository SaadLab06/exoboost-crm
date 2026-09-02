# Volet client simplifié + CGV septembre 2026

## Documents de référence, par ordre d'autorité

1. **CGV V5** (`docs/sources/cgv-v5.md`, original `CGV_Exoboost_V5.docx`, reçues le 02/09).
   Font foi côté client. Remplacent les CGV du 01/09 (`CGV -EXB.docx`, archivées sous
   `original/CGV_Exoboost_20260901.docx`). Aucun montant ne change, cinq écarts textuels
   dont deux touchent le CRM : l'article 2.2 supprime la fenêtre de 24h de régularisation
   avant pénalité, et la rétractation d'une location part de la validation de la commande.
2. **Pipeline v15** (`docs/sources/original/pipeline-locations-exoboost-v15.html`). Spec du CRM.
3. **Maquette du volet** (`Volet client CRM exb .docx`, 6 captures, aucune annotation texte).
4. **Boutique en ligne**, lue sur `exoboost.fr`. Source réelle des montants facturés. ATTENTION: `full store files/sections/location-configurator.liquid` n'en est PAS la source. Son objet `prices:` est un repli, écrasé au chargement par les prix des variantes Shopify. Ne jamais citer le fichier de thème pour dire ce qui est facturé, lire la page en ligne. Erreur commise le 02/09, voir E1.
5. **Contrat V13** (`docs/sources/contrat-x-series-v13.md`, original
   `Contrat_Exoboost_X_Series_V13.docx`, reçu le 02/09). Il n'y aura pas de contrat par
   modèle : un seul document couvre les quatre, avec quinze champs de fusion. Pas encore
   relu par Lukas.

## Documents PÉRIMÉS, ne pas s'en servir comme référence

- **`contrat-location-v6.md`**. Lukas, 30/08 17:37: « Le contrat v6 n'est plus à jour ». La bannière est en tête du fichier. Ses articles 2, 4, 10.3, 13, 14bis, 16 et 20 sont morts. Ne jamais l'opposer aux CGV. Remplacé le 02/09 par `contrat-x-series-v13.md`.
- **`CGV -EXB.docx` du 01/09**, archivées sous `original/CGV_Exoboost_20260901.docx`. Remplacées le 02/09 par les CGV V5. À ne garder que pour tracer le diff, jamais comme référence.
- **`Grille_Tarifaire_Scenarios_V1.docx`** (21/08). Calcule tout à partir de Go 2 jours = 160 €, périmé par l'arbitrage du 30/08 et par les CGV.
- **`whatsapp-templates-v2.md`**. v15 ne prévoit aucun envoi WhatsApp.

## Arbitrages Lukas du 30/08, déjà tranchés, ne pas rouvrir

1. Retard: la majoration a disparu avec le mécanisme de prolongation. Un jour de retard = tarif 1 jour dérivé du tarif 2 jours. Grille 65 / 85 / 120 / 170.
2. Signature: le plus simple possible, pas d'OTP.
3. Batterie: aucune retenue pour batterie non rechargée. La batterie supplémentaire est un autre sujet, c'est une **offre de location à 25 € par location**.
4. Caution: exactement ce qui est facturé aujourd'hui au checkout. Corrigé dans les nouveaux contrats.
5. Contrats: un par modèle, corrigés, pas encore relus.

Cible du volet: `openDrawer()` dans `public/app.js` ligne 854. Règles métier: `public/rental.js`.

---

## A. Volet client, la maquette bloc par bloc

### A1. Bloc MACHINE

- [ ] A1.1 Titre de section `MACHINE`. Remplace `Suivi`.
- [ ] A1.2 Renommer le libellé `Machine envoyée` en `Modèle`.
- [ ] A1.3 Libellé de l'option: `N° série · Modèle unité`, ex `HS-PRO-0141 · Pro 1`. Aujourd'hui `m['Nom']`.
- [ ] A1.4 `Étape` en 2e colonne, même ligne que `Modèle`.
- [x] A1.5 RÉSOLU v15: `Étape` n'est plus éditable. « Le statut de l'unité au Parc et l'étape de la Location sont dérivés des événements ; ils ne doivent pas être édités manuellement ». Champ calculé, lecture seule.
- [ ] A1.6 Retirer de l'écran: `Date dépôt retour`, `Date retour effective`, `Caution remboursée`, `Notes`. Les trois premiers restent écrits par les boutons d'action tant que ceux-ci existent (A1.9).
- [ ] A1.6b PORTEUR, vérifié au grep: le select `Caution remboursée` du volet est le SEUL endroit qui écrit ce champ (`app.js` ligne 897). Or `versV15` en a besoin pour atteindre « 13. Clôturée » (`rental.js` ligne 114), la pastille « Caution à rembourser » le lit (`app.js` ligne 116), et l'alerte « Caution non remboursée » aussi (`rental.js` ligne 337). Le retirer sans remplaçant fige toute location en « 11. Caution à rembourser ». Même traitement que `Issue` (A9.3): le déplacer vers l'écran de clôture ou le futur écran de remboursement, jamais le supprimer avant.
- [ ] A1.7 `Notes` part, donc le bandeau `note-flag` part aussi.
- [x] A1.8 RÉSOLU v15: les 5 boutons d'action d'étape sont supprimés. Transitions par événement: Chronopost (5, 6, 9, 10), questionnaires Lumecav (4, 10), validation Lukasz (12).
- [ ] A1.9 SÉQUENCEMENT: tant que Chronopost et les questionnaires ne sont pas branchés, retirer ces boutons laisse le pipeline sans moyen d'avancer. Ne les retirer qu'avec leurs déclencheurs, ou garder une action de secours réservée à l'admin.
- [ ] A1.10 CONFLIT D1: `N° suivi aller` et `N° suivi retour` absents de la maquette, exigés par v15 étape 3.
- [ ] A1.11 CONFLIT D2: `N° commande` avec lien Shopify exigé par v15 étape 1, absent de la maquette.

### A2. Bloc DATES & RALLONGE

- [ ] A2.1 Titre de section `DATES & RALLONGE`.
- [ ] A2.2 `Date début` et `Date fin prévue`, inputs date, côte à côte.
- [ ] A2.3 Déplacer ici `Rallongée par ...` et `Cette ligne est une rallonge de ...`.
- [ ] A2.4 Déplacer ici `blocExtensions(loc)`, aujourd'hui dans le bloc Message.
- [ ] A2.5 `finEffective()` reste calculée sur la dernière rallonge.
- [ ] A2.6 La journée court de 18h à 18h. Vérifier que l'affichage ne laisse pas croire à un calcul à minuit.

### A3. Bloc LOYER & CAUTION

- [ ] A3.1 Titre de section `LOYER & CAUTION`.
- [ ] A3.2 Renommer `Prix location` en `Loyer initial`. v15 étape 1 emploie déjà ce terme.
- [ ] A3.3 Renommer `Loyer final` en `Loyer final (clôture)`, lecture seule, fond grisé.
- [ ] A3.4 Renommer `Option Sérénité` en `Option caution`, select Oui / Non.
- [ ] A3.5 Renommer `Caution` en `Montant caution`, lecture seule, fond grisé.
- [ ] A3.6 `Montant caution` vient de Shopify (v15 étape 1). Le passer en lecture seule et le contrôler contre la grille. Alerte si écart, jamais d'écrasement silencieux.
- [ ] A3.7 `Loyer final (clôture)` calculé automatiquement, le bouton de calcul disparaît.
- [ ] A3.8 Retirer: `N° de série` (fusionné en A1.3), `Montant Option Sérénité`, `Type de caution`, `Échéance réelle`, `Jours de retard`.
- [ ] A3.9 Retirer le bouton `Calculer le loyer final` et la ligne `loyer-calc`.
- [x] A3.10 RÉSOLU v15: `regul-slot` sort du volet. Le calcul appartient aux étapes 11 et 12.
- [ ] A3.11 `Montant Option Sérénité` disparaît de l'écran, le champ Airtable reste (écrit par la synchro Shopify).
- [ ] A3.12 `jours_retard` et `retenue_retard` restent sur la fiche même non affichés: v15 étapes 10, 11 et 12 les relisent.

### A4. Bloc LIVRAISON

- [ ] A4.1 Titre de section `LIVRAISON`.
- [ ] A4.2 NOUVEAU CHAMP `Date de livraison`, absent de `app.js` et du schéma Airtable.
- [ ] A4.3 Créer `LOCATIONS::Date de livraison` (date avec heure) dans Airtable.
- [ ] A4.4 L'ajouter à `WRITES.LOCATIONS` dans `test-schema.js`.
- [x] A4.5 RÉSOLU v15 étape 6: écrit par le webhook Chronopost « livré au point relais ». « Timer 72h : champ date de livraison + cron, passé 72h sans mail du client, accord tacite ».
- [ ] A4.6 Donc lecture seule dans le volet. Prévoir une saisie manuelle de secours tant que Chronopost n'est pas branché.
- [ ] A4.7 Brancher le cron d'accord tacite, 72h, sur ce champ. Pas maintenant: il dépend du webhook Chronopost qui n'existe pas encore, voir F3.5.
- [ ] A4.8 Garder `Point relais`, saisi par Jay à l'étape 3.
- [ ] A4.9 Les deux champs côte à côte, `Date de livraison` à gauche.

### A5. Bloc SMS À ENVOYER

- [ ] A5.1 Scinder `Message à envoyer` en deux blocs, SMS et Mail.
- [ ] A5.2 Titre `SMS À ENVOYER`.
- [ ] A5.3 Un select, modèles SMS uniquement, ex `SMS 5 - Rappel J-24h`. Pas de libellé au-dessus.
- [ ] A5.4 Aperçu du corps rempli, fond gris.
- [ ] A5.5 Boutons `Copier` (secondaire) et `Marquer envoyé` (primaire).
- [ ] A5.6 Retirer le select `Canal`.
- [ ] A5.7 Retirer `Date d'envoi` et le bouton `Programmer`.
- [x] A5.8 TRANCHÉ: garder le compteur de segments GSM. Invisible du client, coût nul, la passerelle facture au segment.
- [ ] A5.9 Renommer `Copier le texte` en `Copier`.
- [ ] A5.10 File d'attente uniquement, aucun envoi SMS automatique.

### A6. Bloc MAIL À ENVOYER, marqué "2e temps"

- [x] A6.1 RÉSOLU: `2e temps` est la convention de v15 pour « ne pas développer maintenant ». Livrer tout le reste d'abord.
- [ ] A6.2 Titre `MAIL À ENVOYER` + mention bleue `2e temps`.
- [ ] A6.3 Libellé `Modèle` + select des modèles mail.
- [ ] A6.4 Libellé `Objet` + input, pré-rempli par le modèle.
- [ ] A6.5 Aperçu du corps rempli, fond gris.
- [ ] A6.6 Boutons `Prévisualiser` et `Envoyer & horodater`.
- [ ] A6.7 `Prévisualiser` est une action neuve. Définir: modale, onglet, ou inline.
- [ ] A6.8 `Envoyer & horodater` envoie ET horodate en une action. Cohérent v15: « envoi email, ligne dans Communications (template, canal, horodatage, statut) ».
- [ ] A6.9 RÈGLE: construire sans activer. Aucun envoi réel avant validation de Saad.
- [x] A6.10 RÉSOLU v15: pas de bloc WhatsApp. Absent des briques transverses et des 13 étapes. Historique seulement, ce que la maquette montre.

### A7. Bloc COMMUNICATIONS

- [ ] A7.1 Titre `COMMUNICATIONS` + mention grise `horodatage à l'envoi`.
- [ ] A7.2 Une ligne par message: pastille canal, titre, horodatage à droite.
- [ ] A7.3 Pastilles: SMS bleu, Mail violet, WhatsApp vert. À ajouter dans `styles.css`.
- [ ] A7.4 Format `20/08 09:12`, chasse fixe.
- [x] A7.5 TRANCHÉ: tri décroissant. v15 ne fixe pas d'ordre, la capture n'est pas triée.
- [ ] A7.6 Garder le bouton `Envoyer maintenant`: seul point de relâche manuelle.
- [ ] A7.7 Afficher la date d'envoi réelle, pas la date de création de la fiche.
- [ ] A7.8 v15 impose 4 données par ligne: template, canal, horodatage, statut. La maquette en montre 3. Décider où passe le statut.
- [ ] A7.9 Règle v15: bis et ter n'apparaissent que s'ils ont réellement été envoyés.

### A8. Bloc INCIDENTS & ENTRETIENS LIÉS

- [ ] A8.1 Remplacer `Contrôles liés (n)` par `INCIDENTS & ENTRETIENS LIÉS`, sans compteur.
- [ ] A8.2 Deux lignes: `Incidents : ...` et `Entretiens : ...`.
- [ ] A8.3 Séparer les fiches CONTROLES par Type.
- [ ] A8.4 Format incident: `dommage retour, carter fissuré (09/08, résolu)`.
- [ ] A8.5 Format entretien: `nettoyage retour (12/08)`.
- [ ] A8.6 Chaque entrée est un lien vers la fiche.
- [ ] A8.7 Retirer le badge `Statut global` et la colonne `Réalisé par`.
- [ ] A8.8 Les incidents sont créés automatiquement par le contrôle retour (v15 étape 10). Le volet ne fait que les lister.

### A9. Structure et style

- [ ] A9.1 Un seul `Enregistrer`, primaire, tout en bas.
- [x] A9.2 RÉSOLU v15: chronologie et journal remplacés par le bloc pipeline de la carte. Les retirer du volet.
- [ ] A9.3 PORTEUR: `Issue de la location` n'est dans aucun document source mais `Issue = Rachat par le client` fait passer `statutCalcule()` à `Vendu` et alimente la liste des ventes (`app.js` ligne 1552). Le déplacer vers Parc ou clôture, ne pas le supprimer.
- [ ] A9.4 En-tête du volet supposé conservé.
- [ ] A9.5 Titres: majuscules, 12 à 13 px, interlettrage, gris `#6B6A63`, filet au-dessus.
- [ ] A9.6 Grille 2 colonnes, libellés gris au-dessus.
- [ ] A9.7 Lecture seule: fond gris très clair, texte gris. Concerne `Étape`, `Date de livraison`, `Loyer final (clôture)`, `Montant caution`.
- [ ] A9.8 Résultat visé: 8 blocs, 6 champs éditables, 4 calculés. Contre 6 blocs et 25 champs éditables aujourd'hui.
- [ ] A9.9 Faire relire une capture avant tout déploiement.

---

## B. CGV septembre 2026, ce qui touche le code

### B1. Tarifs et pénalités

- [x] B1.1 Grille TTC art. 2.1: Go 130 / 159 / 210, Pro 170 / 219 / 259, Carbon 240 / 279 / 350, Ultra 340 / 390 / 462, pour 2 / 3 / 7 jours.
- [ ] B1.2 CONFLIT E1, le plus urgent: le thème en ligne facture plus cher que les CGV sur les 12 combinaisons. Voir section E.
- [ ] B1.3 `Prix location` vient de Shopify (v15 étape 1). Ajouter la grille CGV en contrôle de cohérence, pas en source.
- [x] B1.4 Pénalités art. 2.2: Go 65, Pro 85, Carbon 120, Ultra 170. Identique à `TARIFS[].jour` et à v15 étape 8. Aucun changement de code.
- [ ] B1.5 Test qui verrouille la parité CGV / v15 / `rental.js`.
- [ ] B1.6 « Jour supplémentaire entamé »: `joursRetard()` utilise `Math.round`. Vérifier qu'on ne sous-facture pas un jour entamé.
- [x] B1.7 Échelle incitative: extension +1 jour (50 / 70 / 95 / 135) reste moins chère que le jour de retard (65 / 85 / 120 / 170). Elle tient, ratio 1,21 à 1,3. Rien à changer.

### B2. Retard, procédure

- [x] B2.1 L'email de notification avec montant existe: MAIL 4bis, « Sans régularisation sous 24h, {{montant_jour}} € seront débités ».
- [ ] B2.2 Le délai de 24h est écrit dans MAIL 4bis et dans les CGV art. 2.2, mais n'est appliqué nulle part dans le planificateur. Le faire respecter.
- [ ] B2.3 Insérer ce palier entre la notification et toute imputation ou facturation.
- [ ] B2.4 Réconcilier avec v15 étape 8: 20h le jour de fin (SMS 6bis), J+1 à J+4 à 10h (SMS 6ter + MAIL 4bis), mise en demeure J+5 (MAIL 4ter).
- [ ] B2.5 Imputer en priorité sur le dépôt de garantie.
- [ ] B2.6 Solde facturé payable sous **14 jours** (CGV art. 2.2). À reporter dans les nouveaux contrats et dans le modèle de facture.
- [x] B2.7 Le dépôt chez le transporteur arrête le décompte. Conforme v15 étapes 8 et 9.
- [x] **B2.8 CORRIGÉ le 02/09.** `joursRetard()` lit désormais `Date dépôt retour` en priorité, avec repli sur `Date retour effective` pour les dossiers anciens où le dépôt n'a jamais été saisi. Conforme CGV art. 2.2 et v15 étape 9. Portée volontairement limitée à cette fonction: les autres lectures de `Date retour effective` (chronologie `app.js` 448 et 454, jalon `rental.js` 249 et 528) veulent bien dire l'arrivée Lumecav et n'ont pas bougé, donc B2.9 tombe. Verrouillé par 4 tests dans `test-cgv.js`, dont un qui rend 3 avec l'ancien code et 0 avec le nouveau. Régression prouvée en remettant l'ancien code: le test échoue bien.
- [x] **NOUVEAU 02/09, corrigé: la mise en demeure réclamait trop.** `app.js` `valeur_remplacement` préférait la fiche FLOTTE à la grille. Les 8 fiches portent 799/999/1399/1899, qui sont les prix de VENTE Shopify du 25/08 recopiés par `fill-replacement.js`, alors que les CGV art. 2.5 fixent 720/832/1279/1500. On réclamait donc jusqu'à 399 € de plus que le contrat dans un courrier opposable. La grille prime maintenant, la fiche ne sert plus que de repli hors grille. Verrouillé par 2 tests de source dans `test-cgv.js`. Nettoyer les fiches FLOTTE reste souhaitable (B4.2) mais le code n'en dépend plus.
- [ ] ~~B2.8 BUG RÉEL, vérifié dans le code:~~ (texte d'origine conservé pour mémoire) v15 étape 9 et CGV art. 2.2 arrêtent le décompte au scan de DÉPÔT, mais le code actuel écrit `Date retour effective` au bouton « Retour reçu à Lumecav » (`app.js` ligne 1108), pas au dépôt. Le dépôt écrit `Date dépôt retour` (ligne 1105). `joursRetard()` lit `Date retour effective` (`rental.js` ligne 176), donc les jours de transit dépôt vers Lumecav sont facturés comme du retard à un client qui a rendu à l'heure. Les relances, elles, s'arrêtent bien au dépôt (`RENDUES` inclut « 7. Retour déposé »). Seule la facturation sur-compte.
- [ ] B2.9 Correction à concevoir avec soin: `Date retour effective` est aussi utilisée comme date d'arrivée Lumecav par la chronologie (`app.js` lignes 448 et 454) et le jalon « Retour reçu » (`rental.js` lignes 249 et 528). Clarifier la sémantique, un champ par événement, puis faire lire la date de dépôt à `joursRetard()`. Mettre à jour `test-regularisation.js` et `test-extensions.js` en conséquence.

### B3. Caution et Option Sérénité

- [x] B3.1 Grille CGV art. 2.3: Go 500 / 250, Pro 600 / 300, Carbon 900 / 450, Ultra 1200 / 600.
- [x] B3.2 VÉRIFIÉ dans le thème en ligne: `location-configurator.liquid` lignes 1042, 1061, 1080, 1095 facturent exactement ces montants. Conforme à l'arbitrage Lukas 4. Aucun conflit.
- [ ] B3.3 Créer la constante `CAUTIONS` dans `rental.js`, sur le modèle de `VALEURS_REMPLACEMENT`.
- [ ] B3.4 Brancher le contrôle de cohérence de `Montant caution` (A3.6) dessus.
- [x] B3.5 Option Sérénité: 39 / 39 / 49 / 49. Vérifié dans le thème (`serenite:` par modèle). Conforme aux CGV.
- [ ] B3.6 CONFLIT E2: le thème promet la caution « restituée sous 5 jours ouvrés », les CGV disent 7 jours ouvrés. Voir section E.
- [ ] B3.7 Ajouter l'alerte de dépassement du délai de restitution, rien ne le surveille aujourd'hui.
- [ ] B3.8 L'Option Sérénité n'est pas une assurance (CGV art. 2.4). Le libellé `Option caution` est cohérent.
- [ ] B3.9 Dommage couvert: plafonner la retenue barème au montant du dépôt réduit quand l'option est active. L'étape 12 ne le fait pas.
- [ ] B3.10 Perte, vol, non-restitution: non plafonnés, valeur de remplacement complète.

### B4. Valeurs de remplacement

- [x] B4.1 CGV art. 2.5: Go 720, Pro 832, Carbon 1279, Ultra 1500. Identique à `VALEURS_REMPLACEMENT` et à v15 étape 8.
- [ ] B4.2 Les fiches FLOTTE portent encore 799 / 999 / 1399 / 1899. Les CGV tranchent. Aligner FLOTTE.

### B5. Annulation et retour anticipé

- [x] B5.1 Barème CGV art. 5.1: plus de 7 jours 90 %, entre 2 et 7 jours 50 %, moins de 48 heures ou non-présentation 0 %.
- [ ] B5.2 Non implémenté, ni dans le CRM ni dans v15. Créer le calculateur, déclenché sur l'étape `Annulée`.
- [ ] B5.3 QUESTION OUVERTE pour Gauthier: « entre 2 et 7 jours » et « moins de 48 heures » se recouvrent à exactement 2 jours. Trancher la borne avant de coder.
- [ ] B5.4 Le barème porte sur le montant de la location, pas sur la caution ni l'option.
- [ ] B5.5 Annulation notifiée par email, date et heure d'envoi font foi. Stocker cet horodatage.
- [ ] B5.6 Retour anticipé art. 5.2: aucun remboursement au prorata.
- [ ] B5.7 Exception force majeure: hospitalisation, décès d'un ascendant ou descendant au premier degré, catastrophe naturelle. Justificatif sous 48h, réponse sous 5 jours ouvrés. À créer et à mettre dans les nouveaux contrats.

### B6. Droit de rétractation

- [ ] B6.1 Vente art. 4.1: 14 jours depuis la réception, puis 14 jours pour renvoyer. Frais de retour au client.
- [ ] B6.2 Location art. 4.2: 14 jours depuis la conclusion du contrat.
- [x] B6.3 RÉSOLU. Lukas 30/08: « I will ask Gauthier ». Les CGV art. 4.2 répondent: Exoboost « recueille la demande expresse du Locataire » pour démarrer avant la fin du délai. La case est obligatoire.
- [ ] B6.4 Second consentement distinct: reconnaissance de la perte du droit une fois la prestation entièrement exécutée. Deux cases, pas une.
- [ ] B6.5 Vérifier que les 2 cases de la page de signature v15 sont bien ces deux consentements-là.
- [ ] B6.6 Rétractation avant début d'exécution: remboursement, le barème 5.1 ne s'applique PAS. Deux chemins distincts.
- [ ] B6.7 Rétractation après début d'exécution: prorata du service fourni.
- [ ] B6.8 Aucune somme due si Exoboost n'a pas recueilli la demande expresse. La preuve de signature v15 (horodatage, IP, user-agent, hash) doit couvrir les 2 cases.
- [ ] B6.9 Annexe 1, formulaire type de rétractation: publier et rendre téléchargeable.
- [ ] B6.10 Annexe 2, grille de dépréciation d'une vente: 0 %, 0 %, jusqu'à 15 %, 30 %, 50 %, jusqu'à la valeur totale. Nouvelle constante DISTINCTE sur le modèle de `BAREME_ART12` (ex. `BAREME_DEPRECIATION_VENTE`). Ne surtout pas écraser `BAREME_ART12`, qui est le barème dommages de location.
- [ ] B6.11 Dépréciation justifiée au client, photos à l'appui. Prévoir le champ.

### B7. Numérotation d'articles

- [x] B7.1 `BAREME_ART12` renvoie à l'article 12 du CONTRAT, pas des CGV. Ne rien renommer.
- [x] B7.2 `Timer 72h art. 7` renvoie aussi au CONTRAT. Dans les CGV ce délai est à l'article 6.
- [ ] B7.3 RISQUE: les nouveaux contrats par modèle peuvent renuméroter. À la livraison, revérifier `BAREME_ART12`, `art. 7` et le `14bis` cité dans MAIL 4ter.
- [ ] B7.4 Règle: citer les CGV dans les messages client, le contrat dans le code et les écrans internes.

### B8. Bloquants avant publication des CGV

- [ ] B8.1 BLOQUANT médiateur de la consommation non désigné. CGV art. 12 porte `{{nom_médiateur}}`, `{{adresse_médiateur}}`, `{{site_médiateur}}`. Obligatoire en B2C. **Gauthier 02/09: « c'est faute, ça a ajouté automatiquement », il renvoie un fichier propre.** PIÈGE: « propre » doit vouloir dire **médiateur nommé**, pas placeholder supprimé. Un médiateur est obligatoire en B2C, l'effacer aggrave le problème. Revérifier à réception.
- [ ] B8.2 BLOQUANT CGV art. 3.2 et Annexe 3: l'encadré réglementaire des garanties légales (modèle A, annexe à l'article D.211-2) manque, marqué à insérer. **Même réponse de Gauthier le 02/09, même piège:** l'encadré est obligatoire et doit être reproduit à l'identique, pas retiré. Revérifier à réception.
- [x] ~~B8.3 BLOQUANT COMMERCIAL sur E1~~ LEVÉ le 02/09: E1 était un faux conflit, la boutique facture déjà la grille des CGV.
- [ ] B8.4 Publier sur exoboost.fr, vérifier « Dernière mise à jour : septembre 2026 ».
- [ ] B8.5 Vérifier que le lien CGV du tunnel pointe sur la nouvelle version.
- [ ] B8.6 Pas de rétroactivité. Archiver la version précédente, garder trace de la version acceptée par commande.

### B9. À vérifier côté produit

- [ ] B9.1 CGV art. 2.6 éligibilité: majeur, mensurations, contre-indications, informations exactes. Comparer au formulaire en ligne.
- [ ] B9.2 CGV art. 7.4: RC valide déclarée avant utilisation. Vérifier que la déclaration existe dans le formulaire.
- [ ] B9.3 CGV art. 10: les données d'éligibilité peuvent être de catégorie particulière. Les durées renvoient à la politique de confidentialité, vérifier qu'elle les porte.
- [ ] B9.4 CGV art. 6: état des lieux photo avant expédition. Conforme v15 étape 4. Confirmer que le PDF est archivé et retrouvable.
- [ ] B9.5 CGV art. 6: étiquette retour prépayée dans le colis. Conforme v15 étape 4.
- [ ] B9.6 CGV art. 7.3: responsabilité plafonnée au montant du loyer. À rappeler sur l'écran de retenue étape 12.
- [ ] B9.7 CGV art. 8: RC Pro MMA PRO-PME n° 150489632. Vérifier la cohérence site et contrat.
- [ ] B9.8 CGV art. 11 professionnels: aucun parcours B2B dans le CRM ni dans v15. Hors périmètre à confirmer.

### B10. Contenus à relire

- [ ] B10.1 `docs/sources/email-templates-v3.md`: cautions, pénalités, valeurs de remplacement, barème d'annulation, délai de 14 jours.
- [ ] B10.2 `seed-modeles.js`, emails V3.
- [ ] B10.3 Nouveaux contrats par modèle à la livraison: vérifier cautions, pénalités 65 / 85 / 120 / 170, Ultra présent partout, délai de 14 jours, force majeure art. 5.2, retenue plus lien de paiement au lieu du débit CB, numérotation d'articles.
- [ ] B10.4 Pages Shopify citant des montants: location, caution, FAQ.
- [ ] B10.5 `test-regularisation.js`, `test-extensions.js`, `test-location.js` si une constante bouge.
- [ ] B10.6 Batterie supplémentaire à 25 € par location: offre confirmée par Lukas, absente de v15, des CGV et du CRM. Où apparaît-elle ?

---

## C. État des 10 questions

| # | Question | Statut |
|---|---|---|
| 1 | `Étape` champ vide | RÉSOLU v15: statut calculé, non éditable |
| 2 | 5 boutons d'action d'étape | RÉSOLU v15: supprimés. Attention au séquencement, A1.9 |
| 3 | `regul-slot` | RÉSOLU v15: étapes 11 et 12, sort du volet |
| 4 | Qui écrit `Date de livraison` | RÉSOLU v15 étape 6: webhook Chronopost, alimente le timer 72h |
| 5 | Compteur segments SMS | TRANCHÉ: gardé |
| 6 | Envoi WhatsApp | RÉSOLU v15: historique seulement |
| 7 | Ordre des communications | TRANCHÉ: décroissant |
| 8 | Chronologie, journal, Issue | RÉSOLU pour les 2 premiers. `Issue` est porteur, à déplacer, A9.3 |
| 9 | Borne 2 jours contre 48 heures | OUVERT, pour Gauthier |
| 10 | Sens de `2e temps` | RÉSOLU: convention v15 pour « ne pas développer maintenant » |

---

## D. Écarts maquette contre pipeline v15

Les deux documents sont à jour, donc ces écarts sont de vrais arbitrages à demander.

- [ ] D1 v15 étape 3 exige sur la Fiche Location: zone d'upload des 2 étiquettes PDF, `N° suivi aller`, `N° suivi retour`, `Point relais`. La maquette garde le point relais et retire les deux numéros de suivi, qui portent tout le tracking Chronopost des étapes 5, 6, 8, 9 et 10. Où les saisit-on ?
- [ ] D2 v15 étape 1 exige `N° commande` avec lien Shopify sur la Fiche Location. Absent de la maquette. Le mettre dans l'en-tête ?
- [ ] D3 La zone d'upload des 2 étiquettes PDF n'a jamais été construite. Ni dans le volet actuel ni dans la maquette. Toujours due.
- [ ] D4 v15 impose 4 données par ligne Communications, la maquette en montre 3. Voir A7.8.

---

## E ter. Outils livrés le 02/09

- **`node build-review.js --demo`** → `review-AAAAMMJJ-demo.html`. Ajoute une location FICTIVE
  par colonne v15 vide (9 sur 14 avec les vraies données), pour que Gauthier puisse relire les
  étapes que les données réelles ne remplissent jamais. Recettes dans `demo-pipeline.js`.
  La colonne d'arrivée n'est jamais forcée: elle est déduite par `versV15()`, comme pour un
  vrai dossier, donc une carte mal placée signale un vrai bug, pas un décor. Les fiches sont
  préfixées `DEMO`, client « Démo », note explicite en tête du volet. **Aucune écriture Airtable.**
  Une colonne déjà occupée par un vrai dossier n'est pas remplie: la démo s'efface au fur et
  à mesure que les vraies locations avancent.
- **`node check-cgv-docx.js "chemin/CGV.docx"`**. Relit un .docx de CGV et refuse ce qui bloque
  la publication: placeholders `{{...}}`, mentions « à compléter » / « à insérer », médiateur non
  nommé (nom, adresse ET site, un placeholder ne passe pas), encadré des garanties légales
  absent, et les 20 montants des art. 2.1 à 2.5 comparés à `rental.js`. Sans dépendance: un
  .docx est un ZIP, `zlib` suffit. Sur la version du 01/09 il sort 8 bloquants, ce qui est
  exactement l'état connu. **À lancer dès que Gauthier renvoie le fichier propre**, pour
  vérifier que « propre » veut dire rempli et pas simplement effacé.

---

## E bis. Réponses de Gauthier du 02/09, point par point

| # | Sujet | Réponse | Suite |
|---|---|---|---|
| 1 | Prix de location | Faux conflit, la boutique facture bien la grille CGV, capture à l'appui | Clos, voir E1 |
| 2 | Délai de restitution caution | 7 jours ouvrés confirmés. Shopify rembourse en 5 à 10 jours, 7 est la moyenne | Corriger le texte boutique qui dit encore 5, voir E2 |
| 3 | Médiateur manquant | Inséré automatiquement à son insu, il renvoie un fichier propre | Vérifier que le médiateur est NOMMÉ, voir B8.1 |
| 4 | Encadré garanties légales | Idem | Vérifier qu'il est INSÉRÉ, voir B8.2 |
| 5 | Borne 48h du barème d'annulation | Il voit avec Lukas | OUVERT, bloque B5.2 |
| 6 | `Montant caution` modifiable | « Suis ce que Lukas a décidé » | TRANCHÉ: arbitrage Lukas 4 du 30/08, la caution est exactement ce qui est facturé au checkout, donc **lecture seule + ligne d'écart**. Déjà en place, ne rien changer |
| 7 | N° suivi aller/retour absents de la maquette | Il vérifie | OUVERT, voir D1. En attendant ils restent dans le repli « Suivi détaillé », rien ne casse |
| 8 | Batterie supplémentaire à 25 € | Il n'avait pas l'info. Prévue au tout début, retirée, sans doute remise depuis | OUVERT, à trancher avec Lukas, voir B10.6 |

Gauthier répond aux questions CRM proprement dites dans une passe suivante.

---

## E. Écarts thème en ligne contre CGV, vérifiés dans le code du thème

- [x] ~~**E1 PRIX DE LOCATION**~~ **FAUX CONFLIT, clos le 02/09. Ne pas rouvrir.**

  L'objet `prices:` de `location-configurator.liquid` n'est qu'un **repli**. Le thème l'écrase
  au chargement avec les prix réels des variantes Shopify:

  ```js
  if (bucket.sans && typeof bucket.sans.price === 'number') { MODELS[m].prices[dk] = bucket.sans.price; }
  ```

  Le littéral Liquid porte encore l'ancienne grille (Go 160/190/250, Pro 200/260/300,
  Carbon 280/340/420, Ultra 365/425/505), mais **la boutique en ligne facture exactement la
  grille des CGV art. 2.1**, vérifié le 02/09 sur `exoboost.fr/pages/location-exosquelette-hypershell`
  en lisant les pastilles de durée rendues, modèle par modèle:

| Modèle | Boutique en ligne 2j / 3j / 7j | CGV art. 2.1 | Écart |
|---|---|---|---|
| Go | 130 / 159 / 210 | 130 / 159 / 210 | aucun |
| Pro | 170 / 219 / 259 | 170 / 219 / 259 | aucun |
| Carbon | 240 / 279 / 350 | 240 / 279 / 350 | aucun |
| Ultra | 340 / 390 / 462 | 340 / 390 / 462 | aucun |

  Les 12 combinaisons sont conformes. Le conflit signalé à Gauthier le 02/09 venait d'une
  lecture du littéral Liquid, il l'a corrigé capture à l'appui. **Règle: pour dire ce que la
  boutique facture, lire la page en ligne, jamais le fichier de thème.** Le littéral périmé
  reste un piège: à nettoyer un jour, sans urgence, il n'a aucun effet.

- [ ] E2 Restitution de la caution. **TRANCHÉ par Gauthier le 02/09: on garde 7 jours ouvrés**
  dans les CGV. Raison donnée: le remboursement passe par Shopify, qui annonce 5 à 10 jours,
  donc 7 est la moyenne tenable. 5 jours était le souhait mais n'est pas garantissable.
  **Action côté boutique, pas côté CGV:** la page location promet encore « restituée
  intégralement sous 5 jours ouvrés » (`location-configurator.liquid` ligne 790, texte de
  thème, non piloté par les variantes, toujours en ligne le 02/09 sur les 4 modèles).
  **FAIT le 02/09 côté thème**, gate de synchro respecté (copie locale comparée au HTML en
  ligne avant édition, identique). `location-configurator.liquid` ligne 790 passe à 7 jours
  ouvrés. Plus aucun « 5 jours ouvrés » dans les fichiers déployés (`sections/`, `snippets/`,
  `templates/`); il en reste dans `.bak` et `location-configurator-preview.html`, qui ne sont
  référencés par aucun template et ne partent pas en ligne.

  **RESTE À FAIRE, hors dépôt:** la page `/pages/livraison-retour` affiche « Caution
  remboursée sous 5 jours ouvrés ». Ce texte n'est PAS dans le thème, il est dans le corps de
  la page côté admin Shopify. Saad doit l'éditer dans l'éditeur de pages.

  Après ces deux corrections, les 4 mentions du site diront 7 jours, comme les CGV art. 2.3.
  Note: la page location se contredisait, note « 5 jours ouvrés » et pastille « Caution
  libérée sous 7j ouvrés », les deux visibles en même temps. La pastille était déjà juste.
- [x] E3 Cautions et Option Sérénité du thème: conformes aux CGV, vérifié ligne par ligne.
- [ ] E4 Vérifier aussi `location-configurator-pro.liquid` (BISKO, ALTUO, Every, encore en coming soon) s'il porte des montants.

---

## F. Plan d'exécution

Principe: livrer d'abord ce qui ne casse rien, garder pour la fin ce qui dépend d'un déclencheur qui n'existe pas encore.

### Règles de sécurité, valables à chaque lot

- Avant de retirer un champ de l'écran, vérifier qu'aucun autre code ne le lit ou ne l'écrit. Le champ Airtable reste, seul l'affichage part.
- Ne jamais toucher au schéma Airtable sans `node backup-airtable.js` d'abord.
- Les 14 suites de tests doivent rester vertes à la fin de chaque lot.
- Faire relire une capture du volet à Gauthier avant tout déploiement.
- Aucun envoi client activé, file d'attente uniquement.
- Pas de déploiement VPS sans accord.

### Lot 0, à envoyer maintenant, ne bloque pas la suite

- [ ] F0.1 Gauthier: où saisit-on `N° suivi aller` et `N° suivi retour` ? (D1)
- [ ] F0.2 Gauthier: `N° commande` avec lien Shopify, en-tête ou supprimé ? (D2)
- [ ] F0.3 Gauthier et Lukas: E1, le thème facture plus cher que les CGV sur les 12 combinaisons. On baisse le thème ou on corrige les CGV ?
- [ ] F0.4 Gauthier: borne d'annulation, 2 jours ou 48 heures ? (B5.3)
- [ ] F0.5 Lukas: médiateur de la consommation, toujours pas désigné, bloque la publication des CGV et des contrats.

### Lot 1, cosmétique pur, zéro logique

Le plus gros de la maquette, sans aucun risque. `app.js` fonction `openDrawer()` et `styles.css`.

- [ ] F1.1 Créer les 8 titres de section en majuscules, style A9.5.
- [ ] F1.2 Renommer les 6 libellés: Machine envoyée, Prix location, Loyer final, Option Sérénité, Caution, Copier le texte.
- [ ] F1.3 Réordonner les champs selon les blocs A1 à A8.
- [ ] F1.4 Masquer les champs listés en A1.6 et A3.8, sans toucher aux champs Airtable.
- [ ] F1.5 Déplacer le bouton `Enregistrer` en bas.
- [ ] F1.6 Style lecture seule, grille 2 colonnes.
- [ ] F1.7 Capture envoyée à Gauthier. Point d'arrêt: attendre son retour avant le lot 2.

### Lot 2, champs calculés

- [ ] F2.1 `Étape` passe en affichage seul.
- [ ] F2.2 `Loyer final (clôture)` calculé à l'enregistrement, suppression du bouton de calcul.
- [ ] F2.3 Constante `CAUTIONS` dans `rental.js`, valeurs CGV art. 2.3.
- [ ] F2.4 `Montant caution` en lecture seule, avec alerte si la valeur Shopify diffère de la grille. Ne jamais écraser.
- [ ] F2.5 Test de parité: `CAUTIONS`, `TARIFS[].jour`, `VALEURS_REMPLACEMENT` contre les CGV.
- [ ] F2.6 Batterie de tests complète.

### Lot 3, nouveau champ Date de livraison

- [ ] F3.1 `node backup-airtable.js`.
- [ ] F3.2 Créer `LOCATIONS::Date de livraison`.
- [ ] F3.3 L'ajouter à `WRITES.LOCATIONS` dans `test-schema.js`.
- [ ] F3.4 L'afficher dans le bloc LIVRAISON, en lecture seule avec saisie de secours.
- [ ] F3.5 Ne pas brancher le cron 72h maintenant: il dépend du webhook Chronopost, qui n'existe pas encore.

### Lot 4, blocs message et historique

- [ ] F4.1 Scinder `Message à envoyer` en bloc SMS, sans le select Canal ni la date d'envoi.
- [ ] F4.2 Déplacer `blocExtensions` dans DATES & RALLONGE.
- [ ] F4.3 Refondre `remplirComms`: pastilles par canal, format d'horodatage, statut.
- [ ] F4.4 Refondre le bloc contrôles en INCIDENTS & ENTRETIENS LIÉS, deux lignes de liens.
- [ ] F4.5 Batterie de tests, puis capture à Gauthier.

### Lot 5, suppressions porteuses, seulement après accord

- [ ] F5.1 `Issue de la location`: le déplacer vers Parc ou clôture. Vérifier que `statutCalcule()` et la liste des ventes fonctionnent toujours.
- [ ] F5.1b `Caution remboursée`: même contrainte, voir A1.6b. Le déplacer vers le flux de clôture, jamais le supprimer tant qu'aucun autre code ne l'écrit.
- [ ] F5.1c Corriger la sémantique dépôt contre réception de `Date retour effective` (B2.8, B2.9). C'est une correction de facturation, la faire seule, avec ses tests, pas mélangée à du cosmétique.
- [ ] F5.2 Chronologie et journal: les retirer du volet une fois que le bloc pipeline de la carte les remplace vraiment.
- [ ] F5.3 Les 5 boutons d'action d'étape: ne les retirer qu'avec les déclencheurs Chronopost et Lumecav. Sinon garder une action de secours admin.

### Lot 6, bloc mail, marqué 2e temps par Gauthier

- [ ] F6.1 Ne rien construire tant que les lots 1 à 5 ne sont pas validés.

### Piste parallèle, CGV, sans code

- [ ] FP.1 Traiter E1 avant toute publication.
- [ ] FP.2 Obtenir le médiateur et l'encadré D.211-2.
- [ ] FP.3 Aligner E2, le délai de restitution de la caution.
- [ ] FP.4 Relire les nouveaux contrats à leur livraison, liste B10.3.
