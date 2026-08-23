# WhatsApp templates — Chemin WhatsApp V2

Source: `Chemin_WhatsApp_Process_Location_V2.docx`. Numbered on the nominal path V6.
Bodies are French, verbatim from Lukas.

13 messages: 6 nominal (steps 1, 2, 4, 5, 6, 7), 6 across the branches, 1 transverse SAV menu.
All sender = Bot / Exoboost unless noted.

**Meta constraint (from the proposal doc):** every business-initiated message has to be
submitted to Meta as a pre-approved template, category utility. Variables become `{{1}}`,
`{{2}}`. Freeze the texts before submitting, each later edit means a new approval round.
The SAV button menu is an interactive message inside the 24h window, which Meta allows.

---

## 1. Commande — Bienvenue et remerciement

**Trigger:** commande validée côté Exoboost

```
Bonjour {{prenom}} 👋

Merci pour votre commande, on est ravis de vous compter parmi nous !

Votre {{modele}} vous attend pour l'aventure. Petit rappel : votre location démarre à 18h le {{date_debut}} et se termine à 18h le {{date_fin}}.

Prochaine étape : vous allez recevoir votre contrat par email dans quelques minutes.
```

---

## 2. Paiement reçu — Invitation à signer

**Trigger:** contrat envoyé par email via Yousign

```
Votre contrat vient de vous être envoyé par email 📩

Signez-le rapidement pour finaliser votre réservation, ça prend moins de 2 minutes !
```

---

## 3. Dossier client

No message. Internal only.

---

## 4. Préparation carton et envoi — Carton en préparation

**Trigger:** contrôle pré-envoi validé, colis prêt à partir

```
Votre carton {{modele}} est en préparation 📦

Il sera disponible à partir de 18h le {{date_debut}}.

Pour plus de sécurité, nous avons sélectionné le point relais le plus proche de chez vous : {{adresse_point_relais}}

Vous ne pouvez pas vous y déplacer, ou vous souhaitez changer de point relais ? Répondez ici, on s'en occupe.
```

---

## 5. Réception par le client — Demande de confirmation réception

**Trigger:** livraison confirmée par le transporteur

```
Bienvenue dans l'aventure Exoboost 🚀

Notre équipe SAV reste disponible si besoin, répondez ici à tout moment.
```

---

## 6. Pendant la location, J-24h — Rappel fin de location

**Trigger:** automatic, 24h before the contractual end date

```
Votre location se termine demain à 18h !

Voici la checklist de retour :
1. Si l'appareil est sale, nettoyez-le avec un chiffon doux
2. Repliez-le et rangez-le dans son carton
3. Collez l'étiquette prépayée et déposez-le en point relais avant 18h

Vous voulez en profiter plus longtemps ? Rallonge jusqu'à 10h le lendemain pour {{prix_rallonge}} €, ou extension 2, 3 ou 7 jours à tarif réduit : {{lien_extension}}
```

This is the only place the rallonge and extension upsell appears. Deliberate, so the offer is
not duplicated across email and WhatsApp.

---

## 7. Retour — Confirmation de dépôt

**Trigger:** notification transporteur, colis pris en charge au point relais

```
On a bien la confirmation que vous avez déposé votre {{modele}} 👍

Il est en route vers nous. Dès réception et vérification, votre caution sera restituée sous 7 jours ouvrés. On vous tient au courant !
```

---

## 8. Réception et vérification du retour

No message. Internal only.

---

## 9. Clôture

No WhatsApp. Confirmation, facture, caution and review request go through email and the
Lucho combo (Appel, Email, SMS).

---

# Branches

## 5BIS. Réception, anomalie ou dommage

```
Pas de panique, on s'en occupe.

Pouvez-vous nous envoyer des photos ou une vidéo de l'anomalie constatée, avec une petite description ?
```

Customer sends photos and description, and fills the paper état des lieux from the box.

```
Merci, nous allons étudier la situation, notre service client vous recontacte au plus vite !
```

### Sous-branche, situation OK

```
Bonne nouvelle, tout est en ordre !

Bienvenue dans l'aventure Exoboost, notre SAV reste disponible si besoin.
```

---

## 7BIS. Points relais fermés, colis non déposé (vers 20h)

**Trigger:** 20h le jour de fin, colis non signalé comme déposé

```
Les points relais sont fermés pour ce soir.

Pas d'inquiétude : l'option rallonge est disponible ({{prix_rallonge}} €), ou vous pouvez prolonger votre location si besoin.
```

---

## 7TER. Palier retard, J+1

**Trigger:** rallonge expirée, toujours pas déposé

```
Petit rappel : votre {{modele}} n'a pas encore été déposé.

Sans régularisation sous 24h, un jour supplémentaire sera facturé ({{montant_jour}} €).

Besoin d'aide ou d'un peu plus de temps ? Dites-le-nous.
```

Accompanies the legal notification email (Art. 2). Same logic at J+2, J+3, J+4, adjusting the
day number and amount.

---

## Contrat non signé après paiement

**Trigger:** J+3 sans signature

```
Bonjour {{prenom}}, on a remarqué que votre contrat n'est pas encore signé.

Besoin d'aide pour finaliser votre réservation ? Un membre de notre équipe va vous appeler.
```

Lucho calls at J+3. Still unsigned at J+5 means automatic cancellation with a possible
retention as arrhes. Needs legal validation.

---

# Chemins transverses

## SAV et routing assistance

**Trigger:** message libre du client à tout moment

```
Bonjour ! Comment pouvons-nous vous aider ?
[ Problème technique ]   [ Question sur ma commande ]   [ Procédure de retour ]   [ Autre ]
```

Bot answers from the FAQ first. Escalate to a human only on a genuine breakdown (LED erreur,
arrêt inopiné, bruit anormal, odeur de brûlé), not on a comfort request.

## Proposition assistance étendue

On hold until the pricing model is decided. Nothing to build.
