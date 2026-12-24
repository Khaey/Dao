#!/usr/bin/env bash
# Prépare un serveur Ubuntu 24.04 pour D.A.O. PROD (#848 T2). À lancer en root, réexécutable.
# Usage : DAO_DEPLOY_PUBLIC_KEY='ssh-ed25519 ...' bootstrap-prod.sh [--with-dev]
#   --with-dev : installe la PROD à côté de DEV sur le VPS actuel, sans toucher à DEV, à son site Caddy ni au pare-feu.
# N'écrit aucune valeur secrète fournie par un tiers : les fichiers /etc/dao-prod/*.env se remplissent à la main.
set -Eeuo pipefail
umask 022
[ "$(id -u)" = 0 ] || { echo 'À lancer en root' >&2; exit 1; }
SHARED=0
case "${1:-}" in --with-dev) SHARED=1 ;; '') ;; *) echo 'Option inconnue' >&2; exit 2 ;; esac
if [ -e /opt/dao ] || [ -e /etc/dao ]; then
  [ "$SHARED" = 1 ] || { echo 'Refus : ce serveur héberge DEV. Ajouter --with-dev si le propriétaire a choisi le serveur partagé.' >&2; exit 1; }
fi
. /etc/os-release
[ "${ID:-}" = ubuntu ] && [ "${VERSION_ID:-}" = 24.04 ] && [ "$(dpkg --print-architecture)" = amd64 ] || { echo 'Ubuntu 24.04 amd64 attendu' >&2; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUPABASE_VERSION=2.118.0
SUPABASE_SHA256=f6089a86fb9d9221c958193a277338daddd6822f706929943812fa32e106c86d
export DEBIAN_FRONTEND=noninteractive

apt-get update -q
apt-get install -yq ca-certificates curl gnupg sudo openssl unattended-upgrades
# Sur un serveur partagé, un Node, un Caddy ou une source déjà en place n'est jamais remplacé.
packages=(postgresql-client-17)
source_for() { # nom clé dépôt
  curl -fsSL "$2" | gpg --dearmor --yes -o "/usr/share/keyrings/dao-$1.gpg"
  echo "deb [signed-by=/usr/share/keyrings/dao-$1.gpg] $3" > "/etc/apt/sources.list.d/dao-$1.list"
}
grep -rqs apt.postgresql.org /etc/apt/sources.list.d || source_for pgdg https://www.postgresql.org/media/keys/ACCC4CF8.asc 'https://apt.postgresql.org/pub/repos/apt noble-pgdg main'
[ -x /usr/bin/node ] || { packages+=(nodejs); source_for nodesource https://deb.nodesource.com/gpgkey/nodesource.gpg.key 'https://deb.nodesource.com/node_22.x nodistro main'; }
[ -x /usr/bin/caddy ] || { packages+=(caddy); source_for caddy https://dl.cloudsmith.io/public/caddy/stable/gpg.key 'https://dl.cloudsmith.io/public/caddy/stable/deb/debian any-version main'; }
apt-get update -q
apt-get install -yq -o Dpkg::Options::=--force-confold --no-upgrade "${packages[@]}"
[[ "$(/usr/bin/node --version)" == v22.* ]] || { echo 'Refus : Node 22 attendu dans /usr/bin, autre version déjà installée' >&2; exit 1; }
if [ "$(/usr/local/bin/supabase --version 2>/dev/null || true)" != "$SUPABASE_VERSION" ]; then
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/cli.tgz" "https://github.com/supabase/cli/releases/download/v$SUPABASE_VERSION/supabase_${SUPABASE_VERSION}_linux_amd64.tar.gz"
  echo "$SUPABASE_SHA256  $tmp/cli.tgz" | sha256sum -c --quiet -
  tar -xzf "$tmp/cli.tgz" -C "$tmp"
  install -d /opt/supabase-cli
  install -m 0755 "$tmp/supabase" "$tmp/supabase-go" /opt/supabase-cli/
  ln -sfn /opt/supabase-cli/supabase /usr/local/bin/supabase
  rm -rf -- "$tmp"
fi

id dao-prod >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/dao-prod --shell /bin/bash dao-prod
install -d -o dao-prod -g dao-prod -m 0755 /opt/dao-prod /opt/dao-prod/releases /var/lib/dao-prod /var/lib/dao-prod/public
install -d -o dao-prod -g dao-prod -m 0700 /var/lib/dao-prod/backups /var/lib/dao-prod/incoming /home/dao-prod/.ssh
install -d -o root -g dao-prod -m 0750 /etc/dao-prod
if [ -n "${DAO_DEPLOY_PUBLIC_KEY:-}" ]; then
  auth=/home/dao-prod/.ssh/authorized_keys
  touch "$auth"; chown dao-prod:dao-prod "$auth"; chmod 0600 "$auth"
  grep -Fqx "restrict $DAO_DEPLOY_PUBLIC_KEY" "$auth" || printf 'restrict %s\n' "$DAO_DEPLOY_PUBLIC_KEY" >> "$auth"
fi

private() { [ -e "$1" ] || install -o root -g "$2" -m "$3" /dev/null "$1"; }
if [ ! -e /etc/dao-prod/dao-prod.env ]; then install -o root -g dao-prod -m 0640 "$HERE/prod.env.example" /etc/dao-prod/dao-prod.env; fi
private /etc/dao-prod/backup.env dao-prod 0640
[ -s /etc/dao-prod/backup.env ] || echo 'DAO_PROD_DB_URL=' > /etc/dao-prod/backup.env
private /etc/dao-prod/backup.passphrase dao-prod 0640
[ -s /etc/dao-prod/backup.passphrase ] || openssl rand -base64 48 | tr -d '\n' > /etc/dao-prod/backup.passphrase
# Certificat interne tant que le DNS ne vise pas ce serveur : aucune demande publique vouée à l'échec.
private /etc/dao-prod/caddy.env root 0600
[ -s /etc/dao-prod/caddy.env ] || printf 'DAO_ACCESS=beta\nDAO_TLS="tls internal"\nDAO_BETA_CODE=%s\n' "$(openssl rand -hex 24)" > /etc/dao-prod/caddy.env
install -o root -g dao-prod -m 0640 "${DAO_TARGET_FILE:-$HERE/target.json}" /etc/dao-prod/target.json

install -m 0644 "$HERE/dao-prod.service" "$HERE/dao-prod-backup.service" "$HERE/dao-prod-backup.timer" /etc/systemd/system/
visudo -cqf "$HERE/dao-prod.sudoers"
install -m 0440 "$HERE/dao-prod.sudoers" /etc/sudoers.d/dao-prod
install -m 0644 "$HERE/Caddyfile" /etc/caddy/dao-prod.caddy
install -d -m 0755 /etc/caddy/dao-public/attente
install -m 0644 "$HERE"/attente/* /etc/caddy/dao-public/attente/
if [ "$SHARED" = 0 ]; then echo 'import /etc/caddy/dao-prod.caddy' > /etc/caddy/Caddyfile
elif ! grep -qx 'import /etc/caddy/dao-prod.caddy' /etc/caddy/Caddyfile; then
  cp -p /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.before-dao-prod"
  echo 'import /etc/caddy/dao-prod.caddy' >> /etc/caddy/Caddyfile
fi
install -d /etc/systemd/system/caddy.service.d
install -m 0644 "$HERE/caddy-dropin.conf" /etc/systemd/system/caddy.service.d/dao-prod.conf
( set -a; . /etc/dao-prod/caddy.env; caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 ) || {
  # Une configuration refusée ne doit jamais rester en place à côté de DEV.
  [ "$SHARED" = 0 ] || sed -i '\#^import /etc/caddy/dao-prod.caddy$#d' /etc/caddy/Caddyfile
  echo 'Configuration Caddy invalide' >&2; exit 1; }
# La validation en root crée le journal : il doit rester accessible à Caddy.
chown -R caddy:caddy /var/log/caddy
systemctl daemon-reload
systemctl enable -q dao-prod.service caddy.service
# Démarrée tout de suite : sans --now, aucune sauvegarde avant le prochain redémarrage.
systemctl enable -q --now dao-prod-backup.timer
systemctl restart caddy.service || { sleep 10; systemctl is-active -q caddy.service; }

# Seuls SSH et le web entrent. L'application n'écoute que sur la machine elle-même.
if [ "$SHARED" = 0 ]; then
  apt-get install -yq ufw
  ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 443/udp >/dev/null
  ufw --force enable >/dev/null
fi
echo 'BOOTSTRAP_DONE compléter /etc/dao-prod/dao-prod.env et backup.env, puis conserver backup.passphrase hors du serveur'
