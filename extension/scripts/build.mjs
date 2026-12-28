import { build } from 'esbuild';
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const EXT_DIR = path.join(REPO_ROOT, 'extension');
const WASM_DIST_DIR = path.join(REPO_ROOT, 'wasm', 'dist');
const OUT_DIR = path.join(REPO_ROOT, 'dist');

/**
 * Replaces Emscripten's Node-only dynamic/conditional imports (`node:module`,
 * `node:fs`, etc.) with browser-safe stubs so the MV3 Service Worker bundle
 * contains zero references to Node built-in modules.
 */
const stripNodeBuiltinsPlugin = {
  name: 'strip-node-builtins',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^node:/ }, (args) => ({
      path: args.path,
      namespace: 'node-builtin-stub',
    }));
    pluginBuild.onLoad({ filter: /.*/, namespace: 'node-builtin-stub' }, () => ({
      contents:
        'export const createRequire = () => () => { throw new Error("Node built-in unavailable in Service Worker"); };\nexport default {};\n',
      loader: 'js',
    }));
  },
};

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB (${bytes.toLocaleString()} bytes)`;
  }
  return `${(bytes / 1024).toFixed(2)} KiB (${bytes.toLocaleString()} bytes)`;
}

async function listFilesRecursive(dir, baseDir = dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listFilesRecursive(full, baseDir)));
    } else {
      const st = await stat(full);
      results.push({
        rel: path.relative(baseDir, full),
        size: st.size,
      });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

async function main() {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(path.join(OUT_DIR, 'icons'), { recursive: true });

  // 1. Bundle background Service Worker (ESM, browser/worker target)
  await build({
    entryPoints: [path.join(EXT_DIR, 'src', 'background.ts')],
    outfile: path.join(OUT_DIR, 'background.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['chrome120', 'es2022'],
    sourcemap: false,
    minify: false,
    logLevel: 'info',
    plugins: [stripNodeBuiltinsPlugin],
  });

  // 2. Copy Manifest V3 definition & icon assets
  await copyFile(path.join(EXT_DIR, 'manifest.json'), path.join(OUT_DIR, 'manifest.json'));
  const iconDir = path.join(EXT_DIR, 'icons');
  const iconFiles = await readdir(iconDir);
  for (const icon of iconFiles) {
    if (icon.endsWith('.png')) {
      await copyFile(path.join(iconDir, icon), path.join(OUT_DIR, 'icons', icon));
    }
  }

  // 3. Copy prebuilt Phase 1 Wasm & dictionary assets
  for (const asset of ['mozc_core.wasm', 'mozc.data']) {
    await copyFile(path.join(WASM_DIST_DIR, asset), path.join(OUT_DIR, asset));
  }

  // 4. Print build artifact summary
  const files = await listFilesRecursive(OUT_DIR);
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  console.log('\n=== dist/ Build Output ===');
  for (const f of files) {
    console.log(`  ${f.rel.padEnd(24)} ${formatBytes(f.size)}`);
  }
  console.log(`  ${'TOTAL'.padEnd(24)} ${formatBytes(totalBytes)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
