#!/usr/bin/env bash
set -euo pipefail

echo "=== [1/4] Installing base build dependencies ==="
if command -v apt-get >/dev/null 2>&1; then
  SUDO=""
  if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  fi
  $SUDO apt-get update -y
  $SUDO apt-get install -y --no-install-recommends \
    build-essential git curl ca-certificates \
    python3 python3-pip cmake ninja-build pkg-config \
    unzip xz-utils
fi

echo "=== [2/4] Installing Bazelisk ==="
if ! command -v bazel >/dev/null 2>&1; then
  BAZELISK_URL="https://github.com/bazelbuild/bazelisk/releases/latest/download/bazelisk-linux-amd64"
  curl -fsSL "$BAZELISK_URL" -o /tmp/bazel
  chmod +x /tmp/bazel
  if [ -w /usr/local/bin ]; then
    mv /tmp/bazel /usr/local/bin/bazel
  else
    sudo mv /tmp/bazel /usr/local/bin/bazel
  fi
fi

echo "=== [3/4] Installing Emscripten SDK (emsdk) ==="
EMSDK_DIR="${EMSDK_HOME:-$HOME/.emsdk}"
if [ ! -d "$EMSDK_DIR" ]; then
  git clone https://github.com/emscripten-core/emsdk.git "$EMSDK_DIR"
fi
cd "$EMSDK_DIR"
./emsdk install latest
./emsdk activate latest

# シェルプロファイルへ PATH を反映（後続コマンドで emcc を使えるようにする）
if ! grep -q "emsdk_env.sh" "$HOME/.bashrc" 2>/dev/null; then
  echo "source \"$EMSDK_DIR/emsdk_env.sh\" >/dev/null 2>&1" >> "$HOME/.bashrc"
fi
# shellcheck disable=SC1091
source "$EMSDK_DIR/emsdk_env.sh"

echo "=== [4/4] Verifying toolchain ==="
emcc --version
bazel --version
python3 --version
node --version || echo "Note: Install Node.js 20+ via nvm or nodesource if not preinstalled."
