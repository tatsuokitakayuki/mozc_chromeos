import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

describe('dist/ Manifest V3 package static validation', () => {
  beforeAll(() => {
    if (!existsSync(path.join(DIST_DIR, 'manifest.json'))) {
      execFileSync(process.execPath, [path.join(REPO_ROOT, 'extension', 'scripts', 'build.mjs')], {
        cwd: REPO_ROOT,
        stdio: 'pipe',
      });
    }
  });
  it('contains a valid MV3 manifest.json with required ChromeOS IME fields and CSP', async () => {
    const manifestPath = path.join(DIST_DIR, 'manifest.json');
    const raw = await readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(raw);

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toContain('input');
    expect(manifest.background).toEqual({
      service_worker: 'background.js',
      type: 'module',
    });

    expect(Array.isArray(manifest.input_components)).toBe(true);
    expect(manifest.input_components.length).toBeGreaterThanOrEqual(1);
    const jaIme = manifest.input_components[0];
    expect(jaIme.id).toBeTruthy();
    expect(jaIme.name).toBeTruthy();
    expect(jaIme.language).toBe('ja');
    expect(jaIme.layouts).toEqual(expect.arrayContaining(['jp', 'us']));

    const csp: string = manifest.content_security_policy?.extension_pages ?? '';
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("object-src 'self'");

    // Verify all declared icons exist in dist/
    expect(manifest.icons).toBeDefined();
    for (const iconRelPath of Object.values<string>(manifest.icons)) {
      const iconStat = await stat(path.join(DIST_DIR, iconRelPath));
      expect(iconStat.size).toBeGreaterThan(0);
    }
  });

  it('contains background.js, mozc_core.wasm (valid Wasm binary), and mozc.data', async () => {
    const [bgStat, wasmBuf, dictStat] = await Promise.all([
      stat(path.join(DIST_DIR, 'background.js')),
      readFile(path.join(DIST_DIR, 'mozc_core.wasm')),
      stat(path.join(DIST_DIR, 'mozc.data')),
    ]);

    expect(bgStat.size).toBeGreaterThan(0);
    expect(wasmBuf.byteLength).toBeGreaterThan(100_000);
    // Wasm binary magic header: \0asm
    expect(wasmBuf.subarray(0, 4).equals(Buffer.from([0x00, 0x61, 0x73, 0x6d]))).toBe(true);
    expect(dictStat.size).toBeGreaterThan(1_000_000);
  });

  it('bundles dist/background.js without CSP-violating eval/new Function or Node built-in imports', async () => {
    const bgCode = await readFile(path.join(DIST_DIR, 'background.js'), 'utf8');

    // MV3 CSP compliance
    expect(/\beval\s*\(/.test(bgCode)).toBe(false);
    expect(/\bnew\s+Function\s*\(/.test(bgCode)).toBe(false);

    // No top-level static imports or unstripped references to Node-only modules
    expect(/^\s*import\s+.*['"]node:[^'"]+['"]/m.test(bgCode)).toBe(false);
    expect(/^\s*import\s+.*['"](fs|path|module|url)['"]/m.test(bgCode)).toBe(false);
    expect(/import\s*\(\s*['"]node:/.test(bgCode)).toBe(false);
    expect(/require\s*\(\s*['"]node:fs['"]\s*\)/.test(bgCode)).toBe(false);
  });
});
