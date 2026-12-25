#!/usr/bin/env bash
# Remplace la clé de déploiement, la clé des sauvegardes et le code du lien d'essai de dao.tn (#861). En root sur le serveur.
#   bash /root/dao-install/ops/prod/renouveler-cles.sh
# Les anciennes valeurs cessent de fonctionner tout de suite. À relancer sans risque en cas de doute.
set -Eeuo pipefail
umask 077
[ "$(id -u)" = 0 ] || { echo 'À lancer en root (sudo -i)' >&2; exit 1; }
ETC=/etc/dao-prod; PASS="$ETC/backup.passphrase"; BACKUPS=/var/lib/dao-prod/backups; AUTH=/home/dao-prod/.ssh/authorized_keys
[ -s "$PASS" ] && [ -s "$ETC/caddy.env" ] && [ -s "$AUTH" ] || { echo 'dao.tn n’est pas installé sur ce serveur' >&2; exit 1; }
WORK="$(mktemp -d)"; trap 'rm -rf -- "$WORK"' EXIT
last() { find "$BACKUPS" -mindepth 2 -maxdepth 2 -name VERIFIED -printf '%h\n' 2>/dev/null | sort | tail -1; }

# Les sauvegardes déjà faites gardent l'ancienne clé : elle reste sur le serveur, lisible par root seul, le temps de leur conservation.
OLD="$ETC/backup.passphrase.$(date -u +%Y%m%dT%H%M%SZ)"
cp "$PASS" "$OLD"; chown root:root "$OLD"; chmod 0600 "$OLD"
openssl rand -base64 48 | tr -d '\n' > "$WORK/pass"
install -o root -g dao-prod -m 0640 "$WORK/pass" "$PASS"
if [ -e /opt/dao-prod/current/ops/prod/backup.sh ]; then
  before="$(last)"
  if ! systemctl start dao-prod-backup.service || [ "$(last)" = "$before" ]; then
    install -o root -g dao-prod -m 0640 "$OLD" "$PASS"; rm -f "$OLD"
    echo 'ARRET : sauvegarde impossible avec la nouvelle clé. Rien n’est changé.' >&2; exit 1
  fi
  echo 'OK  nouvelle clé des sauvegardes, sauvegarde refaite et relue'
else echo 'OK  nouvelle clé des sauvegardes (aucune version en ligne, rien à sauvegarder)'; fi

ssh-keygen -q -t ed25519 -N '' -C dao-prod-github -f "$WORK/deploy"
printf 'restrict %s\n' "$(cut -d' ' -f1,2 "$WORK/deploy.pub")" > "$WORK/auth"
install -o dao-prod -g dao-prod -m 0600 "$WORK/auth" "$AUTH"
echo 'OK  nouvelle clé de déploiement, ancienne refusée'

CODE="$(openssl rand -hex 24)"
sed -i "s/^DAO_BETA_CODE=.*/DAO_BETA_CODE=$CODE/" "$ETC/caddy.env"
systemctl restart caddy || true
for _ in $(seq 10); do sleep 1; if systemctl is-active -q caddy && sleep 2 && systemctl is-active -q caddy; then ok=1; break; fi; done
[ "${ok:-0}" = 1 ] || { journalctl -u caddy --no-pager -n 20 >&2; exit 1; }
echo 'OK  nouveau lien d’essai, ancien lien refusé'

echo; echo '=== NE JAMAIS COLLER CE QUI SUIT DANS UNE CONVERSATION NI L’ENVOYER EN CAPTURE ==='
echo; echo '1. À garder dans votre gestionnaire de mots de passe'
printf 'Clé des sauvegardes : %s\n' "$(cat "$PASS")"
printf 'Lien d’essai privé : https://dao.tn/beta/%s\n' "$CODE"
echo; echo '2. À coller dans GitHub, environnement « production »'
printf 'DAO_PROD_BETA_CODE\n%s\n\n' "$CODE"
echo 'PROD_SSH_KEY'; cat "$WORK/deploy"
echo; echo 'CLES_RENOUVELEES  Jusqu’au collage dans GitHub, dao.tn garde sa version actuelle.'
