#!/usr/bin/env bash
# Единственото, което ключът на GitHub Actions може да пусне (виж actions-key.sh).
# Приема или "check", или номер на версия, която вече е в main.
set -euo pipefail
main() {
  local WANT=${SSH_ORIGINAL_COMMAND:-}
  cd "$(dirname "$0")/.."
  if [ "$WANT" = check ]; then echo ok; return; fi
  [[ $WANT =~ ^[0-9a-f]{40}$ ]] || { echo "Непозволена команда" >&2; return 1; }
  bash deploy/update.sh "$WANT"
}
main; exit
