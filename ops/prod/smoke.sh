#!/usr/bin/env bash
# Contrôle HTTP en lecture seule d'une instance PROD (#848). Aucun identifiant, aucun envoi.
# Usage : smoke.sh <base> [BUILD_ID attendu]
set -euo pipefail
base="${1:?base}"; build="${2:-}"; attempts="${DAO_SMOKE_ATTEMPTS:-20}"
tmp="$(mktemp -d)"; trap 'rm -rf -- "$tmp"' EXIT
fetch() { curl -sS --connect-timeout 3 --max-time 10 -o "$tmp/body" -w '%{http_code}' ${DAO_SMOKE_CURL_OPTS:-} "$base$1" 2>/dev/null || true; }
for route in / /auth/login /auth/register /auth/forgot-password /simulateur /demo; do
  code=000
  for ((i = 1; i <= attempts; i++)); do
    code="$(fetch "$route")"
    [ "$code" = 200 ] && grep -q '/_next/static/' "$tmp/body" && break
    code="KO:$code"; [ "$i" = "$attempts" ] || sleep 1
  done
  [ "$code" = 200 ] || { echo "SMOKE FAIL route=$route http=$code" >&2; exit 1; }
done
if [ -n "$build" ]; then
  code="$(fetch "/_next/static/$build/_buildManifest.js")"
  [ "$code" = 200 ] || { echo "SMOKE FAIL version servie différente du paquet" >&2; exit 1; }
fi
# Le catalogue public traverse l'application, Supabase et la base.
code="$(fetch /api/public/simulator)"
[ "$code" = 200 ] || { echo "SMOKE FAIL route=/api/public/simulator http=$code" >&2; exit 1; }
node -e '
  const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).data;
  if(!d?.catalogVersion||!d.lots?.length)throw Error("catalogue public vide");
' "$tmp/body" 2>/dev/null || { echo 'SMOKE FAIL catalogue public vide' >&2; exit 1; }
# Une route privée sans session doit refuser.
code="$(fetch /api/projects)"
case "$code" in 401|405) ;; *) echo "SMOKE FAIL API privée ouverte http=$code" >&2; exit 1 ;; esac
echo "SMOKE PASS base=$base"
