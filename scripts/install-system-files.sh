#!/bin/sh
# Puts the files of deploy/ in place on ai1 and starts or restarts what
# reads them: Ollama's settings, then the three programs' units. Run as
# root from the repository's folder, at the set-up and again after every
# pull, after scripts/install-siglip.sh and scripts/install-documents.sh:
#
#   sh scripts/install-system-files.sh
#
# Every step is safe to repeat. Ollama is restarted only when its settings
# changed, because a restart unloads the model.
set -eu

[ "$(id -u)" = 0 ] || { echo "STOP: this script must run as root."; exit 1; }
[ -f deploy/aiserver.service ] || { echo "STOP: run it from the repository's folder."; exit 1; }
# SigLIP 2's program cannot start without its packages and the model's
# files, which scripts/install-siglip.sh brings.
[ -f siglip/node_modules/.installed-lock.json ] && [ -f /opt/aiserver/siglip-model/onnx/text_model.onnx_data ] || { echo "STOP: SigLIP 2 is not installed. Run sh scripts/install-siglip.sh first."; exit 1; }
# The builder cannot start without its packages, which
# scripts/install-documents.sh brings.
[ -f documents/node_modules/.installed-lock.json ] || { echo "STOP: the builder is not installed. Run sh scripts/install-documents.sh first."; exit 1; }

install -d -m 755 /etc/systemd/system/ollama.service.d
if ! cmp -s deploy/ollama-override.conf /etc/systemd/system/ollama.service.d/override.conf; then
  install -m 644 -o root -g root deploy/ollama-override.conf /etc/systemd/system/ollama.service.d/override.conf
  systemctl daemon-reload
  systemctl restart ollama
  echo "Ollama's settings were written and Ollama was restarted"
else
  echo "Ollama's settings are as they were"
fi

install -m 644 -o root -g root deploy/siglip.service /etc/systemd/system/siglip.service
install -m 644 -o root -g root deploy/documents.service /etc/systemd/system/documents.service
install -m 644 -o root -g root deploy/aiserver.service /etc/systemd/system/aiserver.service
systemctl daemon-reload
systemctl enable siglip > /dev/null 2>&1
systemctl enable documents > /dev/null 2>&1
systemctl enable aiserver > /dev/null 2>&1
systemctl restart siglip
systemctl restart documents
# SigLIP 2's program loads the model for a few seconds before it listens.
# The other program is restarted when it answers, so that its first look
# finds it. If it does not answer within a minute, the other program is
# restarted all the same: a picture is checked without SigLIP 2.
tries=0
until curl -s -m 2 -o /dev/null http://127.0.0.1:8444/health; do
  tries=$((tries + 1))
  if [ "$tries" -ge 30 ]; then
    echo "SigLIP 2's program does not answer a minute after its start. Its last lines: journalctl -u siglip -n 20 --no-pager"
    break
  fi
  sleep 2
done
# The builder listens within a second of its start. If it does not answer
# within twenty seconds, the program of src/ is restarted all the same: a
# picture is checked without the builder.
tries=0
until curl -s -m 2 -o /dev/null http://127.0.0.1:8445/health; do
  tries=$((tries + 1))
  if [ "$tries" -ge 10 ]; then
    echo "The builder does not answer twenty seconds after its start. Its last lines: journalctl -u documents -n 20 --no-pager"
    break
  fi
  sleep 2
done
systemctl restart aiserver
sleep 3
# The state of each program, on a line of its own. The script ends here, with
# a code that is not 0, when one of the three is not active.
up=yes
systemctl is-active siglip || up=no
systemctl is-active documents || up=no
systemctl is-active aiserver || up=no
[ "$up" = yes ] || exit 1
journalctl -u siglip -n 2 --no-pager -o cat
journalctl -u documents -n 2 --no-pager -o cat
journalctl -u aiserver -n 5 --no-pager -o cat
