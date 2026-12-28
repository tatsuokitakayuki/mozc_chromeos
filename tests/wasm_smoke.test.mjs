import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { convert, dispose, init, predict } from '../wasm/src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const WASM_DIST_DIR = path.join(REPO_ROOT, 'wasm', 'dist');
const DICT_PATH = path.join(WASM_DIST_DIR, 'mozc.data');
const WASM_PATH = path.join(WASM_DIST_DIR, 'mozc_core.wasm');
const JS_PATH = path.join(WASM_DIST_DIR, 'mozc_core.js');

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${bytes.toLocaleString()} bytes (${(bytes / (1024 * 1024)).toFixed(2)} MiB)`;
  }
  return `${bytes.toLocaleString()} bytes (${(bytes / 1024).toFixed(2)} KiB)`;
}

describe('Mozc Wasm conversion core smoke tests', () => {
  before(async () => {
    const [wasmStat, jsStat, dictStat] = await Promise.all([
      stat(WASM_PATH),
      stat(JS_PATH),
      stat(DICT_PATH),
    ]);

    console.log('=== Artifact Sizes ===');
    console.log(`mozc_core.wasm : ${formatBytes(wasmStat.size)}`);
    console.log(`mozc_core.js   : ${formatBytes(jsStat.size)}`);
    console.log(`mozc.data      : ${formatBytes(dictStat.size)}`);

    // Verify MV3 CSP safety: generated JS glue must not rely on eval() / new Function().
    const jsCode = await readFile(JS_PATH, 'utf8');
    assert.equal(/\beval\s*\(/.test(jsCode), false, 'Generated JS must not call eval()');
    assert.equal(/\bnew\s+Function\s*\(/.test(jsCode), false, 'Generated JS must not call new Function()');
  });

  after(() => {
    dispose();
  });

  it('does not crash when called before init()', () => {
    dispose();
    const res = convert('にほんご');
    assert.deepEqual(res, { segments: [] });
    const preds = predict('にほんご');
    assert.deepEqual(preds, []);
  });

  it('initializes from in-memory mozc.data Uint8Array and logs init latency', async () => {
    const dictBuf = await readFile(DICT_PATH);
    const dictBytes = new Uint8Array(dictBuf.buffer, dictBuf.byteOffset, dictBuf.byteLength);

    const t0 = performance.now();
    await init(dictBytes);
    const initMs = performance.now() - t0;

    console.log(`=== Initialization ===`);
    console.log(`init(mozc.data): ${initMs.toFixed(2)} ms`);
    assert.ok(initMs >= 0);
  });

  it('converts multi-segment sentence: きょうはいいてんきです', () => {
    const reading = 'きょうはいいてんきです';
    const t0 = performance.now();
    const result = convert(reading);
    const elapsedMs = performance.now() - t0;

    const topJoined = result.segments.map((s) => s.candidates[0] ?? s.key).join('');
    console.log(`convert("${reading}") [${elapsedMs.toFixed(2)} ms] => ${topJoined}`);
    for (const seg of result.segments) {
      console.log(`  [${seg.key}] => ${seg.candidates.slice(0, 5).join(', ')}`);
    }

    assert.ok(result.segments.length >= 2, `Expected multiple segments, got ${result.segments.length}`);
    assert.equal(result.segments.map((s) => s.key).join(''), reading);
    assert.ok(topJoined.includes('今日') || result.segments[0].candidates.includes('今日'), 'Expected 今日 in candidates');
    assert.ok(
      topJoined.includes('天気') || result.segments.some((s) => s.candidates.some((c) => c.includes('天気'))),
      'Expected 天気 in candidates'
    );
  });

  it('converts compound words: にほんごにゅうりょく and へんかん', () => {
    {
      const reading = 'にほんごにゅうりょく';
      const t0 = performance.now();
      const result = convert(reading);
      const elapsedMs = performance.now() - t0;

      const topJoined = result.segments.map((s) => s.candidates[0] ?? s.key).join('');
      console.log(`convert("${reading}") [${elapsedMs.toFixed(2)} ms] => ${topJoined}`);
      for (const seg of result.segments) {
        console.log(`  [${seg.key}] => ${seg.candidates.slice(0, 5).join(', ')}`);
      }

      assert.ok(result.segments.length >= 1);
      assert.ok(topJoined.includes('日本語'), `Expected 日本語 in "${topJoined}"`);
      assert.ok(topJoined.includes('入力'), `Expected 入力 in "${topJoined}"`);
    }

    {
      const reading = 'へんかん';
      const t0 = performance.now();
      const result = convert(reading);
      const elapsedMs = performance.now() - t0;

      console.log(`convert("${reading}") [${elapsedMs.toFixed(2)} ms]:`);
      for (const seg of result.segments) {
        console.log(`  [${seg.key}] => ${seg.candidates.slice(0, 8).join(', ')}`);
      }

      assert.equal(result.segments.length, 1);
      assert.ok(result.segments[0].candidates.length >= 2, 'Expected multiple candidates for へんかん');
      assert.ok(result.segments[0].candidates.includes('変換'), 'Expected 変換 in candidates');
    }
  });

  it('supports prediction: へんか -> includes 変換', () => {
    const reading = 'へんか';
    const t0 = performance.now();
    const candidates = predict(reading);
    const elapsedMs = performance.now() - t0;

    console.log(`predict("${reading}") [${elapsedMs.toFixed(2)} ms] => ${candidates.slice(0, 8).join(', ')}`);
    assert.ok(candidates.length >= 1, 'Expected prediction candidates');
    assert.ok(
      candidates.some((c) => c.includes('変換') || c.includes('変化')),
      `Expected 変換 or 変化 in predictions: ${candidates.join(', ')}`
    );
  });

  it('handles edge cases safely: empty string and ASCII alphanumeric', () => {
    const emptyRes = convert('');
    assert.deepEqual(emptyRes, { segments: [] });

    const t0 = performance.now();
    const asciiRes = convert('abc123');
    const elapsedMs = performance.now() - t0;
    console.log(
      `convert("abc123") [${elapsedMs.toFixed(2)} ms] => ${asciiRes.segments
        .map((s) => `${s.key}:[${s.candidates.slice(0, 4).join(', ')}]`)
        .join(' | ')}`
    );
    assert.ok(Array.isArray(asciiRes.segments));
    assert.ok(asciiRes.segments.length >= 1);
    assert.equal(asciiRes.segments.map((s) => s.key).join(''), 'abc123');
    for (const seg of asciiRes.segments) {
      assert.ok(seg.candidates.length >= 1, `Expected at least one candidate for segment "${seg.key}"`);
    }
    const allCands = asciiRes.segments.flatMap((s) => s.candidates);
    assert.ok(
      allCands.some((c) => c.toLowerCase().includes('abc')),
      `Expected abc candidate in ${allCands.join(', ')}`
    );
    assert.ok(
      allCands.some((c) => c.includes('123') || c.includes('１２３')),
      `Expected 123/１２３ candidate in ${allCands.join(', ')}`
    );
  });

  it('handles dispose() and subsequent convert() safely without crashing', () => {
    dispose();
    const afterDispose = convert('へんかん');
    assert.deepEqual(afterDispose, { segments: [] });
  });
});
