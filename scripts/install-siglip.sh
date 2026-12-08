#!/bin/sh
# Brings what SigLIP 2's program needs onto ai1: its three packages, and the
# four files of the model. Run as root from the repository's folder, at the
# set-up and again after every pull, before scripts/install-system-files.sh:
#
#   sh scripts/install-siglip.sh
#
# Every step is safe to repeat. Packages that are as the lock file says are
# left alone. A file of the model that is there with its right SHA-256 is
# not fetched again. A fetched file takes its place only when all four are
# there with their right SHA-256, so a wrong file changes nothing of the
# model. The script restarts nothing: scripts/install-system-files.sh does.
set -eu

HOME_DIR=/opt/aiserver
MODEL_DIR=/opt/aiserver/siglip-model
# The model siglip2-so400m-patch14-384 in the form that the program's
# library runs, at one fixed revision. The four files and their SHA-256:
SOURCE=https://huggingface.co/onnx-community/siglip2-so400m-patch14-384-ONNX/resolve/8ecf3f2bbb135bec33f4bb721c11479bf6a8a254
FILES="
tokenizer.json:cb9140fae3ac5122c972d37adf83e1248471a38147ad76f8215c8872c6fd8322
onnx/vision_model.onnx:7ca661a08aa82a00649bf17bd57673eba8abfeef7f14dc8ed4d297bf47695da5
onnx/text_model.onnx:1be6a35f94aa0d1aa15024569ccb7637c7157809624922e50e22d746d43745a5
onnx/text_model.onnx_data:ab0cf5e72daf08c79449968899cc05b05138c07aa7f67d467bea5f7d61b5710a
"

stop() {
  echo "STOP: $*"
  exit 1
}
# Runs a command as the user aiserver, whose home holds npm's own files.
as_aiserver() {
  runuser -u aiserver -- env HOME="$HOME_DIR" npm_config_update_notifier=false "$@"
}
sum_of() {
  sha256sum "$1" | awk '{ print $1 }'
}

# The look before anything is changed.
[ "$(id -u)" = 0 ] || stop "this script must run as root."
[ -f siglip/package-lock.json ] && [ -f deploy/siglip.service ] || stop "run it from the repository's folder."
for tool in node npm curl sha256sum runuser awk df cmp; do
  command -v "$tool" > /dev/null 2>&1 || stop "the program $tool is not on this machine."
done
id aiserver > /dev/null 2>&1 || stop "this machine has no user aiserver."
[ -d "$HOME_DIR" ] || stop "the folder $HOME_DIR is not there."

# The packages, exactly as the lock file names them. No install script of a
# package is run.
if cmp -s siglip/package-lock.json siglip/node_modules/.installed-lock.json; then
  echo "SigLIP 2's packages are as they were"
else
  ( cd siglip && as_aiserver npm ci --ignore-scripts --no-audit --no-fund ) || stop "npm could not install the packages."
  [ -f siglip/node_modules/onnxruntime-node/bin/napi-v6/linux/x64/onnxruntime_binding.node ] || stop "the package onnxruntime-node holds no file for this kind of machine."
  [ -d siglip/node_modules/@img/sharp-linux-x64 ] || stop "the files of the package sharp for this kind of machine were not installed."
  as_aiserver cp siglip/package-lock.json siglip/node_modules/.installed-lock.json
  echo "SigLIP 2's packages were installed"
fi

# The model. First every file that is not there with its right SHA-256 is
# fetched beside its place, as <file>.part, and checked.
install -d -m 755 -o aiserver -g aiserver "$MODEL_DIR" "$MODEL_DIR/onnx"
rm -f "$MODEL_DIR"/*.part "$MODEL_DIR"/onnx/*.part
fetched=""
for entry in $FILES; do
  file=${entry%%:*}
  want=${entry##*:}
  if [ -f "$MODEL_DIR/$file" ] && [ "$(sum_of "$MODEL_DIR/$file")" = "$want" ]; then
    echo "$file: there, and its SHA-256 is right"
    continue
  fi
  if [ -z "$fetched" ]; then
    free=$(df -Pk "$MODEL_DIR" | awk 'NR == 2 { print $4 }')
    case "$free" in
      '' | *[!0-9]*) stop "df does not say how much is free on the disk of $MODEL_DIR." ;;
    esac
    [ "$free" -ge 6000000 ] || stop "less than 6 GB are free on the disk of $MODEL_DIR."
  fi
  echo "$file: fetching ..."
  as_aiserver curl -sS -L --fail --retry 5 --retry-delay 3 -o "$MODEL_DIR/$file.part" "$SOURCE/$file" || {
    rm -f "$MODEL_DIR"/*.part "$MODEL_DIR"/onnx/*.part
    stop "the download of $file failed. Nothing of the model was changed."
  }
  have=$(sum_of "$MODEL_DIR/$file.part")
  if [ "$have" != "$want" ]; then
    rm -f "$MODEL_DIR"/*.part "$MODEL_DIR"/onnx/*.part
    stop "$file is not the file that was tried: its SHA-256 is $have. Nothing of the model was changed."
  fi
  size=$(wc -c < "$MODEL_DIR/$file.part" | awk '{ print $1 }')
  echo "$file: fetched, $size bytes, and its SHA-256 is right"
  fetched="$fetched $file"
done
# Then the fetched files take their places.
for file in $fetched; do
  mv "$MODEL_DIR/$file.part" "$MODEL_DIR/$file"
done

if [ -z "$fetched" ]; then
  echo "The model's four files are as they were"
else
  echo "The model's files were put in place:$fetched"
fi
echo "SigLIP 2 is installed"
