#!/usr/bin/env bash
# Прави ключ, с който GitHub Actions може само да обновява това приложение. Пуска се от Mac:
#   ssh hackohackob.com 'bash ~/emergency-helper/deploy/actions-key.sh' | pbcopy
# Ключът отива в клипборда, не на екрана и не остава на сървъра. Ново пускане сменя стария ключ.
set -euo pipefail; umask 077
say() { echo "$*" >&2; }; die() { say "Спрях: $*"; exit 1; }
[ ! -t 1 ] || die "добави накрая  | pbcopy  за да не се покаже ключът на екрана"
[ "$(id -u)" -ne 0 ] || die "пусни го като hacko, не като root"
APP=$(cd "$(dirname "$0")/.." && pwd); MARK=emergency-helper-github-actions; AUTH=$HOME/.ssh/authorized_keys
read -r _ _ IP PORT <<<"${SSH_CONNECTION:-}" || true; [ -n "${PORT:-}" ] || die "пусни го през ssh"
case $IP in 10.*|127.*|192.168.*|172.1[6-9].*|172.2?.*|172.3[01].*|100.*|*:*) IP=$(curl -4fsS --max-time 10 https://api.ipify.org) || die "не намерих адреса на сървъра";; esac
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
ssh-keygen -q -t ed25519 -N '' -C "$MARK" -f "$D/key"
mkdir -p "$HOME/.ssh"; touch "$AUTH"; cp -p "$AUTH" "$D/old"; cp -p "$AUTH" "$AUTH.before-$MARK"
# чуждите ключове остават както са; сменя се само редът на това приложение
{ grep -v " $MARK\$" "$D/old" || true; echo "restrict,command=\"/bin/bash '$APP/deploy/from-actions.sh'\" $(cat "$D/key.pub")"; } > "$D/new"
cat "$D/new" > "$AUTH"
: > "$D/known"; for f in /etc/ssh/ssh_host_*_key.pub; do awk '{print "server", $1, $2}' "$f" >> "$D/known"; done
if [ "$(ssh -F /dev/null -i "$D/key" -p "$PORT" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=yes -o HostKeyAlias=server -o UserKnownHostsFile="$D/known" "$(id -un)@${TEST_HOST:-127.0.0.1}" check 2>"$D/err" </dev/null)" != ok ]; then
  cat "$D/old" > "$AUTH"; say "$(tail -3 "$D/err")"; die "сървърът не прие новия ключ. Върнах всичко както беше."
fi
echo "HOST=$IP"; echo "PORT=$PORT"; echo "USER=$(id -un)"; sed 's/^server /KNOWN=/' "$D/known"; cat "$D/key"
say "Готово. Ключът работи и е в клипборда. Постави го в GitHub като DEPLOY_KEY."
