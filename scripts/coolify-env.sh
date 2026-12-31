#!/usr/bin/env bash
# Prints the environment block to paste into Coolify (Environment → Developer view) for the first deployment.
# Secrets are generated here, shown ONCE on your terminal and written nowhere: copy them into Coolify and into the
# password vault, never into git, an issue or a chat.
#
#   scripts/coolify-env.sh https://qcmev.ca
set -euo pipefail

url="${1:?usage: scripts/coolify-env.sh https://your-domain}"
case "$url" in
  https://*) ;;
  *) echo "the public URL must start with https://" >&2; exit 2 ;;
esac
url="${url%/}"
command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 2; }
rand() { openssl rand -hex 32; }

cat <<ENV
POSTGRES_USER=qcmev
POSTGRES_PASSWORD=$(rand)
POSTGRES_DB=qcmev
JWT_SECRET=$(rand)
JWT_EXPIRES_IN=8h
PRIVATE_KEY_ENCRYPTION_KEY=$(rand)
SEV_KEY_CUSTODY=software
MEV_ENVIRONMENT=SIMULATOR
FRONTEND_URL=$url
QCMEV_PUBLIC_REGISTRATION=false
QCMEV_FOODHUB_ENABLED=false
QCMEV_WEB_BIND=127.0.0.1:13000
ENV
