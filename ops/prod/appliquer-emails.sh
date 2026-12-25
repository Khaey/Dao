#!/usr/bin/env bash
# Met à jour les modèles d'e-mail de compte de dao.tn dans Supabase (#861). En root sur le serveur. Rejouable.
#   bash /root/dao-install/ops/prod/appliquer-emails.sh
# Demande un jeton Supabase temporaire, jamais affiché ni enregistré. Ne touche ni aux comptes, ni à la base, ni au reste des réglages.
set -Eeuo pipefail
[ "$(id -u)" = 0 ] || { echo 'À lancer en root (sudo -i)' >&2; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Les nouveaux liens passent par /auth/confirm : la version en ligne doit déjà connaître cette adresse.
[ "$(curl -s -m 10 -o /dev/null -w '%{http_code}' "${DAO_UPSTREAM_URL:-http://127.0.0.1:3100}/auth/confirm")" = 302 ] || { echo 'ARRET : la version en ligne ne connaît pas encore /auth/confirm. Attendre la prochaine mise à jour.' >&2; exit 1; }
if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then read -rsp 'Jeton Supabase (sbp_…, invisible) : ' SUPABASE_ACCESS_TOKEN; echo; fi
SUPABASE_ACCESS_TOKEN="$SUPABASE_ACCESS_TOKEN" /usr/bin/node "$HERE/configure-supabase.mjs" --emails "${DAO_TARGET_FILE:-$HERE/target.json}" "$HERE/../../dao-backend"
echo 'Terminé. Supprimer maintenant le jeton dans Supabase.'
