FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
RUN npm run build && npm prune --omit=dev
COPY docker-entrypoint.sh ./
RUN sed -i 's/\r$//' docker-entrypoint.sh && chmod 755 docker-entrypoint.sh
ENV NODE_ENV=production BOT_DRY_RUN=true PORT=4317
EXPOSE 4317
ENTRYPOINT ["/app/docker-entrypoint.sh"]
