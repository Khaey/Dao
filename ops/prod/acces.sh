#!/usr/bin/env bash
# Ouvre ou ferme dao.tn (#848). En root sur le serveur.
#   acces.sh certificat : après le changement DNS, demande le certificat public
#   acces.sh beta       : page d'attente, entrée par le lien d'invitation
#   acces.sh public     : site ouvert ; refusé tant que les pages légales sont incomplètes
set -Eeuo pipefail
[ "$(id -u)" = 0 ] || { echo 'À lancer en root' >&2; exit 1; }
FILE=/etc/dao-prod/caddy.env
apply() { ( set -a; . "$FILE"; caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 ) || { cp "$FILE.avant" "$FILE"; echo 'Configuration refusée, inchangée' >&2; exit 1; }; chown -R caddy:caddy /var/log/caddy; systemctl restart caddy; rm -f "$FILE.avant"; }
case "${1:-}" in
  certificat)
    mine=" $(hostname -I) "
    for name in dao.tn www.dao.tn; do
      found="$(getent ahosts "$name" | awk '{print $1}' | sort -u)"
      [ -n "$found" ] || { echo "$name ne répond pas encore" >&2; exit 1; }
      while read -r ip; do [[ "$mine" == *" $ip "* ]] || { echo "$name vise encore $ip, pas ce serveur : attendre la propagation DNS" >&2; exit 1; }; done <<<"$found"
    done
    cp -p "$FILE" "$FILE.avant"; sed -i '/^DAO_TLS=/d' "$FILE"; apply; echo 'ACCES certificat public demandé' ;;
  beta|public)
    if [ "$1" = public ]; then
      grep -q 'data-legal="complet"' /opt/dao-prod/current/dao-frontend/.next/server/app/mentions-legales.html 2>/dev/null || { echo 'Refus : pages légales incomplètes (dao-frontend/lib/legal.ts)' >&2; exit 1; }
    fi
    cp -p "$FILE" "$FILE.avant"; sed -i "s/^DAO_ACCESS=.*/DAO_ACCESS=$1/" "$FILE"; apply; echo "ACCES $1" ;;
  *) echo 'Usage : acces.sh certificat|beta|public' >&2; exit 2 ;;
esac
