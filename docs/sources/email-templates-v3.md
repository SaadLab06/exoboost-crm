# Email templates — Chaîne d'emails V3

Source: `Rental_Automation_Proposal` folder, `1Chaine_Emails_Process_Location_V3.docx`.
Numbered on the nominal path V6. Bodies are French, verbatim from Lukas.

**These are the email templates. They exist.** `MODELES MESSAGES` in Airtable holds 11 SMS
and 0 email, so this is a data entry job on our side, not something to ask Lukas for.

10 templates below: 7 nominal (steps 1, 2, 4, 6 and three at step 9), 3 branches (7BIS, 7TER, 9BIS).

---

## Variables used

`{{prenom}}` `{{modele}}` `{{adresse_client}}` `{{adresse_point_relais}}` `{{date_debut}}`
`{{date_fin}}` `{{loyer_total_ttc}}` `{{lien_yousign}}` `{{depot_garantie}}` `{{montant_restant}}`
`{{montant_retenu}}` `{{montant_jour}}` `{{numero_jour}}` `{{jours_retard}}` `{{prix_rallonge}}`
`{{valeur_remplacement}}` `{{liste_dommages_barème}}` `{{lien_avis}}` `{{lien_achat}}`

`{{valeur_remplacement}}` and `{{liste_dommages_barème}}` are the two still blocked on Lukas
(A1 damage schedule, A2 replacement value). Everything else is derivable from Airtable + Shopify.

---

## 1. Commande — Confirmation de commande

**Trigger:** commande validée côté Exoboost
**Objet:** Commande achat, location « {{modele}} »

```
Bonjour {{prenom}},

Voici le récapitulatif de votre commande :

Adresse de livraison : {{adresse_client}}
Modèle : {{modele}}
Dates de location : du {{date_debut}} au {{date_fin}}
Prix : {{loyer_total_ttc}} €

Rappel : votre location démarre à 18h le {{date_debut}} et se termine à 18h le {{date_fin}}.

L'équipe Exoboost
```

---

## 2. Paiement reçu — Envoi du contrat Yousign

**Trigger:** paiement confirmé
**Objet:** Votre contrat de location est prêt à signer

```
Bonjour {{prenom}},

Votre paiement a bien été reçu. Voici le lien pour signer électroniquement votre contrat de location :

{{lien_yousign}}

L'équipe Exoboost
```

Note from the doc: Yousign chases the customer itself if unsigned. No manual email reminder.

---

## 3. Dossier client

No email. Internal only: Fiche de vie and pre-send check.

---

## 4. Préparation carton et envoi — Carton en préparation

**Trigger:** contrôle pré-envoi validé, colis prêt à partir
**Objet:** Votre carton {{modele}} est en préparation
**Attachments:** guide d'utilisation, guide de démarrage, guide de retour

```
Bonjour {{prenom}},

Votre carton est en préparation. Il sera disponible à partir de 18h le {{date_debut}} à l'adresse suivante :

{{adresse_point_relais}}

Vous trouverez en pièce jointe :
- Le guide d'utilisation
- Le guide de démarrage
- Le guide de retour

L'équipe Exoboost
```

---

## 5. Réception par le client

No conversational email. A paper état des lieux ships in the box, filled only if there is a
problem. Reception confirmation goes through WhatsApp.

---

## 6. Pendant la location, J-24h — Rappel fin de location

**Trigger:** automatic, 24h before the contractual end date
**Objet:** Votre location se termine demain
**Attachments:** plaquette de retour

```
Bonjour {{prenom}},

Votre location de {{modele}} se termine demain à 18h.

Vous trouverez ci-joint la plaquette de retour avec la procédure complète.

L'équipe Exoboost
```

Extension and rallonge upsell are deliberately WhatsApp only, so the offer is not duplicated
across two channels.

---

## 7. Retour

No email on a normal drop-off. See branch 7BIS / 7TER below.

---

## 8. Réception et vérification du retour

No email. Internal: Fiche de vie, post-reception check, Entretiens.

---

## 9. Clôture — Confirmation et restitution caution

**Trigger:** check retour effectué, aucun dommage constaté
**Objet:** Tout est en ordre, merci pour cette location !

```
Bonjour {{prenom}},

Votre exosquelette {{modele}} est bien rentré, en parfait état.

Votre caution de {{depot_garantie}} € vous sera restituée sous 7 jours ouvrés.

L'équipe Exoboost
```

## 9. Clôture — Confirmation remboursement caution

**Trigger:** remboursement caution effectué côté paiement
**Objet:** Votre caution vous a été restituée

```
Bonjour {{prenom}},

Votre caution de {{montant_restant}} € vient d'être restituée sur votre moyen de paiement.

L'équipe Exoboost
```

## 9. Clôture — Demande d'avis (volet email du combo Lucho)

**Trigger:** après clôture, géré par Lucho en combo Appel + Email + SMS
**Objet:** Votre avis compte pour nous

```
Bonjour {{prenom}},

Vous avez apprécié votre location ? Deux minutes suffisent pour nous laisser un avis : {{lien_avis}}

Et si l'expérience vous a convaincu, profitez d'un bon de réduction pour l'achat de votre {{modele}} : {{lien_achat}}

L'équipe Exoboost
```

`{{lien_avis}}` is TODO item A6, still to get from Lukas.

---

# Branches

## 5BIS. Réception, mauvais état

No email. Handled entirely on WhatsApp (photos, resolution).

---

## 7BIS. Retour non effectué — Palier retard

**Trigger:** retard constaté. Sent **before** each daily debit, never after.
**Objet:** Un jour supplémentaire sera facturé sauf régularisation

```
Bonjour {{prenom}},

Nous n'avons pas reçu confirmation du dépôt de votre {{modele}}.

Pas d'inquiétude : l'option rallonge est disponible ({{prix_rallonge}} €), ou vous pouvez prolonger votre location si besoin.

Sans régularisation sous 24h, {{montant_jour}} € seront débités au titre d'un jour de location supplémentaire (jour {{numero_jour}}).

L'équipe Exoboost
```

Art. 2 du contrat. Repeats at each tier J+1 to J+4, adjusting `{{numero_jour}}` and
`{{montant_jour}}`. **Always sent at least 24h before the matching debit.**

---

## 7TER. Non-restitution — Mise en demeure

**Trigger:** J+5 calendar days after the contractual end date, device still not returned
**Objet:** Mise en demeure, non-restitution de votre exosquelette

```
Bonjour {{prenom}},

Votre exosquelette {{modele}} n'a toujours pas été restitué, {{jours_retard}} jours après la date de fin de votre location.

Sans restitution sous 48h, nous nous réservons le droit de débiter la valeur de remplacement de l'appareil ({{valeur_remplacement}} €) et d'engager les démarches prévues à l'article 14bis de votre contrat.

L'équipe Exoboost
```

Blocked on A2 (replacement value per model).

---

## 9BIS. Clôture, mauvais état

**Trigger:** check retour effectué, dommages constatés
**Objet:** Récapitulatif de votre retour, retenue sur caution

```
Bonjour {{prenom}},

Suite à la vérification de votre retour, nous avons constaté les éléments suivants :

{{liste_dommages_barème}} (photos jointes)

Retenue sur caution : {{montant_retenu}} €
Caution restituée : {{montant_restant}} €

L'équipe Exoboost
```

Blocked on A1 (damage schedule).
