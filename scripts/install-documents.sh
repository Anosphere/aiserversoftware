#!/bin/sh
# Brings what the builder needs onto ai1: its two packages, docx and parse5,
# and the five that those two bring. Run as root from the repository's
# folder, at the set-up and again after every pull, before
# scripts/install-system-files.sh:
#
#   sh scripts/install-documents.sh
#
# It is safe to repeat. Packages that are as the lock file says are left
# alone. The script restarts nothing: scripts/install-system-files.sh does.
set -eu

HOME_DIR=/opt/aiserver

stop() {
  echo "STOP: $*"
  exit 1
}
# Runs a command as the user aiserver, whose home holds npm's own files.
as_aiserver() {
  runuser -u aiserver -- env HOME="$HOME_DIR" npm_config_update_notifier=false "$@"
}

# The look before anything is changed.
[ "$(id -u)" = 0 ] || stop "this script must run as root."
[ -f documents/package-lock.json ] && [ -f deploy/documents.service ] || stop "run it from the repository's folder."
for tool in node npm runuser cmp; do
  command -v "$tool" > /dev/null 2>&1 || stop "the program $tool is not on this machine."
done
id aiserver > /dev/null 2>&1 || stop "this machine has no user aiserver."
[ -d "$HOME_DIR" ] || stop "the folder $HOME_DIR is not there."

# The packages, exactly as the lock file names them. No install script of a
# package is run. The copy of the lock file beside the packages is the mark
# that they are installed, and it is written last.
if cmp -s documents/package-lock.json documents/node_modules/.installed-lock.json; then
  echo "The builder's packages are as they were"
else
  ( cd documents && as_aiserver npm ci --ignore-scripts --no-audit --no-fund ) || stop "npm could not install the packages."
  [ -f documents/node_modules/docx/dist/html.mjs ] || stop "the package docx was not installed with its part for HTML."
  [ -f documents/node_modules/parse5/dist/index.js ] || stop "the package parse5 was not installed."
  as_aiserver cp documents/package-lock.json documents/node_modules/.installed-lock.json
  echo "The builder's packages were installed"
fi
echo "The builder is installed"
