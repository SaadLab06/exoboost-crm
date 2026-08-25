# Pipeline Global Exoboost V11

Converti depuis `docs/sources/original/Pipeline_Global_Exoboost_V11.xlsx` (feuille « Pipeline Global »).
Source de verite du process. 11 etapes, 20 taches, 10 attributs par tache.

Legende : 🟢 auto  🟠 manuel  SMS vert (≤160 car.)  Mail bleu (sans limite)  Relances orange  Questionnaire gris  |  En-tête ambre = tâche optionnelle  En-tête rouge = branche incident/litige

## Regles transverses

**Regle 1.** Tout contact client entrant passe par mail (jamais SMS) : accusé automatique + notification opérateur + clic-to-call.

**Regle 2.** Chaque email/SMS se logue automatiquement (template, canal, horodatage, statut).

**Regle 3.** Toute photo est prise via l'app CRM, dans l'ordre photo-puis-question, archivée avec libellé appareil + n° de location.

**Regle 4.** Le contrat non signé n'a aucune conséquence sur la location tant que le paiement est reçu — pur confort juridique et professionnalisme.

## Etapes et taches

### 0. NOUVEL APPAREIL

#### Réception nouvel appareil (Lumecav)

- **Déclencheur** : 🟠 Bouton « Nouvel appareil » dans le CRM, cliqué manuellement à la réception d'un appareil
- **Guide détaillé pas-à-pas** : 1. Cliquer sur le bouton « Nouvel appareil » / 2. Le questionnaire s'ouvre automatiquement / 3. Suivre l'ordre photo puis question, catégorie par catégorie / 4. Statut proposé automatiquement à l'issue / Ne se répète qu'une fois par appareil.
- **Côté client** : —
- **SMS (≤160 car.)** : —
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : QUESTIONNAIRE NOUVEL APPAREIL (ordre photo → question) : / 1. Libellé de l'appareil / 2. N° de série / 3. Modèle (champ libre) / 4. Date d'acquisition (auto) / 5. Photo structure/châssis / 6. Photo sangles/tissu / 7. Photo électronique / 8. Photo batterie (intérieur + extérieur) / 9. Connectivité : connecter l'appareil à l'application + vérifier que la batterie est pleinement chargée (pas de photo) / 10. Photo emballage → vérifié (câble + chargeur inclus) ? / 11. Anomalie constatée ? (texte libre, vide si rien) / 12. Réalisé par : Lucho / Benoit / Clémente / 13. Statut : Disponible / Hors service (auto-proposé selon Q11) /  / Ce questionnaire remplit le dossier de l'appareil (onglet Parc) ET sert de check aller pour la toute première location de cet appareil — aucun questionnaire de départ séparé n'est nécessaire pour ce 1er envoi.
- **Champs CRM renseignés (mapping)** : 🟢 Q1→Libellé 🟢Q2→N° série 🟢Q3→Modèle 🟢Q4→Date acquisition / 🟢 Q5-Q10→Photos (dossier référence appareil + check aller 1ère location) / 🟢 Q11→si remplie, crée Registre incidents (statut Ouvert, appareil bloqué Hors service) / 🟠 Q12→traçabilité 🟢Q13→Statut
- **Onglet CRM** : Parc

### 1. COMMANDE

#### Création commande (CRM)

- **Déclencheur** : 🟢 Webhook Shopify « order paid »
- **Guide détaillé pas-à-pas** : 1. Webhook reçu / 2. Créer/rattacher fiche Client / 3. Créer fiche Location avec toutes les infos de commande / Aucune saisie manuelle.
- **Côté client** : Passe commande, remplit le formulaire d'éligibilité, paye
- **SMS (≤160 car.)** : —
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Client : nom, tél, email, adresse (Shopify) / 🟢 Client : âge, mensurations, contre-indications, conditions d'usage (formulaire) / 🟢 Location : modèle, dates, loyer initial, caution, Option Sérénité
- **Onglet CRM** : Clients / Planning

