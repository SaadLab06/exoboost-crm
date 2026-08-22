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

stamp=$(date +%Y%m%d-%H%M)
echo "1/4 sauvegarde de public/ sur le VPS (public.bak-$stamp)"
ssh exoboost "cd /opt/exoboost-crm && cp -r public public.bak-$stamp"

echo "2/4 envoi des fichiers"
scp -q server.js shopify-sync.js exoboost:/opt/exoboost-crm/
scp -q public/app.js public/index.html public/login.html public/styles.css public/logo.png exoboost:/opt/exoboost-crm/public/

echo "3/4 rebuild du conteneur"
ssh exoboost "cd /opt/exoboost-crm && docker compose -f docker-compose.vps.yml up -d --build" | tail -2

echo "4/4 tag git deploy-$stamp"
git tag "deploy-$stamp"

echo "OK. Deploye $(git rev-parse --short HEAD), tag deploy-$stamp, retour arriere = public.bak-$stamp"
