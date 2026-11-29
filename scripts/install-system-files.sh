#!/bin/sh
# Puts the files of deploy/ in place on ai1 and starts or restarts what
# reads them: Ollama's settings, then the program's unit. Run as root from
# the repository's folder, at the set-up and again after every pull:
#
#   sh scripts/install-system-files.sh
#
# Every step is safe to repeat. Ollama is restarted only when its settings
# changed, because a restart unloads the model.
set -eu

[ "$(id -u)" = 0 ] || { echo "STOP: this script must run as root."; exit 1; }
[ -f deploy/aiserver.service ] || { echo "STOP: run it from the repository's folder."; exit 1; }

install -d -m 755 /etc/systemd/system/ollama.service.d
if ! cmp -s deploy/ollama-override.conf /etc/systemd/system/ollama.service.d/override.conf; then
  install -m 644 -o root -g root deploy/ollama-override.conf /etc/systemd/system/ollama.service.d/override.conf
  systemctl daemon-reload
  systemctl restart ollama
  echo "Ollama's settings were written and Ollama was restarted"
else
  echo "Ollama's settings are as they were"
fi

install -m 644 -o root -g root deploy/aiserver.service /etc/systemd/system/aiserver.service
systemctl daemon-reload
systemctl enable aiserver > /dev/null 2>&1
systemctl restart aiserver
sleep 3
systemctl is-active aiserver
journalctl -u aiserver -n 5 --no-pager -o cat