#### Confirmation client (CRM)

- **Déclencheur** : 🟢 Automatique, juste après création de la commande
- **Guide détaillé pas-à-pas** : Envoi immédiat et automatique du mail + SMS de bienvenue.
- **Côté client** : Reçoit la confirmation
- **SMS (≤160 car.)** : « Votre {{modele}} est bien réservé ! Le contrat à signer vous attend dans votre boîte mail. À très vite, l'équipe Exoboost » (≈120 car.)
- **Mail** : MAIL 1 — Confirmation de commande / Objet : Commande achat, location « {{modele}} » / Bonjour {{prenom}}, /  / Votre {{modele}} est réservé, on est ravis de vous compter parmi nous ! /  / Voici le récap de votre commande : / 📍 Livraison : {{adresse_client}} / 📅 Location : du {{date_debut}} au {{date_fin}} (départ et retour à 18h) / 💳 Prix : {{loyer_total_ttc}} € /  / Votre contrat arrive juste après dans un autre email, il ne vous restera plus qu'à signer pour tout boucler. /  / À très vite, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Communications : mail + SMS envoyés, horodatage
- **Onglet CRM** : Planning

### 2. CONTRAT

#### Signature contrat (CRM)

- **Déclencheur** : 🟢 Automatique, juste après confirmation commande
- **Guide détaillé pas-à-pas** : Solution maison, sans OTP : / 1. Email avec liasse contractuelle complète / 2. Client fait défiler toutes les pages / 3. Cases à cocher (lecture confirmée + renonciation rétractation) / 4. Clic « Signer » = signature / 5. Contrat signé renvoyé par mail + archivé /  / Le contrat reste une couche de professionnalisme et de preuve, pas une condition bloquante : le paiement suffit à valider la location, signé ou non.
- **Côté client** : Reçoit, lit, coche, signe
- **SMS (≤160 car.)** : —
- **Mail** : MAIL 2 — Envoi du contrat / Objet : Votre contrat de location est prêt à signer / Bonjour {{prenom}}, /  / Votre paiement est bien passé, merci ! Il ne reste plus qu'une étape avant l'aventure : signer votre contrat de location. /  / 👉 {{lien_signature}} /  / Ça prend à peine 2 minutes, promis. /  / À très vite, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Capture auto à chaque étape : horodatage serveur, IP, user-agent, Message-ID, hash SHA-256 du contrat signé / 🟢 Statut (envoyé/en attente/signé), date envoi, date signature, lien PDF archivé
- **Onglet CRM** : Planning

#### Relance signature — mail J+1 / J+3 (CRM)

- **Déclencheur** : 🟢 Cron : J+1 et J+3 après envoi, si toujours pas signé
- **Guide détaillé pas-à-pas** : Deux relances mail automatiques, pas de plafond de tentative, pas d'appel humain associé, pas de conséquence sur la location (déjà validée par le paiement).
- **Côté client** : Reçoit le rappel, peut signer directement depuis le mail
- **SMS (≤160 car.)** : —
- **Mail** : J+1 — MAIL 2bis / Bonjour {{prenom}}, /  / On voulait juste vous faire un petit rappel : votre contrat de location n'est pas encore signé. /  / Pas d'inquiétude, ça reste simple et rapide : {{lien_signature}} /  / Une question ? On est là. /  / L'équipe Exoboost /  / J+3 — MAIL 2ter / Bonjour {{prenom}}, /  / Votre contrat attend toujours votre signature, 3 jours après son envoi. On préfère vous le rappeler pour que tout soit en règle avant le début de votre location. /  / 👉 {{lien_signature}} /  / À bientôt, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Nombre de relances mail envoyées (J+1 / J+3)
- **Onglet CRM** : Planning

### 3. PRÉPARATION

#### Étiquette (Jay)

