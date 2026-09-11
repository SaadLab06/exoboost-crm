#!/usr/bin/env bash
# Deploiement du CRM sur le VPS. Refuse un arbre git sale : tout ce qui part en
# production correspond a un commit, et chaque deploiement laisse un tag.
# Usage : ./deploy.sh          (lancer depuis crm-exoboost/, ou n'importe ou)
# Retour arriere : ssh exoboost, restaurer le dernier public.bak-* puis rebuild.
set -euo pipefail
cd "$(dirname "$0")"

if [ -n "$(git status --porcelain)" ]; then
  echo "Arbre git sale. Committer d'abord, puis relancer." >&2
  git status --short >&2
  exit 1
fi

# Garde-fou 0, avant de toucher au VPS : tout ce que server.js require doit entrer dans
# l'IMAGE. L'etape 2b plus bas verifie le disque du VPS, ce qui ne suffit pas : un fichier
# depose a cote mais absent du Dockerfile n'est pas dans le conteneur, et celui-ci boucle
# sur un crash au demarrage. Cas reel du 24/08 avec sender.js.
for f in $(grep -oE "require\('\./[^']+'\)" server.js | sed -E "s/require\('\.\/([^']+)'\)/\1/"); do
  case "$f" in *.js) p="$f";; *) p="$f.js";; esac
  case "$p" in
    public/*) grep -qE '^COPY public' Dockerfile || { echo "MANQUE dans le Dockerfile : COPY public" >&2; exit 1; } ;;
    *) grep -q "COPY .*$(basename "$p")" Dockerfile \
         || { echo "MANQUE dans le Dockerfile : $p — ajoute-le a la ligne COPY." >&2; exit 1; } ;;
  esac
done

stamp=$(date +%Y%m%d-%H%M)
# Snapshot COMPLET avant de rien ecraser : public/ ne suffit pas, un server.js casse
# ne se restaure sinon que par git + redeploiement, trop lent quand la prod est a terre.
# public.bak-$stamp reste cree a part, les docs y font reference.
echo "1/4 sauvegarde sur le VPS (bak-$stamp, snapshot complet)"
ssh exoboost "cd /opt/exoboost-crm && cp -r public public.bak-$stamp && mkdir -p bak-$stamp   && cp -r public bak-$stamp/   && for f in server.js shopify-sync.js sender.js Dockerfile package.json package-lock.json; do        [ -f \$f ] && cp \$f bak-$stamp/ || true; done; true"

echo "2/4 envoi des fichiers"
# package.json/package-lock.json : rarement necessaires, mais indispensables des qu'une
# dependance npm change (11/09 : qrcode pour le portail Lumecav). Sans eux le
# `npm ci --omit=dev` du Dockerfile installe ce qui est DEJA sur le VPS, pas ce que git
# demande, et un require() tout neuf fait crash-looper le conteneur au demarrage.
scp -q server.js shopify-sync.js sender.js cache.js demo-pipeline.js pdf.js \
       contrat.js facture.js drive.js suivi.js Dockerfile package.json package-lock.json \
       exoboost:/opt/exoboost-crm/
# La liste est explicite, donc un nouveau fichier ne part PAS tout seul. Le 23/08,
# rental.js et scheduler.js ont failli manquer : server.js les require au demarrage,
# le conteneur aurait boucle sur un crash. Ajouter ici tout nouveau fichier de public/.
# etat-des-lieux.js est le cas le plus sournois de la liste : AUCUN garde-fou ne le
# rattrape. Les deux verifications de ce script ne suivent que ce que server.js require,
# et lui n'est charge que par index.html. Absent, le conteneur demarre normalement et
# c'est app.js qui casse dans le navigateur, a l'ouverture d'un dossier a l'etape 4.
# edl-public.html/edl-public.js (11/09, portail Lumecav) : meme categorie de risque —
# rien cote serveur ne les require, seul le navigateur de Lumecav les demande, en
# scannant le QR. Absents, le scan tombe sur un 404 silencieux.
scp -q public/app.js public/rental.js public/scheduler.js public/index.html \
       public/login.html public/styles.css public/logo.png \
       public/signature.html public/signature.js public/contrat-x-series-v13.html \
       public/etat-des-lieux.js public/edl-form.js \
       public/edl-public.html public/edl-public.js \
       exoboost:/opt/exoboost-crm/public/

# Les guides joints aux mails. Le Dockerfile fait « COPY pj ./pj » : sans ce dossier sur
# le VPS le build echoue net, ce qui est le bon comportement. Sans le COPY il aurait
# reussi et les mails seraient partis sans piece jointe, en silence.
ssh exoboost "mkdir -p /opt/exoboost-crm/pj"
scp -q pj/*.pdf exoboost:/opt/exoboost-crm/pj/

# Garde-fou : tout ce que server.js require localement doit exister sur le VPS.
echo "2b/4 verification des dependances locales de server.js"
for f in $(grep -oE "require\('\./[^']+'\)" server.js | sed -E "s/require\('\.\/([^']+)'\)/\1/"); do
  case "$f" in *.js) p="$f";; *) p="$f.js";; esac
  ssh exoboost "test -f /opt/exoboost-crm/$p" \
    || { echo "MANQUE sur le VPS : $p — ajoute-le au scp ci-dessus." >&2; exit 1; }
done

echo "3/4 rebuild du conteneur"
ssh exoboost "cd /opt/exoboost-crm && docker compose -f docker-compose.vps.yml up -d --build" | tail -2

echo "4/4 tag git deploy-$stamp"
git tag "deploy-$stamp"

echo "OK. Deploye $(git rev-parse --short HEAD), tag deploy-$stamp, retour arriere = bak-$stamp (snapshot complet) ou public.bak-$stamp (front seul)"
