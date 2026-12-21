FROM node:24-slim AS web
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
# the web page imports the address rule from the server
COPY server/local-url.js /app/server/local-url.js
RUN npm run build

# wordcraft-cli turns Word files into PDF. Pinned release, checked against its published SHA256SUMS.
FROM alpine:3 AS wordcraft-cli
ARG TARGETARCH
RUN set -eu; \
  case "$TARGETARCH" in \
    arm64) arch=aarch64 sum=ccc5fe7b0b705c13dd7ab136f16a62689f58a7abbd85f3f98da9735488b3b0be ;; \
    amd64) arch=x86_64 sum=c2528a92a18eed37bd19439323cf86fb67d05088b5c9ef925a5105c2e9b5dde7 ;; \
    *) echo "no WordCraft build for $TARGETARCH" >&2; exit 1 ;; \
  esac; \
  wget -qO /tmp/wc.tgz "https://github.com/storytold/wordcraft/releases/download/v0.21.0/wordcraft-0.21.0-linux-$arch.tar.gz"; \
  echo "$sum  /tmp/wc.tgz" | sha256sum -c -; \
  tar -xzf /tmp/wc.tgz -C /tmp "wordcraft-0.21.0-linux-$arch/bin/wordcraft-cli"; \
  mv "/tmp/wordcraft-0.21.0-linux-$arch/bin/wordcraft-cli" /wordcraft-cli

FROM node:24-slim
# Claude Code is built in; each installation signs in once (see README).
RUN npm install -g --no-audit --no-fund @anthropic-ai/claude-code
WORKDIR /app
COPY --chown=node:node package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node server/ server/
COPY --chown=node:node --from=web /app/web/dist web/dist
COPY --chown=node:node vorlagen/ vorlagen/
COPY --chown=node:node fonts/ fonts/
COPY --from=wordcraft-cli /wordcraft-cli /usr/local/bin/wordcraft-cli
# The editor with German spelling, if scripts/build-wordcraft.sh put it into vendor/ (the brackets make it optional;
# package.json is only there so the COPY has a source when it is missing).
COPY --chown=node:node package.json vendo[r]/wordcraft-web-de.zi[p] vendo[r]/wordcraft-web-de.zip.sha25[6] vendor/
ENV NODE_ENV=production JOBINATOR_DATA=/data HOST=0.0.0.0 PORT=8743 HOME=/data/home WORDCRAFT_WEB_ZIP=/app/vendor/wordcraft-web-de.zip
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8743
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8743/api/v1/modules').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"
CMD ["node", "server/index.js"]