- **Déclencheur** : 🟢 Automatique dès signature du contrat confirmée
- **Guide détaillé pas-à-pas** : 1. CRM notifie Jay : « Étiquette à créer pour {{numero_location}} » / 2. Jay génère l'étiquette via l'API Chronopost / 3. Jay sélectionne le point relais le plus proche de l'adresse client / 4. Étiquette + point relais enregistrés dans le CRM
- **Côté client** : —
- **SMS (≤160 car.)** : —
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 N° suivi aller (généré par API Chronopost) / 🟠 Point relais (choisi par Jay)
- **Onglet CRM** : Planning

#### Préparation du carton (Lumecav)

- **Déclencheur** : 🟢 Notification CRM dès l'étiquette créée : « Expédition à préparer »
- **Guide détaillé pas-à-pas** : Guide affiché pas à pas dans l'app, une étape à la fois : / 1. La batterie est-elle chargée à 100% ? / 2. L'appareil fonctionne-t-il correctement ? / (si appareil déjà en circulation : ces 2 points suffisent, basés sur le dernier Contrôle & Entretien du retour précédent ; si 1er envoi, déjà couvert par l'étape 0) / 3. Mettre l'exosquelette dans le carton / 4. Mettre le chargeur et le câble / 5. Ajouter l'état des lieux papier / 6. Fermer le carton / 7. Coller l'étiquette de retour prépayée / 8. Coller l'étiquette d'envoi / 9. Photo du carton fermé, étiquette bien visible
- **Côté client** : —
- **SMS (≤160 car.)** : —
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : Checklist séquentielle simple (pas de catégories), photo finale obligatoire avant validation
- **Champs CRM renseignés (mapping)** : 🟢 Fiche état des lieux (aller) générée automatiquement à partir des réponses / 🟢 Photo carton + étiquette archivée
- **Onglet CRM** : Planning

### 4. EXPÉDITION

#### Confirmation expédition (Lumecav)

- **Déclencheur** : 🟠 Dès le carton scellé et la photo prise
- **Guide détaillé pas-à-pas** : Dépôt du colis auprès du transporteur. La photo carton+étiquette (tâche précédente) fait foi de preuve d'expédition conforme.
- **Côté client** : —
- **SMS (≤160 car.)** : —
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Étape → Expédié, horodatage (manuel, dépôt physique) / 🟢 Statut Parc de l'appareil → « En location » (automatique, déclenché par l'API Chronopost à la prise en charge du colis, indépendamment de cette confirmation manuelle)
- **Onglet CRM** : Planning

### 5. RÉCEPTION

#### Relance signature — SMS à réception (CRM)

- **Déclencheur** : 🟢 Webhook Chronopost « colis livré au point relais » ET contrat non signé à cet instant
- **Guide détaillé pas-à-pas** : Un seul SMS, envoyé uniquement si le contrat n'est pas signé au moment de la livraison. Reste une relance de courtoisie, sans blocage : le client récupère son appareil normalement même sans avoir signé, le paiement suffisant.
- **Côté client** : Reçoit un SMS combinant l'arrivée du colis et l'invitation à signer
- **SMS (≤160 car.)** : « {{prenom}}, votre {{modele}} est arrivé ! Pensez à signer votre contrat pour en profiter dès maintenant ! : {{lien_signature}} » (≈115 car.)
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Déclenchement conditionnel selon statut signature au moment du webhook
- **Onglet CRM** : Planning

#### Confirmation réception (CRM)

