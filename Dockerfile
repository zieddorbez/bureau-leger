# syntax=docker/dockerfile:1.7
# Images de production de Bureau Léger : `--target api` (API NestJS) et `--target web` (site Next.js).
# Construction : docker compose -f deploiement/docker-compose.yml build

ARG IMAGE_NODE=node:22-bookworm-slim
FROM ${IMAGE_NODE} AS base
# Prisma a besoin d'OpenSSL ; l'image « slim » ne l'a pas (l'image complète node:22-bookworm, si.)
RUN if ! command -v openssl > /dev/null || [ ! -d /etc/ssl/certs ]; then \
      apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*; \
    fi
WORKDIR /app

# ---- Dépendances et compilation -------------------------------------------------------------
FROM base AS construction
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# Certificat d'un mandataire d'entreprise, facultatif : docker build --secret id=ca,src=/chemin/ca.crt
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca NPM_CONFIG_CAFILE=/run/secrets/ca; fi; \
    npm ci --no-audit --no-fund
COPY packages/core packages/core
COPY apps/api apps/api
COPY apps/web apps/web
ENV NEXT_TELEMETRY_DISABLED=1
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    npm run build -w packages/core && npm run build -w apps/api && npm run build -w apps/web

# ---- API -------------------------------------------------------------------------------------
FROM base AS api
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=construction /app/node_modules node_modules
COPY --from=construction /app/packages/core/package.json packages/core/package.json
COPY --from=construction /app/packages/core/dist packages/core/dist
COPY --from=construction /app/apps/api/package.json apps/api/package.json
COPY --from=construction /app/apps/api/dist apps/api/dist
COPY --from=construction /app/apps/api/prisma apps/api/prisma
COPY deploiement/demarrer-api.sh /usr/local/bin/demarrer-api
# Retire les fins de ligne Windows (CRLF) si le dépôt a été cloné sous Windows sans .gitattributes.
RUN sed -i 's/\r$//' /usr/local/bin/demarrer-api
RUN mkdir -p /donnees/stockage && chown -R node:node /donnees
WORKDIR /app/apps/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/v1/sante').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "/usr/local/bin/demarrer-api"]

# ---- Site web --------------------------------------------------------------------------------
FROM base AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=construction --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=construction --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/connexion').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
