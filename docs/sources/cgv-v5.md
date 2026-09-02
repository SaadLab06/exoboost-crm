# CGV V5 — EURL 36BLUE / exoboost.fr

> **CGV DE REFERENCE depuis le 02/09/2026.** Reçues de Gauthier le 02/09 en fin de journée,
> avec `Contrat_Exoboost_X_Series_V13.docx` (voir [`contrat-x-series-v13.md`](contrat-x-series-v13.md)).
> Remplacent la version du 01/09 (`CGV -EXB.docx`, archivée sous
> `original/CGV_Exoboost_20260901.docx`).
>
> Original : `original/CGV_Exoboost_V5.docx`. Le document porte « Dernière mise à jour :
> septembre 2026 ». Gérant nommé : Lukasz Kulig.
>
> Ces CGV font foi côté client. En cas d'écart avec le contrat, c'est le point à faire
> trancher, pas à arbitrer nous-mêmes.

## Les montants n'ont pas bougé

Aucun chiffre ne change entre la version du 01/09 et la V5. `test-cgv.js` passe sans
modification. Seule sa référence documentaire est à jour : les valeurs viennent maintenant
de `CGV_Exoboost_V5.docx`, articles 2.2, 2.3, 2.4 et 2.5.

| Grille | Go | Pro | Carbon | Ultra |
|---|---|---|---|---|
| Loyer TTC 2 / 3 / 7 jours (art. 2.1) | 130 / 159 / 210 | 170 / 219 / 259 | 240 / 279 / 350 | 340 / 390 / 462 |
| Pénalité de retard par jour (art. 2.2) | 65 | 85 | 120 | 170 |
| Dépôt sans Option Sérénité (art. 2.3) | 500 | 600 | 900 | 1 200 |
| Dépôt avec Option Sérénité (art. 2.3) | 250 | 300 | 450 | 600 |
| Option Sérénité (art. 2.4) | 39 | 39 | 49 | 49 |
| Valeur de remplacement (art. 2.5) | 720 | 832 | 1 279 | 1 500 |

## Ce qui change par rapport aux CGV du 01/09

Cinq écarts, tous textuels. Deux ont un effet direct sur le CRM.

### 1. Art. 2.2, la procédure de retard est assouplie (impact CRM)

Version du 01/09 :

> « Avant tout prélèvement ou facturation au titre d'un retard, Exoboost adresse au Locataire
> une notification par email précisant le retard constaté et le montant correspondant. Le
> Locataire dispose alors de 24 heures pour régulariser la situation. À défaut de
> régularisation, les sommes dues peuvent être imputées en priorité sur le dépôt de garantie.
> Si le montant dû excède le dépôt de garantie disponible, le solde fait l'objet d'une facture
> adressée par email et payable dans un délai de 14 jours. »

Version V5 :

> « En l'absence de dépôt constaté à la date prévue, Exoboost peut contacter le Locataire afin
> de régulariser la situation. Tout retard peut donner lieu à l'application des pénalités
> prévues ci-dessus. Les éventuelles pénalités sont déterminées en fonction de la situation
> constatée et, lorsqu'elles sont appliquées, font l'objet d'une information préalable
> précisant leur montant. »

La fenêtre de 24 heures disparaît, le délai de 14 jours pour le solde disparaît, et
l'obligation de notifier devient une possibilité (« peut contacter »). Le texte est
maintenant discrétionnaire.

Conséquence directe : cela **valide** la simplification du pipeline V15 côté messages, où
l'escalade J+1 à J+4 et la mise en demeure J+5 sont remplacées par un seul déclenchement à
18h le jour de fin. Le CRM n'a plus d'obligation contractuelle de tenir un compte à rebours
de 24h. En revanche l'article 14bis du contrat V13 garde, lui, la mise en demeure à J+5 et
les 48h qui suivent : contradiction entre les deux documents, à faire trancher.

### 2. Art. 4.2, point de départ de la rétractation sur une location (impact CRM)

« 14 jours à compter de la conclusion du contrat » devient « 14 jours à compter de la
validation de la commande ». Le contrat V13 art. 5 dit la même chose. Le point de départ est
donc la commande Shopify, pas la signature. C'est une date que le CRM a déjà.

### 3. Article « Médiation de la consommation » supprimé

Le 01/09, l'article 12 était un article de médiation avec trois champs à compléter
(`{{nom_médiateur}}`, `{{adresse_médiateur}}`, `{{site_médiateur}}`) et la mention
« [À COMPLÉTER AVANT PUBLICATION] ». La V5 le supprime entièrement, ainsi que l'article 11.7
qui excluait la médiation pour les professionnels. Les articles suivants sont renumérotés
(12 devient l'article final sur le droit applicable, 11.8 devient 11.7, 11.9 devient 11.8).

Le contrat V13 supprime le même article. **À signaler à Gauthier** : la désignation d'un
médiateur de la consommation est une obligation légale pour un professionnel qui contracte
avec des consommateurs (art. L.612-1 du Code de la consommation), et l'information doit
figurer sur le site et dans les CGV. Supprimer le placeholder ne supprime pas l'obligation.

### 4. Encadré réglementaire sur les garanties légales supprimé

Le 01/09, deux emplacements portaient la mention « [AVANT PUBLICATION : INSÉRER ICI, À
L'IDENTIQUE, L'ENCADRÉ "A" prévu par l'annexe à l'article D.211-2 du Code de la
consommation] », l'un dans l'article vente, l'autre en Annexe 3. La V5 supprime les deux.

**À signaler à Gauthier** aussi : cet encadré est obligatoire dans les CGV d'un vendeur de
biens à des consommateurs. Le supprimer du brouillon ne le rend pas facultatif.

### 5. Art. 11.3, délai de paiement B2B raccourci

« 60 jours date de facture, ou 45 jours fin de mois » devient « 30 jours fin de mois ».
Choix commercial, sans effet sur le CRM tant qu'il n'y a pas de client professionnel.

## Ce qui est resté et qui pilote le CRM

- **Art. 2.2, dernière phrase** : « Le dépôt effectif du colis auprès du transporteur désigné,
  constaté par le suivi du transporteur, met fin au décompte des jours supplémentaires. »
  C'est la règle testée par `test-cgv.js` et corrigée dans `joursRetard()` le 02/09.
- **Art. 2.3** : solde du dépôt restitué au plus tard 7 jours ouvrés après réception et
  vérification du retour.
- **Art. 2.4** : l'Option Sérénité n'est pas une assurance, elle plafonne la retenue au dépôt
  réduit, **sauf** perte, vol et non-restitution qui restent à la charge du Locataire à la
  valeur de remplacement pleine. C'est l'ordre de priorité codé dans `fillTemplate()` :
  grille CGV d'abord, fiche machine ensuite.
- **Art. 5.1, annulation** : plus de 7 jours 90 %, entre 2 et 7 jours 50 %, moins de 48h ou
  non-présentation 0 %.
- **Art. 6** : 72 heures après réception pour signaler une anomalie.
- **Art. 2.6** : toute location est conditionnée au formulaire d'éligibilité de exoboost.fr.
- **Art. 11**, clients professionnels : régime complet (pas de garantie de conformité,
  réserve de propriété, responsabilité plafonnée au HT payé, Tribunal de commerce de Paris).
  Le CRM ne gère aujourd'hui que des particuliers.
- **Annexe 2**, dépréciation en cas de rétractation d'une vente : barème indicatif 0 %, 15 %,
  30 %, 50 %, jusqu'à la valeur totale. Explicitement « pas une pénalité automatique ».
  Concerne la vente, pas la location.
