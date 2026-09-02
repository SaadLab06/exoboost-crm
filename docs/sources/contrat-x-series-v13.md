# Contrat de location V13 — Hypershell X Series

> **DOCUMENT DE REFERENCE POUR LE CONTRAT depuis le 02/09/2026.** Reçu de Gauthier le
> 02/09 en fin de journée, avec `CGV_Exoboost_V5.docx` (voir [`cgv-v5.md`](cgv-v5.md)).
> Supersède `contrat-location-v6.md`, périmé depuis le 30/08.
>
> Original : `original/Contrat_Exoboost_X_Series_V13.docx` (le fichier reçu s'appelait
> `Contrat_Exoboost_X_Series_V13(2).docx`, le `(2)` vient du téléchargeur, contenu identique).
>
> Contenu clé verbatim ci-dessous. Le docx fait foi en cas d'écart.

## Message de Gauthier qui accompagne le document (02/09)

> « le contrat. C'est un contrat avec les 4 modèles, faut juste changer les champs pour
> modèle, ça sera plus simple comme ça plutot que d'avoir un contrat différent par modèle »

C'est la réponse à la question restée ouverte depuis le 30/08 (« nouveaux contrats par
modèle à venir »). **Il n'y aura pas quatre contrats.** Un seul document couvre Go, Pro,
Carbon et Ultra ; les quatre grilles (loyer, pénalité, dépôt, Option Sérénité, valeur de
remplacement) sont écrites en toutes lettres dans les articles, et les Conditions
particulières portent des champs de fusion que le CRM remplit à la génération.

## Champs de fusion du document

Quinze variables, toutes en `{{...}}`, toutes dans les Conditions particulières.

| Variable | Source côté CRM |
|---|---|
| `{{nom_prenom_locataire}}` | fiche CLIENTS, sync Shopify |
| `{{date_naissance}}` | **abandonné** (Gauthier 02/09 16:10 : pas obligatoire, on ne la référence plus) |
| `{{adresse_locataire}}` | fiche CLIENTS, sync Shopify |
| `{{email_locataire}}` | fiche CLIENTS, sync Shopify |
| `{{telephone_locataire}}` | fiche CLIENTS, sync Shopify |
| `{{numero_serie_appareil}}` | fiche FLOTTE, champ `N° de série` |
| `{{modele}}` | LOCATIONS `Modèle commandé`, ou FLOTTE `Modèle` |
| `{{numero_serie_batterie}}` | **abandonné** (Gauthier 02/09 16:10 : utile pour le tracking mais pas nécessaire dans un 1er temps) |
| `{{date_debut}}` | LOCATIONS `Date début`, auto-remplie par `shopify-sync.js` |
| `{{date_fin}}` | LOCATIONS `Date fin prévue`, idem |
| `{{duree_jours}}` | calculable, pas encore exposé par `fillTemplate()` |
| `{{loyer_total_ttc}}` | LOCATIONS `Prix location`, idem |
| `{{depot_garantie}}` | `Rental.cautionAttendue()`, déjà calculé et testé |
| `{{option_serenite_souscrite}}` | LOCATIONS `Option Sérénité` |
| `{{date_signature }}` | **noter l'espace avant `}}`**, présent deux fois dans le docx |

Un piège restant pour l'implémentation, non résolu :

- `{{date_signature }}` porte une espace à l'intérieur des accolades, aux deux occurrences.
  Un remplacement sur `{{date_signature}}` ne trouvera rien. Soit le motif tolère les
  espaces, soit on demande à Gauthier de corriger le docx.

`{{date_naissance}}` et `{{numero_serie_batterie}}` sont **abandonnés** (Gauthier, 02/09
16:10, réponse au message envoyé avec les 3 points). Pas besoin d'un contrat corrigé pour
l'instant, le CRM arrête simplement de les référencer ; s'il renvoie une version pour une
autre raison, les retirer à cette occasion.

## Structure

1. Convention de preuve (contractualisation électronique), 5 étapes de signature
2. Conditions particulières (Loueur, identité Locataire, objet, dates, dépôt, Option Sérénité)
3. Conditions générales, articles 1 à 20 plus un article 14bis
4. Annexe 1 règles d'usage, Annexe 2 checklist de retour, Annexe 3 formulaire de rétractation

## Ce qui change par rapport au V6

- **Champs de fusion.** Le V6 n'en contenait aucun, il était rempli à la main. Le V13 en
  porte quinze. C'est le changement structurant.
