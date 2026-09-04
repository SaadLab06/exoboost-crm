FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js shopify-sync.js sender.js cache.js demo-pipeline.js ./
COPY public ./public
ENV PORT=3010
EXPOSE 3010
CMD ["node", "server.js"]
