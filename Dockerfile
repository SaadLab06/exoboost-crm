FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js shopify-sync.js sender.js cache.js demo-pipeline.js pdf.js contrat.js facture.js drive.js suivi.js ./
COPY public ./public
# Les guides joints aux mails. Sans cette ligne ils n'existent pas dans le conteneur et
# chaque envoi partirait sans piece jointe, en silence (piecesJointes se contente d'un
# avertissement dans les logs, pour ne jamais bloquer un envoi client).
COPY pj ./pj
ENV PORT=3010
EXPOSE 3010
CMD ["node", "server.js"]