- **Déclencheur** : 🟢 API Chronopost « colis livré au point relais »
- **Guide détaillé pas-à-pas** : Envoi automatique du mail (PJ : guide d'utilisation, guide de démarrage, guide de retour, fiche état des lieux) + SMS d'arrivée. Bascule l'étape à Réception. Timer 72h démarre : accord tacite si le client ne signale rien (Art. 7).
- **Côté client** : Réceptionne, confirme ou signale un problème par mail
- **SMS (≤160 car.)** : « Bonne nouvelle ! Votre {{modele}} est à votre point relais : {{adresse_point_relais}}. Les guides sont dans votre boîte mail ! Profitez de l'aventure ! » (≈140 car.)
- **Mail** : MAIL 3 — Votre exosquelette est arrivé (PJ : guide d'utilisation, guide de démarrage, guide de retour, fiche état des lieux) / Objet : Votre {{modele}} est arrivé / Bonjour {{prenom}}, /  / Votre {{modele}} vient d'arriver à votre point relais : {{adresse_point_relais}}. Vous pouvez aller le récupérer dès que vous voulez ! /  / On a glissé en pièce jointe tout ce qu'il vous faut pour bien démarrer : guide d'utilisation, guide de démarrage, guide de retour, et votre fiche d'état des lieux. /  / Profitez bien de l'aventure, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Étape → 5. Réception / 🟢 Communications : horodatage réception / confirmation tacite à 72h
- **Onglet CRM** : Planning

### 6. PENDANT LA LOCATION

#### Rappel J-24h (CRM)

- **Déclencheur** : 🟢 Cron automatique : date_fin − 24h
- **Guide détaillé pas-à-pas** : Envoi automatique du rappel + checklist + propositions rallonge/extension.
- **Côté client** : Décide de rendre à date, prendre la rallonge, ou étendre
- **SMS (≤160 car.)** : « Votre location se termine demain à 18h, vous voulez en profiter plus longtemps ? {{lien_extension}} » (≈95 car.)
- **Mail** : MAIL 4 — Rappel fin de location (PJ : plaquette de retour) / Objet : Votre location se termine demain / Bonjour {{prenom}}, /  / Et voilà, votre location de {{modele}} touche à sa fin, elle se termine demain à 18h ! /  / Vous trouverez ci-joint la plaquette de retour avec toute la procédure, pour que tout se passe bien. /  / Si vous voulez en profiter un peu plus, vous pouvez prolonger votre location directement ici : {{lien_extension}} /  / On espère que vous avez profité à fond, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Déclenché automatiquement, aucune saisie
- **Onglet CRM** : Planning

#### Contact client (Jay)

- **Déclencheur** : 🟠 Client envoie un mail à n'importe quel moment de la location (réception, anomalie, question, problème en cours d'usage)
- **Guide détaillé pas-à-pas** : 1. Client envoie un mail — canal de contact unique, pas de SMS / 2. CRM envoie un accusé de réception automatique / 3. CRM notifie Jay / 4. Jay ouvre la fiche location depuis la notification / 5. Jay clique sur le numéro du client → appel direct / 6. Jay décide au cas par cas (OK / remboursement / envoi modèle en surclassement / conseil d'usage) et consigne si besoin dans le Registre incidents /  / Unifie tous les motifs de contact client pendant la location, qu'il s'agisse d'un souci à la réception ou en cours d'usage — un seul circuit, pas de distinction de canal ou de moment.
- **Côté client** : Envoie un mail avec éventuellement photos/vidéo, reçoit l'accusé automatique, reçoit l'appel de Jay
- **SMS (≤160 car.)** : —
- **Mail** : MAIL AUTOMATIQUE — Accusé de réception / Bonjour {{prenom}}, /  / Merci pour votre message, on vient de le recevoir ! /  / Notre équipe revient vers vous au plus vite, généralement dans l'heure. /  / À très bientôt, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟠 Registre incidents (si nécessaire) : type, description, photos, résolution, montant, statut
- **Onglet CRM** : Incidents

#### Prolongation (Jay ?)

- **Déclencheur** : 🟠 Client demande une rallonge ou une extension — opérateur à confirmer, le responsable tranchera
- **Guide détaillé pas-à-pas** : 1. Jay (à confirmer) crée manuellement une nouvelle commande Shopify pour la prolongation / 2. Envoie cette commande au client pour paiement / 3. Une fois payée, webhook Shopify met à jour automatiquement la fiche
- **Côté client** : Reçoit et paye la commande de prolongation
- **SMS (≤160 car.)** : —
- **Mail** : MAIL 4.1 — Prolongation de location / Objet : Votre location est prolongée ! / Bonjour {{prenom}}, /  / Votre prolongation est bien enregistrée, parfait ! /  / 📅 Nouvelle date de fin : {{nouvelle_date_fin}} / 💳 Montant : {{montant_prolongation}} € /  / Le reste ne change pas, vous recevrez votre rappel habituel 24h avant cette nouvelle date. /  / Profitez-en bien, / L'équipe Exoboost /  / MAIL 4.2 — Rappel fin de prolongation (PJ : plaquette de retour) / Objet : Votre location prolongée se termine demain / Bonjour {{prenom}}, /  / Petit rappel : votre location prolongée de {{modele}} se termine demain à 18h ({{nouvelle_date_fin}}). /  / Si vous avez égaré la procédure envoyée au début de votre location, vous la retrouverez ci-joint. /  / À bientôt, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟠 Création commande = manuelle (opérateur à confirmer) / 🟢 Webhook Shopify « order paid » (2e commande) → rallonge/extension prise, nouvelle date de fin, loyer final recalculé
- **Onglet CRM** : Planning

### 7. RETOUR

#### Confirmation dépôt (CRM)

- **Déclencheur** : 🟢 API Chronopost « colis scanné en dépôt »
- **Guide détaillé pas-à-pas** : Aucune action manuelle. Arrête automatiquement le compteur de retard. Mail uniquement.
- **Côté client** : Dépose le colis, rien à signaler
- **SMS (≤160 car.)** : —
- **Mail** : MAIL — Dépôt confirmé / Objet : On a bien reçu la confirmation de votre dépôt / Bonjour {{prenom}}, /  / Votre {{modele}} nous a bien été confirmé comme déposé, merci beaucoup ! /  / Il est en route vers nous. Une fois réceptionné et vérifié, votre caution vous sera restituée sous 7 jours ouvrés. /  / Merci pour cette location, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Date retour effective / 🟢 N° suivi retour
- **Onglet CRM** : Planning

#### Escalade retard (CRM)

- **Déclencheur** : 🟢 Cron : vérifie à 20h puis chaque jour à 10h si dépôt confirmé
- **Guide détaillé pas-à-pas** : Escalade automatique par paliers : ~20h fermeture point relais, J+1 à J+4 notification + 24h avant débit, J+5 mise en demeure.
- **Côté client** : Régularise ou ne répond pas
- **SMS (≤160 car.)** : ~20h — SMS 6bis : « Points relais fermés. Rallonge dispo ({{prix_rallonge}} €). » (≈55 car.) / J+1 — SMS 6ter : « {{modele}} pas déposé. {{montant_jour}} € si pas régularisé sous 24h. » (≈75 car.)
- **Mail** : J+1 à J+4 — MAIL 4bis (répété chaque jour) / Bonjour {{prenom}}, /  / On n'a pas encore reçu la confirmation du dépôt de votre {{modele}}. Pas de souci, vous pouvez encore régulariser : l'option rallonge reste disponible ({{prix_rallonge}} €). /  / Sans nouvelle sous 24h, {{montant_jour}} € seront débités au titre d'un jour de location supplémentaire (jour {{numero_jour}}). /  / N'hésitez pas à nous écrire si besoin, / L'équipe Exoboost /  / J+5 — MAIL 4ter (mise en demeure) / Bonjour {{prenom}}, /  / Votre exosquelette {{modele}} n'a toujours pas été restitué, {{jours_retard}} jours après la date de fin de votre location. /  / Sans restitution sous 48h, nous serons dans l'obligation de débiter la valeur de remplacement de l'appareil ({{valeur_remplacement}} €) et d'engager les démarches prévues à l'article 14bis de votre contrat. /  / Nous restons à votre disposition pour trouver une solution rapidement, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Jours de retard facturés + montant (calcul automatique) / 🟠 Registre incidents : type = retard retour, si escalade prolongée
- **Onglet CRM** : Planning / Incidents

### 8. CONTRÔLE RETOUR

#### Contrôle & Entretien (Lumecav)

- **Déclencheur** : 🟢 Notification CRM : « {{libellé}} arrivé à Lumecav » (API Chronopost)
- **Guide détaillé pas-à-pas** : 1. Ouvrir la fiche depuis la notification / 2. Filmer l'étiquette et l'ouverture du carton (vidéo, avant de sortir l'appareil) / 3. Suivre le questionnaire (photo puis question, catégorie par catégorie) / 4. Nettoyer si besoin / 5. Mettre la batterie à charger avant de clôturer / 6. Sélectionner qui a réalisé le contrôle
- **Côté client** : —
- **SMS (≤160 car.)** : —
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : Vidéo d'ouverture (étiquette + carton) archivée en premier. /  / QUESTIONNAIRE CONTRÔLE & ENTRETIEN (ordre photo → question) : / 1. Appareil pré-rempli automatiquement / 2. Photo structure/châssis → trace visible ? / 3. Photo sangles/tissu → trace visible ? / 4. Photo électronique → trace/dysfonctionnement ? / 5. Photo batterie (intérieur + extérieur) → trace/anomalie ? / 6. Connectivité (Bluetooth) fonctionne ? (pas de photo) / 7. Photo emballage → complet et bon état ? / 8. Nettoyage effectué ? / 9. Batterie mise à charger ? (obligatoire pour clôturer) / 10. Type d'intervention : Nettoyage / Réparation / 11. Description (facultatif) / 12. Réalisé par : Lucho / Benoit / Clémente / 13. Photos déjà prises aux étapes précédentes, jointes automatiquement /  / Une réponse positive (Q2-Q5) ou négative (Q6-Q7) déclenche automatiquement une ligne Registre incidents
- **Champs CRM renseignés (mapping)** : 🟢 Vidéo d'ouverture archivée sur la fiche Location / 🟢 Q1→Libellé/N° série (Entretien+Location) 🟢Q2-Q7→État retour, Dommages constatés (Location), si positif→Description (Incidents) 🟢Q8→Type=Nettoyage 🟠Q9→action non stockée 🟢Q10→Type 🟢Q11→Description 🟢Q12→Réalisé par 🟢Q13→Lien photos (Entretien)+Photos état des lieux retour (Location) 🟢Date+Référence location→auto / 🟢 Connecte ce retour au prochain départ prévu du même modèle
- **Onglet CRM** : Entretien

### 9. CLÔTURE

#### Clôture bon état (CRM)

- **Déclencheur** : 🟠 Validation manuelle du contrôle (bouton « Clôturer, bon état »)
- **Guide détaillé pas-à-pas** : Déclenche automatiquement, sans validation supplémentaire : remboursement caution via API paiement, génération facture, envoi séquence mail + SMS. Pas de passage par l'étape 10, réservée aux cas avec retenue.
- **Côté client** : Reçoit confirmation, facture, remboursement, demande d'avis
- **SMS (≤160 car.)** : « Merci {{prenom}} ! Votre caution sera remboursée sous 7 jours ouvrés. » (≈65 car.)
- **Mail** : MAIL 5.1 — Confirmation + caution (PJ fiche état des lieux) / Objet : Tout est en ordre, merci pour cette location ! / Bonjour {{prenom}}, /  / Bonne nouvelle : votre {{modele}} est bien rentré, et tout est nickel ! /  / Votre caution de {{depot_garantie}} € va vous être restituée sous 7 jours ouvrés. /  / Merci pour le soin apporté à l'appareil, à très bientôt on l'espère, / L'équipe Exoboost /  / MAIL 5.2 — Facture (PJ : facture) / Objet : Votre facture, location {{modele}} / Bonjour {{prenom}}, /  / Voici votre facture pour la location de {{modele}}, en pièce jointe. /  / Merci encore pour votre confiance, / L'équipe Exoboost /  / MAIL 5.3 — Confirmation remboursement / Objet : Votre caution vous a été restituée / Bonjour {{prenom}}, /  / Bonne nouvelle : votre caution de {{montant_restant}} € vient d'être restituée sur votre moyen de paiement ! /  / Merci d'avoir choisi Exoboost, / L'équipe Exoboost /  / MAIL 5.4 — Demande d'avis (achat retiré, pas de proposition de vente) / Objet : Votre avis compte pour nous / Bonjour {{prenom}}, /  / On espère que votre aventure avec {{modele}} vous a plu ! /  / Si vous avez deux minutes, votre avis nous aide énormément à nous améliorer : {{lien_avis}} /  / Merci pour votre confiance, / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Caution remboursée = Oui + montant / 🟢 Loyer final (figé) / 🟢 Fiche état des lieux aller-retour générée et envoyée / 🟠 Suivi avis (combo Appel/SMS, Lucho)
- **Onglet CRM** : Planning

#### Calcul retenue proposé (CRM)

- **Déclencheur** : 🟢 Dommages constatés au questionnaire de contrôle (étape 8)
- **Guide détaillé pas-à-pas** : Le système propose automatiquement un montant de retenue à partir du barème et des dommages saisis. Ne part nulle part tant que l'étape 10 (validation Lukasz) n'est pas passée.
- **Côté client** : —
- **SMS (≤160 car.)** : —
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Montant de retenue proposé (calcul assisté, non final)
- **Onglet CRM** : Incidents

### 10. FACTURATION FINALE (SI RETENUE)

#### Validation retenue caution (Lukasz)

- **Déclencheur** : 🟠 Dès qu'un montant de retenue est proposé par le système
- **Guide détaillé pas-à-pas** : 1. Lukasz reçoit une notification de validation à faire / 2. Il ouvre la fiche, vérifie les dommages et le calcul proposé / 3. Il approuve le montant tel quel, ou l'ajuste manuellement / 4. Une fois validé, débloque l'envoi de la facture et du mail au client
- **Côté client** : —
- **SMS (≤160 car.)** : —
- **Mail** : —
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟠 Montant de retenue validé (par Lukasz, peut différer du montant proposé) / 🟠 Date de validation
- **Onglet CRM** : Incidents

#### Envoi facture et clôture litige (CRM)

- **Déclencheur** : 🟢 Validation Lukasz effectuée
- **Guide détaillé pas-à-pas** : Déclenche automatiquement, seulement après validation : facture nette, mail récapitulatif, remboursement du solde de caution.
- **Côté client** : Reçoit le récapitulatif de dommages, la facture, le solde remboursé ; dispose de 72h pour contester
- **SMS (≤160 car.)** : —
- **Mail** : MAIL 5bis — Clôture mauvais état (PJ fiche état des lieux + facture) / Objet : Récapitulatif de votre retour, retenue sur caution / Bonjour {{prenom}}, /  / Suite à la vérification de votre retour, nous avons constaté les éléments suivants : {{liste_dommages_barème}} (photos jointes). /  / Retenue sur caution : {{montant_retenu}} € / Caution restituée : {{montant_restant}} € /  / Vous disposez de 72h pour nous faire part de toute remarque. /  / L'équipe Exoboost
- **Relances / branches** : —
- **Questionnaire (ordre : photo puis question)** : —
- **Champs CRM renseignés (mapping)** : 🟢 Caution remboursée = Partielle + montant retenu + montant remboursé / 🟢 Fiche état des lieux aller-retour générée et envoyée / 🟠 Registre incidents : Résolution + Montant (finalisés)
- **Onglet CRM** : Incidents

