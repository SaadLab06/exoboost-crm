# Point d'étape — 22 août 2026

Où on en est, ce qui a été vérifié, et quoi faire ensuite dans l'ordre.
Voir `TODO.md` pour la liste complète, `HANDOFF.md` pour le contexte.

---

## 1. État

| | |
|---|---|
| Production | `ca49778`, tag `deploy-20260822-1123`. **Inchangée** |
| Local | 4 commits d'avance, arbre propre |
| Airtable | 12 champs ajoutés, remplis et vérifiés contre Shopify |
| Tests | **9 suites vertes**, dont `test-statut-parc.js` (21 vérifications) |

Fait : les 12 champs, la synchro du statut de paiement et du prénom, le calcul
du statut parc. Reste dans le lot 1 : le badge signature dans le Planning et le
questionnaire d'entrée d'appareil.

---

## 2. Le point qui bloque le déploiement

**Le statut du parc est affiché à deux endroits qui ne disent pas la même chose.**

J'ai branché le calcul sur le tableau de l'onglet Parc, mais pas ailleurs.
Résultat aujourd'hui, en vrai :

| Machine | Onglet Parc | Planning et volet machine |
|---|---|---|
| Go 1 | Disponible | En location |
| Go 2 | Disponible | En location |
| Pro 2 | Disponible | En location |
| Carbon 1 | Disponible | Retour en cours |

Et le volet machine laisse toujours **modifier** le statut à la main, ce que la
décision 2 de Lukas interdit.

C'est moi qui ai créé cet état, en ne câblant qu'un écran. Un système à moitié
migré est pire que les deux états stables. **Il faut trancher avant de déployer.**

### Option A — finir la migration (recommandé)

Router toutes les lectures par `statutCalcule()`, retirer le select modifiable
du volet machine, et écrire le calcul dans Airtable à chaque synchro.
C'est ce que Lukas a demandé. Touche le Planning, donc à valider à l'œil.

### Option B — reculer

Remettre l'affichage du statut stocké dans l'onglet Parc. Le calcul et ses 21
tests restent en place, prêts à être câblés d'un coup plus tard.
Une ligne à changer, zéro risque, mais les 4 incohérences restent invisibles.

**Je recommande A**, parce que les 4 écarts ci-dessus sont de vraies erreurs de
données que personne ne voit aujourd'hui, et que B les remasque.

---

## 3. À faire, dans l'ordre

### Étape 1 — Regarder l'onglet Parc en local

```bash
cd /e/Saad/shopify/crm-exoboost && node server.js
```

Ouvrir `http://localhost:3010`, se connecter, aller sur **Parc**.
Sous le statut des 4 machines ci-dessus doit apparaître une petite ligne grise
`Airtable : En location`. C'est le signalement d'écart.

À vérifier à l'œil : est-ce que cette ligne est lisible et pas trop bruyante ?
Puis répondre : **option A ou option B**.

### Étape 2 — Supprimer le client Shopify en double

Toujours présent, vérifié aujourd'hui.

- Supprimer : `10251746836643` — Francois Collardey, **0 commande**
- Garder : `10236989669539` — Francois Collardey, **1 commande**

Admin Shopify > Clients > rechercher « collardey ».
À faire seulement une fois que François confirme voir sa commande.

### Étape 3 — Attribuer les machines manquantes

**7 locations sur 11 n'ont aucune machine.** Sans ça le planning ne peut pas
détecter les conflits, et le statut parc calculé restera faux sur ces machines.
C'est le plus gros gain de qualité de données du moment.

Dans le CRM, onglet Planning ou Pipeline, ouvrir chaque location sans machine.
Le CRM propose déjà une machine libre du bon modèle.

### Étape 4 — Envoyer les questions à Lukas

Quatre réponses débloquent la suite. Les deux premières sont dans le code,
isolées pour être changées en une ligne.

1. `SAV / Réparation` est-il bien le statut « hors service » ? La flotte n'a pas
   de valeur « Hors service ». Et quels incidents le déclenchent, tous les
   ouverts ou seulement certains types ?
2. Un remboursement partiel compte-t-il comme payé ? J'ai supposé que oui,
   parce que **#1009 est dans cet état et sa location a bien eu lieu**.
3. Le barème de dommages et la valeur de remplacement par modèle. Bloque les
   étapes 8, 9 et 10 entièrement.
4. Les comptes utilisateurs pour la validation de retenue. Aujourd'hui il n'y a
   qu'un seul mot de passe partagé, donc rien ne peut être adressé à une personne.

À lui rappeler aussi : repousser les branches en V12 ne veut pas dire supprimer
le champ `Issue`. Le statut parc le lit, sinon une machine rachetée repasse
Disponible à la synchro suivante.

### Étape 5 — Demander à Karol les accès Chronopost

Quelles API exactement (étiquette, recherche de point relais, suivi), suivi en
push ou en poll, et existe-t-il un environnement de test. L'étiquette et le
suivi sont souvent deux contrats séparés.

### Étape 6 — Déployer, seulement après l'étape 1

```bash
cd /e/Saad/shopify/crm-exoboost && ./deploy.sh
```

Le script refuse un arbre sale, sauvegarde `public/` sur le VPS, envoie,
rebuild, et pose un tag. Retour arrière : restaurer le dernier `public.bak-*`.

**Ne jamais déployer un changement visuel sans l'avoir regardé à l'étape 1.**

---

## 4. Commandes utiles

```bash
node backup-airtable.js            # avant toute modification de schéma, toujours
node add-airtable-fields.js        # simulation, n'écrit rien
node add-airtable-fields.js --apply
node test-statut-parc.js           # le calcul du statut parc, 21 vérifications
```

Lancer toutes les suites :

```bash
cd /e/Saad/shopify/crm-exoboost && for t in test-*.js; do printf '%-24s ' "$t"; node "$t" >/dev/null 2>&1 && echo PASS || echo FAIL; done
```

---

## 5. Ce que la vérification a trouvé

Deux passes. La première a testé le calcul en le cassant volontairement de sept
façons : six ont été rattrapées par les tests, la septième ne l'a pas été et a
révélé du code mort (un garde-fou `CLOSED` redondant, plus une fonction
`todayYmd` orpheline). Les deux ont été supprimés.

La seconde a vérifié les données plutôt que le code : les 11 statuts de paiement
correspondent exactement à Shopify, les 9 prénoms sont de vrais prénoms, et la
règle de mise à jour a été prouvée de bout en bout sur la base réelle. J'ai
corrompu le statut de paiement de #1011 et posé une étape manuelle : la synchro
a corrigé le paiement et laissé l'étape intacte, aucun autre champ n'a bougé,
puis tout a été remis en état.

C'est cette seconde passe qui a trouvé l'incohérence du point 2.
