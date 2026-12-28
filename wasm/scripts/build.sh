#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MOZC_REPO_URL="https://github.com/google/mozc.git"
MOZC_COMMIT="83e3c2bc7dd937cdfaeefc12dffce68a1e4a58bb"

MOZC_DIR="$REPO_ROOT/third_party/mozc"
MOZC_SRC_DIR="$MOZC_DIR/src"
WASM_DIR="$REPO_ROOT/wasm"
BUILD_DIR="$WASM_DIR/.build"
DIST_DIR="$WASM_DIR/dist"

# Load Emscripten environment if em++ is not yet on PATH.
if ! command -v em++ >/dev/null 2>&1; then
  EMSDK_DIR="${EMSDK_HOME:-$HOME/.emsdk}"
  if [ -f "$EMSDK_DIR/emsdk_env.sh" ]; then
    export EMSDK_QUIET=1
    # shellcheck disable=SC1091
    source "$EMSDK_DIR/emsdk_env.sh"
  fi
fi

for cmd in git bazel em++ emcc ninja python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: required tool '$cmd' not found in PATH." >&2
    exit 1
  fi
done

echo "=== [1/4] Preparing google/mozc @ ${MOZC_COMMIT} ==="
if [ ! -d "$MOZC_DIR/.git" ]; then
  mkdir -p "$(dirname "$MOZC_DIR")"
  git init "$MOZC_DIR"
  git -C "$MOZC_DIR" remote add origin "$MOZC_REPO_URL"
fi

CURRENT_COMMIT="$(git -C "$MOZC_DIR" rev-parse HEAD 2>/dev/null || true)"
if [ "$CURRENT_COMMIT" != "$MOZC_COMMIT" ]; then
  git -C "$MOZC_DIR" fetch --depth 1 origin "$MOZC_COMMIT"
  git -C "$MOZC_DIR" checkout --force FETCH_HEAD
fi

BAZEL_STARTUP_FLAGS=()
if [ -f /etc/ssl/certs/java/cacerts ]; then
  BAZEL_STARTUP_FLAGS+=(
    "--host_jvm_args=-Djavax.net.ssl.trustStore=/etc/ssl/certs/java/cacerts"
    "--host_jvm_args=-Djavax.net.ssl.trustStorePassword=changeit"
  )
fi

BAZEL_BUILD_FLAGS=(
  "--config=oss_linux"
  "--config=release_build"
)

MOZC_CORE_TARGETS=(
  "//converter:converter"
  "//converter:immutable_converter"
  "//engine:modules"
  "//prediction:predictor"
  "//rewriter:rewriter"
  "//composer:composer"
)

echo "=== [2/4] Building mozc.data and generated headers via host Bazel ==="
(
  cd "$MOZC_SRC_DIR"
  bazel "${BAZEL_STARTUP_FLAGS[@]}" build "${BAZEL_BUILD_FLAGS[@]}" \
    //data_manager/oss:mozc.data \
    "${MOZC_CORE_TARGETS[@]}"
)

echo "=== [3/4] Generating Ninja build plan from Bazel aquery ==="
mkdir -p "$BUILD_DIR" "$DIST_DIR"
AQUERY_JSON="$BUILD_DIR/mozc_aquery.json"
EXECROOT="$(
  cd "$MOZC_SRC_DIR"
  bazel "${BAZEL_STARTUP_FLAGS[@]}" info execution_root
)"

AQUERY_TARGETS=""
for t in "${MOZC_CORE_TARGETS[@]}"; do
  if [ -n "$AQUERY_TARGETS" ]; then
    AQUERY_TARGETS+=" + "
  fi
  AQUERY_TARGETS+="$t"
done
AQUERY_EXPR="mnemonic(\"CppCompile\", deps($AQUERY_TARGETS))"
(
  cd "$MOZC_SRC_DIR"
  bazel "${BAZEL_STARTUP_FLAGS[@]}" aquery "${BAZEL_BUILD_FLAGS[@]}" \
    --output=jsonproto --include_artifacts=false \
    "$AQUERY_EXPR" > "$AQUERY_JSON"
)

python3 "$WASM_DIR/scripts/gen_ninja.py" \
  --aquery "$AQUERY_JSON" \
  --execroot "$EXECROOT" \
  --shim-dir "$WASM_DIR/shim" \
  --wrapper "$WASM_DIR/cpp/mozc_wasm.cc" \
  --build-dir "$BUILD_DIR" \
  --dist-dir "$DIST_DIR"

echo "=== [4/4] Compiling Mozc conversion core to WebAssembly (Ninja + em++) ==="
ninja -C "$BUILD_DIR"

cp -f "$MOZC_SRC_DIR/bazel-bin/data_manager/oss/mozc.data" "$DIST_DIR/mozc.data"
chmod 0644 "$DIST_DIR/mozc_core.js" "$DIST_DIR/mozc_core.wasm" "$DIST_DIR/mozc.data"

echo "=== Build Complete ==="
ls -lh "$DIST_DIR/mozc_core.js" "$DIST_DIR/mozc_core.wasm" "$DIST_DIR/mozc.data"
