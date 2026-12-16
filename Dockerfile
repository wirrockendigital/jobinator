FROM node:24-slim AS web
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM node:24-slim
# Claude Code is built in; each installation signs in once (see README).
RUN npm install -g --no-audit --no-fund @anthropic-ai/claude-code
WORKDIR /app
COPY --chown=node:node package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node server/ server/
COPY --chown=node:node --from=web /app/web/dist web/dist
ENV NODE_ENV=production JOBINATOR_DATA=/data HOST=0.0.0.0 PORT=8743 HOME=/data/home
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8743
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8743/api/v1/modules').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"
CMD ["node", "server/index.js"]
