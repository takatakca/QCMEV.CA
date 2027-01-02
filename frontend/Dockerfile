# Takatak MEV dashboard — production image (the last stage). The dev stage is for docker-compose.dev.yml only.
FROM node:22-alpine AS dev
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    npm ci --no-audit --no-fund
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
EXPOSE 3000
CMD ["npm", "run", "dev"]

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    npm ci --no-audit --no-fund
COPY . .
ARG API_INTERNAL_URL=http://qcmev-backend:3001
# Optional public offer for new merchants shown in the sign-up pop-up (text from the owner's notes; empty = no amount shown).
ARG NEXT_PUBLIC_NEW_CUSTOMER_OFFER=
# Contact of the person in charge of personal information (Loi 25), shown on /confidentialite.
ARG NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL=
ENV API_INTERNAL_URL=$API_INTERNAL_URL NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_NEW_CUSTOMER_OFFER=$NEXT_PUBLIC_NEW_CUSTOMER_OFFER \
    NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL=$NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app ./
USER node
# The commit this image was built from (docker-compose.yml passes Coolify's SOURCE_COMMIT), served by /api/release.
ARG SOURCE_COMMIT=
ENV QCMEV_BUILD_RELEASE=$SOURCE_COMMIT
EXPOSE 3000
# Ready when the dashboard answers its own release endpoint (no database, no backend call).
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3000/api/release || exit 1
# Not through npm: the stop signal reaches Next.js, which answers the requests in progress (graceful-stop.cjs).
CMD ["node", "--require", "./graceful-stop.cjs", "node_modules/next/dist/bin/next", "start"]
