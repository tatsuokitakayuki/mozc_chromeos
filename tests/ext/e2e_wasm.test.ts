import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupImeBackground } from '../../extension/src/background.js';
import { MozcWasmLoader, type AssetFetcher } from '../../extension/src/wasm_loader.js';
import { MockChromeInputIme } from './mock_chrome_ime.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const WASM_DIST_DIR = path.join(REPO_ROOT, 'wasm', 'dist');
const ENGINE_ID = 'mozc_wasm_ja';

function createLocalDiskAssetFetcher(): AssetFetcher {
  return {
    getAssetUrl(assetPath: string): string {
      return path.join(WASM_DIST_DIR, assetPath);
    },
    async fetchBytes(url: string): Promise<Uint8Array> {
      const buf = await readFile(url);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    },
  };
}

describe('E2E IME keystroke tests with real MozcWasmEngine + mozc.data', () => {
  let loader: MozcWasmLoader;

  beforeAll(async () => {
    loader = new MozcWasmLoader(createLocalDiskAssetFetcher());
    // Pre-initialize once to share across E2E scenarios via the singleton loader.
    await loader.getConverter();
  });

  afterAll(() => {
    loader.dispose();
  });

  it('converts k,y,o,u,h,a,i,i,t,e,n,k,i,d,e,s,u + Space + Enter via chrome.input.ime', async () => {
    const mockIme = new MockChromeInputIme();
    const controller = setupImeBackground(mockIme, loader);

    mockIme.onActivate.emit(ENGINE_ID, 'normal');
    mockIme.onFocus.emit({ contextID: 100 });

    const reqIds: string[] = [];
    for (const ch of 'kyouhaiitenkidesu') {
      reqIds.push(mockIme.dispatchKey(ENGINE_ID, ch));
    }
    reqIds.push(mockIme.dispatchKey(ENGINE_ID, ' ', { code: 'Space' }));
    reqIds.push(mockIme.dispatchKey(ENGINE_ID, 'Enter', { code: 'Enter' }));

    await controller.waitForPendingEvents();

    // Every keydown event was acknowledged with keyEventHandled(reqId, true).
    expect(mockIme.handledEvents).toHaveLength(reqIds.length);
    for (const reqId of reqIds) {
      expect(mockIme.handledEvents.find((e) => e.requestId === reqId)?.response).toBe(true);
    }

    // Intermediate conversion composition & candidate window were populated.
    const convertingComp = mockIme.compositions.find(
      (c) => c.text.includes('今日') && c.text.includes('天気')
    );
    expect(convertingComp).toBeDefined();
    expect(convertingComp?.segments?.some((s) => s.style === 'doubleUnderline')).toBe(true);

    const hasCandidateList = mockIme.candidatesUpdates.some(
      (u) => u.candidates.length > 0 && u.candidates.some((c) => c.candidate === '今日は')
    );
    expect(hasCandidateList).toBe(true);

    // Final committed text is the converted Japanese sentence.
    expect(mockIme.lastCommit?.text).toBe('今日はいい天気です');
    expect(controller.imeEngine.state).toBe('IDLE');
  });

  it('shows real Mozc prediction candidates during COMPOSING for h,e,n,k,a and commits on selection', async () => {
    const mockIme = new MockChromeInputIme();
    const controller = setupImeBackground(mockIme, loader);

    mockIme.onActivate.emit(ENGINE_ID, 'normal');
    mockIme.onFocus.emit({ contextID: 101 });

    for (const ch of 'henka') {
      mockIme.dispatchKey(ENGINE_ID, ch);
    }
    await controller.waitForPendingEvents();

    expect(controller.imeEngine.state).toBe('COMPOSING');
    expect(mockIme.lastComposition?.text).toBe('へんか');

    const predCandidates = mockIme.lastCandidates?.candidates.map((c) => c.candidate) ?? [];
    expect(predCandidates.length).toBeGreaterThan(0);
    expect(predCandidates.length).toBeLessThanOrEqual(9);
    expect(predCandidates.some((c) => c.includes('変換') || c.includes('変化'))).toBe(true);

    // Press Tab to directly commit top prediction candidate
    mockIme.dispatchKey(ENGINE_ID, 'Tab', { code: 'Tab' });
    await controller.waitForPendingEvents();

    expect(mockIme.lastCommit?.text).toBe(predCandidates[0]);
    expect(controller.imeEngine.state).toBe('IDLE');
  });

  it('allows multi-segment navigation and candidate selection with real MozcWasmEngine', async () => {
    const mockIme = new MockChromeInputIme();
    const controller = setupImeBackground(mockIme, loader);

    mockIme.onActivate.emit(ENGINE_ID, 'normal');
    mockIme.onFocus.emit({ contextID: 102 });

    for (const ch of 'nihongonyuuryoku') {
      mockIme.dispatchKey(ENGINE_ID, ch);
    }
    mockIme.dispatchKey(ENGINE_ID, ' ', { code: 'Space' });
    await controller.waitForPendingEvents();

    expect(controller.imeEngine.state).toBe('CONVERTING');
    expect(mockIme.lastComposition?.text).toBe('日本語入力');

    // Move to second segment and verify candidates include 入力
    mockIme.dispatchKey(ENGINE_ID, 'ArrowRight', { code: 'ArrowRight' });
    await controller.waitForPendingEvents();

    const seg1Cands = mockIme.lastCandidates?.candidates.map((c) => c.candidate) ?? [];
    expect(seg1Cands).toContain('入力');

    mockIme.dispatchKey(ENGINE_ID, 'Enter', { code: 'Enter' });
    await controller.waitForPendingEvents();
    expect(mockIme.lastCommit?.text).toBe('日本語入力');
  });
});
