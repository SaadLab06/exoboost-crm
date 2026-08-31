# Questionnaire séquentiel état des lieux retour — connexions

> Verbatim transcription of `original/Questionnaire_sequentiel_etat_des_lieux_connexions.docx`,
> received 30/08/2026. This is the detail document referenced by step 10 of
> `original/pipeline-locations-exoboost-v15.html` ("Détail du questionnaire : voir le
> document séparé « Questionnaire séquentiel état des lieux »").
>
> RULE (Lukas, 30/08): what the v15 HTML represents must not change. Implement step by step.
> This doc and the v15 HTML supersede pipeline-v11.md and the lukas-process PDFs where they differ.

## Principe général

Questionnaire séquentiel, fond blanc, une étape (une phrase) à la fois, bouton « Valider »
qui horodate chaque étape → et vient remplir l'état des lieux.

Pour chaque point de contrôle :

- OK est coché par défaut.
- Si un défaut est déjà connu sur cet exosquelette, son état précédent est repris automatiquement.
- L'opérateur peut sélectionner À signaler.
- Si À signaler est sélectionné, 1 photo est obligatoire.
- Aucun commentaire ou texte n'est demandé.
- La photo est automatiquement rattachée au point de contrôle concerné.

À la fin de chaque section :

- Bouton « Valider »
- Si tous les points sont OK → passage directement à la section suivante.
- Si un ou plusieurs points sont « À signaler » → l'application demande 1 photo correspondante avant de continuer.

## Données et connexions nécessaires

### Données à récupérer

- Rattachement : le questionnaire est lié à la Location sélectionnée et au numéro de série attribué.
- État précédent : récupérer le dernier état des lieux RETOUR validé du même numéro de série, avec les points déjà signalés et leurs photos.
- Date retour effective : récupérer `{{date_retour_effective}}` depuis l'étape 9 (premier scan Chronopost de dépôt retour).
- Durée : calculer automatiquement `{{duree_jours}}` à partir de `{{date_depart_effective}}` et `{{date_retour_effective}}`.
- Retard éventuel : si la Location est passée par l'étape 8, récupérer `{{jours_retard}}` et `{{retenue_retard}}` ; sinon utiliser 0.
- Contrôleur retour : renseigner `{{controle_par_retour}}` au début du questionnaire.

### Connexions de sortie

- Médias : enregistrer la vidéo, les 11 photos générales et les photos des points « À signaler » dans le dossier Retour de la Location ; enregistrer les liens sur la Fiche Location.
- Point « À signaler » : créer automatiquement un Incident OUVERT lié à la Location, au numéro de série et au point concerné, avec date/heure et la photo associée.
- Étape 12 — Retenue à valider : récupérer les Incidents OUVERTS issus de ce contrôle, donc les points « À signaler » et leurs photos, ainsi que `{{retenue_retard}}` s'il y en a une.
- Étape 11 — Caution à rembourser : si aucun nouveau dommage n'est constaté, transmettre la conclusion « Matériel conforme — aucun nouveau dommage » et conserver `{{retenue_retard}}` éventuelle pour le calcul du remboursement.
- Prochaine location : après validation, l'état des lieux RETOUR et ses médias deviennent la référence récupérée à l'étape 4 pour le prochain départ du même numéro de série.

## 1. Vérifiez la structure et la mécanique

Points à contrôler :

- Structure / châssis : pas de fissure, déformation ou casse — OK ☑ (par défaut) · À signaler ☐
- Articulations / charnières : mouvement fluide, sans jeu ni blocage — OK ☑ (par défaut) · À signaler ☐
- Visserie / fixations : complètes, serrées, aucune pièce manquante — OK ☑ (par défaut) · À signaler ☐
- Coques / plastiques : pas de casse ni rayure profonde — OK ☑ (par défaut) · À signaler ☐
- Réglages de taille / ajustements : fonctionnels sur toute la plage — OK ☑ (par défaut) · À signaler ☐

Validation : bouton « Valider ». Tout OK → étape suivante. À signaler → 1 photo obligatoire par point signalé, puis étape suivante.

## 2. Vérifiez les sangles, textiles et éléments de confort

Points à contrôler :

- Sangles / harnais : présents, non effilochés, non coupés — OK ☑ (par défaut) · À signaler ☐
- Boucles / clips / attaches : présents et fonctionnels — OK ☑ (par défaut) · À signaler ☐
- Velcros / scratchs : bonne adhérence — OK ☑ (par défaut) · À signaler ☐
- Mousses / rembourrages / coussinets : présents, non déchirés, non tassés — OK ☑ (par défaut) · À signaler ☐
- Parties textiles : pas de déchirure ni d'usure excessive — OK ☑ (par défaut) · À signaler ☐

Validation : bouton « Valider ». Tout OK → étape suivante. À signaler → 1 photo obligatoire par point signalé.

## 3. Vérifiez la batterie et le fonctionnement

Cette section apparaît uniquement pour les modèles motorisés.

Batterie et connectique :

- Batterie présente, sans gonflement ni dommage visible — OK ☑ (par défaut) · À signaler ☐
- Chargeur présent et non endommagé — OK ☑ (par défaut) · À signaler ☐
- Câble présent et non endommagé — OK ☑ (par défaut) · À signaler ☐
- Connecteurs / ports propres et sans dommage — OK ☑ (par défaut) · À signaler ☐

Niveau de batterie :

- Niveau actuel : ____ % (saisie manuelle).
- Au retour, aucun niveau minimal de charge n'est exigé du client.

Fonctionnement :

- Mise en marche / arrêt normale — OK ☑ (par défaut) · À signaler ☐
- Assistance moteur fonctionnelle, sans bruit ni vibration anormale — OK ☑ (par défaut) · À signaler ☐
- Tous les modes d'assistance fonctionnent — OK ☑ (par défaut) · À signaler ☐
- Connexion application / Bluetooth fonctionnelle — OK ☑ (par défaut) · À signaler ☐
- Données utilisateur précédentes effacées / réinitialisées — OK ☑ (par défaut) · À signaler ☐

Validation : bouton « Valider ». Tout OK → étape suivante. À signaler → 1 photo obligatoire par point signalé.

## 4. Vérifiez les accessoires et l'emballage

L'application affiche automatiquement les éléments prévus pour le modèle et la location.

Points à contrôler :

- Sac / étui / mallette présent et en bon état — OK ☑ (par défaut) · À signaler ☐
- Notice / documents présents — OK ☑ (par défaut) · À signaler ☐
- Tous les accessoires prévus au contrat sont présents — OK ☑ (par défaut) · À signaler ☐
- Carton / emballage présent et utilisable, si prévu — OK ☑ (par défaut) · À signaler ☐
- Chargeur et câble présents — OK ☑ (par défaut) · À signaler ☐

Si un accessoire est « À signaler », l'application demande simplement : Manquant ☐ · Endommagé ☐, puis 1 photo obligatoire.

Validation : bouton « Valider ».

## 5. Vérifiez la propreté

Section affichée au retour uniquement.

Points à contrôler :

- Matériel sans boue, poussière importante ou taches — OK ☑ (par défaut) · À signaler ☐
- Absence d'odeur nécessitant un traitement particulier — OK ☑ (par défaut) · À signaler ☐

À signaler → 1 photo obligatoire par point signalé.

Après contrôle :

- Nettoyage et désinfection effectués par Exoboost — OK ☐ (ce point est validé après le nettoyage).

Validation : bouton « Valider ».

## 6. Prenez les photos générales de l'exosquelette

L'application ouvre une nouvelle page affichant la photo demandée, avec un bouton prendre la
photo ; quand la photo est prise, demande la suivante. Exemple : Vue générale – face (bouton
prendre photo) -> on prend la photo -> nouvel écran Vue générale – dos (bouton prendre photo)
-> on prend la photo -> nouvel écran…

Photos obligatoires (11) :

1. Vue générale — face
2. Vue générale — dos
3. Vue générale — côté gauche
4. Vue générale — côté droit
5. Ceinture — face avant
6. Ceinture — face arrière
7. Batterie et zone de connexion
8. Jambe gauche — face extérieure
9. Jambe gauche — face intérieure
10. Jambe droite — face extérieure
11. Jambe droite — face intérieure

Pour chaque vue :

- Bouton « Prendre la photo »
- La photo est automatiquement enregistrée dans le dossier de cet état des lieux.
- Impossible de continuer tant que les 11 photos obligatoires ne sont pas présentes.

Validation : bouton « Valider les photos ». Les nouvelles photos deviennent les photos de
référence du prochain état des lieux.

## 7. Comparaison avec l'état précédent

L'application compare automatiquement : dernier état enregistré ↔ état actuel.
Les défauts déjà connus restent associés à l'exosquelette et à leur photo précédente.

Question : un nouveau dommage a-t-il été constaté pendant ce contrôle ?

- Non ☑ (par défaut)
- Oui ☐

Si Oui, l'application affiche uniquement les points déjà sélectionnés « À signaler » pendant
le questionnaire. Pour chaque nouveau dommage :

- le point concerné est repris automatiquement ;
- la photo prise pendant le contrôle est associée automatiquement ;
- aucun texte supplémentaire n'est demandé.

Validation : bouton « Valider ».

## 8. Vérifiez si le matériel est prêt pour la prochaine location

Points à contrôler :

- Matériel propre et désinfecté — OK ☑ (par défaut) · À signaler ☐
- Batterie remise en charge — OK ☑ (par défaut) · À signaler ☐
- Tous les accessoires sont présents — OK ☑ (par défaut) · À signaler ☐
- Aucun défaut ne nécessite une réparation avant la prochaine location — OK ☑ (par défaut) · À signaler ☐

Question finale : matériel prêt pour une nouvelle location ?

- Oui ☑ (par défaut)
- Non ☐

Si Non, sélectionner simplement (aucun texte libre demandé) :

- ☐ Nettoyage nécessaire
- ☐ Recharge nécessaire
- ☐ Réparation nécessaire
- ☐ Accessoire / pièce manquante
- ☐ Contrôle complémentaire nécessaire

Validation : bouton « Valider ».

## Conclusion

- Matériel conforme — aucun nouveau dommage ☐
- Réserves — dommage ou élément manquant constaté ☐
- Non conforme — réparation / contrôle nécessaire ☐

## 10. Retenue sur caution

Cette partie apparaît uniquement si un nouveau dommage ou un élément manquant a été constaté.
L'application reprend automatiquement le type de dommage correspondant.

Barème :

- Rayure superficielle / marque d'usage : 60 €
- Dommage sangle ou textile : 100 €
- Dommage mécanique : 180 €
- Dommage structure / articulation : 400 €
- Câble ou chargeur manquant : 10 €
- Batterie perdue : 140 €

Total : retenue proposée `{{montant_retenue}}` €.
L'opérateur peut valider ou modifier le montant si nécessaire.

> Note (transcription): the docx numbering jumps from section 8 + « Conclusion » to « 10. Retenue
> sur caution ». There is no section 9 in the source document. Flagged as a question for Lukas.
