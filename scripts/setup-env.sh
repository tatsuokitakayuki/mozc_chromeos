#!/usr/bin/env bash
set -euo pipefail

# Strip Ubuntu's non-interactive early-return guard from ~/.bashrc so PATH and
# emsdk_env.sh exports take effect in non-interactive shells (e.g. via BASH_ENV).
if [ -f "$HOME/.bashrc" ]; then
  sed -i '/case \$- in/,/esac/d' "$HOME/.bashrc"
else
  touch "$HOME/.bashrc"
fi

LOCAL_BIN="$HOME/.local/bin"
mkdir -p "$LOCAL_BIN"
export PATH="$LOCAL_BIN:$PATH"
LOCAL_BIN_PATH_LINE='export PATH="$HOME/.local/bin:$PATH"'
if ! grep -qxF "$LOCAL_BIN_PATH_LINE" "$HOME/.bashrc" 2>/dev/null; then
  echo "$LOCAL_BIN_PATH_LINE" >> "$HOME/.bashrc"
fi

echo "=== [1/3] Installing Bazelisk ==="
if ! command -v bazel >/dev/null 2>&1; then
  ARCH="$(uname -m)"
  case "$ARCH" in
    x86_64|amd64) BAZELISK_ARCH="amd64" ;;
    aarch64|arm64) BAZELISK_ARCH="arm64" ;;
    *)
      echo "Unsupported architecture for Bazelisk: $ARCH" >&2
      exit 1
      ;;
  esac
  BAZELISK_URL="https://github.com/bazelbuild/bazelisk/releases/latest/download/bazelisk-linux-${BAZELISK_ARCH}"
  TMP_BAZEL="$(mktemp)"
  curl -fsSL "$BAZELISK_URL" -o "$TMP_BAZEL"
  chmod +x "$TMP_BAZEL"
  if [ -w /usr/local/bin ]; then
    mv "$TMP_BAZEL" /usr/local/bin/bazel
  else
    mv "$TMP_BAZEL" "$LOCAL_BIN/bazel"
  fi
fi

echo "=== [2/3] Installing Emscripten SDK (emsdk) ==="
EMSDK_DIR="${EMSDK_HOME:-$HOME/.emsdk}"
if [ ! -d "$EMSDK_DIR/.git" ]; then
  rm -rf "$EMSDK_DIR"
  git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$EMSDK_DIR"
fi

(
  cd "$EMSDK_DIR"
  if [ ! -x "$EMSDK_DIR/upstream/emscripten/emcc" ]; then
    ./emsdk install latest
    ./emsdk activate latest
  elif [ ! -f "$EMSDK_DIR/.emscripten" ]; then
    ./emsdk activate latest
  fi
)

EMSDK_QUIET_LINE='export EMSDK_QUIET=1'
if ! grep -qxF "$EMSDK_QUIET_LINE" "$HOME/.bashrc" 2>/dev/null; then
  echo "$EMSDK_QUIET_LINE" >> "$HOME/.bashrc"
fi
EMSDK_ENV_LINE="source \"$EMSDK_DIR/emsdk_env.sh\""
if ! grep -qxF "$EMSDK_ENV_LINE" "$HOME/.bashrc" 2>/dev/null; then
  echo "$EMSDK_ENV_LINE" >> "$HOME/.bashrc"
fi

export EMSDK_QUIET=1
# shellcheck disable=SC1091
source "$EMSDK_DIR/emsdk_env.sh"

echo "=== [3/3] Verifying toolchain ==="
emcc --version
bazel --version
python3 --version
node --version
