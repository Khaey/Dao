#!/usr/bin/env bash
# Ouvre ou ferme dao.tn (#848). En root sur le serveur.
#   acces.sh certificat : après le changement DNS, demande le certificat public
#   acces.sh page       : installe la page d'attente et la configuration web de ce dossier
#   acces.sh beta       : page d'attente, entrée par le lien d'invitation
#   acces.sh vitrine    : accueil, simulateur, démo et pages légales ouverts ; ni compte ni envoi ; refusé sans éditeur
#   acces.sh public     : site ouvert ; refusé tant que les pages légales sont incomplètes
set -Eeuo pipefail
[ "$(id -u)" = 0 ] || { echo 'À lancer en root' >&2; exit 1; }
FILE=/etc/dao-prod/caddy.env
# Un premier démarrage manqué est repris par systemd (caddy-dropin.conf) : confirmer que Caddy tient avant d'annoncer un succès.
relancer() { systemctl restart caddy || true; for _ in $(seq 10); do sleep 1; systemctl is-active -q caddy && sleep 2 && systemctl is-active -q caddy && return 0; done; journalctl -u caddy --no-pager -n 20 >&2; return 1; }
apply() { ( set -a; . "$FILE"; caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 ) || { cp "$FILE.avant" "$FILE"; echo 'Configuration refusée, inchangée' >&2; exit 1; }; chown -R caddy:caddy /var/log/caddy; relancer; rm -f "$FILE.avant"; }
case "${1:-}" in
  page)
    HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; SITE=/etc/caddy/dao-prod.caddy
    install -d -m 0755 /etc/caddy/dao-public/attente; install -m 0644 "$HERE"/attente/* /etc/caddy/dao-public/attente/
    cp -p "$SITE" "$SITE.avant"; install -m 0644 "$HERE/Caddyfile" "$SITE"
    ( set -a; . "$FILE"; caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 ) || { mv "$SITE.avant" "$SITE"; echo 'Configuration refusée, inchangée' >&2; exit 1; }
    rm -f "$SITE.avant"; chown -R caddy:caddy /var/log/caddy
    install -m 0644 "$HERE/caddy-dropin.conf" /etc/systemd/system/caddy.service.d/dao-prod.conf; systemctl daemon-reload
    relancer
    echo 'ACCES page d’attente installée' ;;
  certificat)
    mine=" $(hostname -I) "
    for name in dao.tn www.dao.tn; do
      found="$(getent ahosts "$name" | awk '{print $1}' | sort -u)"
      [ -n "$found" ] || { echo "$name ne répond pas encore" >&2; exit 1; }
      while read -r ip; do [[ "$mine" == *" $ip "* ]] || { echo "$name vise encore $ip, pas ce serveur : attendre la propagation DNS" >&2; exit 1; }; done <<<"$found"
    done
    cp -p "$FILE" "$FILE.avant"; sed -i '/^DAO_TLS=/d' "$FILE"; apply; echo 'ACCES certificat public demandé' ;;
  beta|vitrine|public)
    if [ "$1" = public ]; then
      grep -q 'data-legal="complet"' /opt/dao-prod/current/dao-frontend/.next/server/app/mentions-legales.html 2>/dev/null || { echo 'Refus : pages légales incomplètes (dao-frontend/lib/legal.ts)' >&2; exit 1; }
    fi
    if [ "$1" = vitrine ]; then
      page=/opt/dao-prod/current/dao-frontend/.next/server/app/mentions-legales.html
      [ -s "$page" ] && ! grep -q 'à compléter' "$page" || { echo 'Refus : mentions légales incomplètes (dao-frontend/lib/legal.ts)' >&2; exit 1; }
      [ -s /etc/caddy/dao-public/attente/bientot.html ] && grep -q '@vitrine' /etc/caddy/dao-prod.caddy || { echo 'Refus : lancer d’abord « acces.sh page »' >&2; exit 1; }
    fi
    cp -p "$FILE" "$FILE.avant"; sed -i "s/^DAO_ACCESS=.*/DAO_ACCESS=$1/" "$FILE"; apply; echo "ACCES $1" ;;
  *) echo 'Usage : acces.sh certificat|page|beta|vitrine|public' >&2; exit 2 ;;
esac
