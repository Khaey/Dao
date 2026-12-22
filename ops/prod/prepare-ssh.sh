#!/usr/bin/env bash
# Connexion SSH au serveur PROD avec identité d'hôte épinglée (#848 T5). Le compte est toujours dao-prod, jamais celui de DEV.
# Env : PROD_SSH_KEY, PROD_SSH_HOST, PROD_SSH_HOST_FINGERPRINT (SHA256:...), RUNNER_TEMP. Écrit $RUNNER_TEMP/prod-ssh/config.
set -Eeuo pipefail
umask 077
: "${RUNNER_TEMP:?}" "${PROD_SSH_KEY:?}" "${PROD_SSH_HOST:?}" "${PROD_SSH_HOST_FINGERPRINT:?}"
[[ "$PROD_SSH_HOST" =~ ^[0-9a-z.:-]+$ && "$PROD_SSH_HOST_FINGERPRINT" =~ ^SHA256:[A-Za-z0-9+/]{43}$ ]] || { echo 'Hôte ou empreinte illisible' >&2; exit 1; }
case "$PROD_SSH_HOST" in *logiclab*|*dao-dev*) echo 'GUARD_REFUSED hôte : nom DEV' >&2; exit 1 ;; esac
base="$RUNNER_TEMP/prod-ssh"; mkdir -p "$base"
printf '%s\n' "$PROD_SSH_KEY" > "$base/id"
ssh-keyscan -T 12 -t ed25519 "$PROD_SSH_HOST" 2>/dev/null | grep ' ssh-ed25519 ' | sort -u > "$base/known_hosts" || { echo 'Hôte injoignable' >&2; exit 1; }
[ "$(wc -l < "$base/known_hosts")" = 1 ] && [ "$(ssh-keygen -lf "$base/known_hosts" | awk '{print $2}')" = "$PROD_SSH_HOST_FINGERPRINT" ] || { echo 'GUARD_REFUSED hôte : empreinte différente' >&2; exit 1; }
cat > "$base/config" <<EOF
Host dao-prod
  HostName $PROD_SSH_HOST
  User dao-prod
  IdentityFile $base/id
  UserKnownHostsFile $base/known_hosts
  StrictHostKeyChecking yes
  IdentitiesOnly yes
  BatchMode yes
  ConnectTimeout 20
  ServerAliveInterval 30
  LogLevel ERROR
EOF
echo 'SSH_READY hôte vérifié'