- **Article 4** : « Autorisation de prélèvement — Frais complémentaires » devient
  « Frais complémentaires imputés sur le dépôt de garantie ». Plus d'autorisation de
  prélèvement : tout passe par le dépôt déjà encaissé, et le solde est facturé séparément.
  Cela lève l'impossibilité technique signalée dans `automation-proposal-v1.md` (Shopify ne
  conserve pas la carte, donc on ne peut pas débiter un jour supplémentaire). Le contrat est
  maintenant aligné sur ce que le système sait faire.
- **Article 20 « Médiation de la consommation » supprimé.** Les articles suivants sont
  renumérotés : ancien 21 devient 19 (juridiction), ancien 22 devient 20 (dispositions
  diverses). Le V6 n'avait pas d'article 19, le V13 en a un. **À signaler à Gauthier** : la
  médiation de la consommation est obligatoire pour un professionnel qui vend à des
  consommateurs (art. L.612-1 du Code de la consommation) et elle disparaît aussi des CGV V5.
- Les quatre modèles sont couverts partout. Le V6 omettait l'Ultra dans trois articles sur
  quatre, c'était le piège testé par `test-cgv.js`.

## Montants inscrits au contrat

Identiques aux CGV V5 et aux constantes de `public/rental.js`. `test-cgv.js` passe sans
modification, seule sa référence documentaire change (voir [`cgv-v5.md`](cgv-v5.md)).

- Grille TTC (art. 3) : Go 130 / 159 / 210, Pro 170 / 219 / 259, Carbon 240 / 279 / 350,
  Ultra 340 / 390 / 462, pour 2, 3 et 7 jours.
- Pénalité de retard par jour (art. 2) : Go 65, Pro 85, Carbon 120, Ultra 170.
- Dépôt sans puis avec Option Sérénité (art. 3) : Go 500 / 250, Pro 600 / 300,
  Carbon 900 / 450, Ultra 1200 / 600.
- Option Sérénité (art. 10.3) : Go 39, Pro 39, Carbon 49, Ultra 49.
- Valeur de remplacement (art. 12) : Go 720, Pro 832, Carbon 1279, Ultra 1500.
- Barème de dommages (art. 12) : rayure 60, sangle ou tissu 100, mécanique 180,
  structure ou articulation 400, batterie perdue 140, câble ou chargeur 10.

## Points qui pilotent le CRM

- **Art. 2, date de fin** : « la date de fin correspond au jour de dépôt du colis en point
  relais ». Confirme le correctif du 02/09 dans `joursRetard()` : le décompte s'arrête au
  dépôt, pas à l'arrivée chez Lumecav.
- **Art. 3** : dépôt prélevé à la commande, solde restitué sous 7 jours ouvrés maximum après
  vérification du retour. C'est le délai que l'étape 12 doit tenir.
- **Art. 7 et 16.3** : 72 heures après réception pour signaler une anomalie. Passé ce délai,
  l'appareil est réputé conforme à l'état des lieux de départ.
- **Art. 14** : 72 heures pour contester l'état des lieux retour. Le CRM ne matérialise pas
  encore cette fenêtre.
- **Art. 14bis, non-restitution** : mise en demeure par email à J+5, puis 48 heures, puis
  conservation du dépôt, facturation du solde exigible sous 14 jours, et plainte pour abus
  de confiance. **Ce mécanisme survit dans le contrat alors que le pipeline V15 supprime
  l'escalade de retard côté messages** (paliers J+1 à J+4 et mise en demeure remplacés par un
  seul déclenchement à 18h le jour de fin). Contradiction à faire trancher par Gauthier :
  soit l'article 14bis reste et il faut un message pour le porter, soit il saute aussi.
- **Art. 8** : interdiction d'activer « Accès exclusif » dans l'application Hypershell+.
  C'est le point 12 de la checklist de retour (Annexe 2) et une ligne du questionnaire
  d'état des lieux.
- **Art. 6.1, annulation** : plus de 7 jours 90 %, entre 2 et 7 jours 50 %, moins de 48h ou
  non-présentation 0 %. Identique aux CGV V5 art. 5.1.

## Ce que le contrat promet et que le CRM ne fait pas encore

- Le parcours de signature de la convention de preuve : liasse envoyée par email, défilement
  obligatoire de toutes les pages, cases à cocher, bouton « Signer », horodatage, adresse IP,
  empreinte du document, archivage. Aujourd'hui le CRM n'a qu'un champ d'état de signature
  et la variable `{{lien_signature}}` n'a pas de source.
- L'état des lieux photographique avant expédition, présenté comme « la référence
  contractuelle de l'état de l'appareil au départ » (art. 7).
