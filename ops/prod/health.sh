#!/usr/bin/env bash
# Supervision externe de la PROD (#848 T6), lecture seule : pages, API, base, HTTPS, redirection, sauvegarde.
# Usage : health.sh https://dao.tn      (DAO_PROD_BETA_CODE pendant la bêta privée)
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
base="${1:?adresse}"; host="${base#https://}"; ko=0
[[ "$base" =~ ^https://[a-z0-9.-]+$ ]] || { echo 'Adresse https attendue' >&2; exit 2; }
opts="${DAO_HEALTH_CURL_OPTS:-}"
bad() { echo "HEALTH_KO $1"; ko=1; }
[ -z "${DAO_PROD_BETA_CODE:-}" ] || cookie="-H Cookie:dao_beta=$DAO_PROD_BETA_CODE"
DAO_SMOKE_ATTEMPTS=3 DAO_SMOKE_CURL_OPTS="$opts ${cookie:-}" bash "$HERE/smoke.sh" "$base" || bad 'application ou base indisponible'
# shellcheck disable=SC2086
www="$(curl -sS $opts --max-time 10 -o /dev/null -w '%{http_code} %{redirect_url}' "https://www.$host/demo" 2>/dev/null || true)"
[ "$www" = "301 $base/demo" ] || bad 'redirection www'
end="$(echo | timeout 15 openssl s_client -connect "${DAO_HEALTH_CONNECT:-$host:443}" -servername "$host" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2 || true)"
min="${DAO_HEALTH_CERT_DAYS:-14}"
[ -n "$end" ] && [ "$(( ($(date -d "$end" +%s) - $(date +%s)) / 86400 ))" -ge "$min" ] || bad "certificat HTTPS absent ou expirant dans moins de $min jours"
# shellcheck disable=SC2086
age="$(curl -sS $opts --max-time 10 "$base/.well-known/dao-status.json" 2>/dev/null | node -e '
  try{const t=Date.parse(JSON.parse(require("fs").readFileSync(0,"utf8")).backupAt);process.stdout.write(t?String(Math.floor((Date.now()-t)/36e5)):"absente")}catch{process.stdout.write("absente")}')"
[[ "$age" =~ ^[0-9]+$ ]] && [ "$age" -lt 36 ] || bad "dernière sauvegarde : $age h (36 h au plus)"
[ "$ko" = 0 ] && echo "HEALTH_OK base=$base sauvegarde=${age}h"
exit "$ko"
