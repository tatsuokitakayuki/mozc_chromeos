import { describe, expect, it, vi } from 'vitest';
import type { MozcConverter } from '../../extension/src/chrome_ime.js';
import {
  ImeEngine,
  MENU_ITEM_DIRECT,
  MENU_ITEM_HIRAGANA,
} from '../../extension/src/ime_engine.js';
import { setupImeBackground } from '../../extension/src/background.js';
import type { ConverterProvider } from '../../extension/src/wasm_loader.js';
import { MockChromeInputIme } from './mock_chrome_ime.js';

const ENGINE_ID = 'mozc_wasm_ja';

function createStubConverter(): MozcConverter {
  return {
    convert(reading: string) {
      if (reading === 'きょうはいいてんきです') {
        return {
          segments: [
            { key: 'きょうは', candidates: ['今日は', 'きょうは', '教は'] },
            { key: 'いいてんきです', candidates: ['いい天気です', '良い天気です', '好い天気です'] },
          ],
        };
      }
      if (reading === 'へんかん') {
        return {
          segments: [{ key: 'へんかん', candidates: ['変換', '返還', '偏官'] }],
        };
      }
      return { segments: [{ key: reading, candidates: [reading] }] };
    },
    predict(reading: string) {
      if (reading === 'へんか') {
        return ['変化', '変換', '変革', '返還', '変化球', '変革期', '変換器', '変換プラグ', '変化する', 'Extra10'];
      }
      if (reading === 'へ') {
        return ['変', '部屋'];
      }
      return [];
    },
  };
}

describe('ImeEngine state transitions (mock chrome.input.ime)', () => {
  it('displays prediction candidates (capped at 9) in COMPOSING and commits via Tab / 1-9 / click', () => {
    const mockIme = new MockChromeInputIme();
    const engine = new ImeEngine(mockIme, createStubConverter());
    engine.onActivate(ENGINE_ID);
    engine.onFocus({ contextID: 1 });

    // Type "henka" -> kana "へんか" triggers predict()
    for (const ch of 'henka') {
      expect(engine.handleKeyEvent({ type: 'keydown', key: ch, code: `Key${ch.toUpperCase()}` })).toBe(true);
    }

    expect(engine.state).toBe('COMPOSING');
    expect(mockIme.lastComposition?.text).toBe('へんか');
    // Capped at 9 candidates even though stub returned 10
    expect(mockIme.lastCandidates?.candidates).toHaveLength(9);
    expect(mockIme.lastCandidates?.candidates[0]).toMatchObject({ candidate: '変化', id: 0, label: '1' });
    expect(mockIme.lastCandidates?.candidates[1]).toMatchObject({ candidate: '変換', id: 1, label: '2' });

    // Select 2nd prediction with key '2'
    expect(engine.handleKeyEvent({ type: 'keydown', key: '2', code: 'Digit2' })).toBe(true);
    expect(mockIme.lastCommit?.text).toBe('変換');
    expect(engine.state).toBe('IDLE');

    // Type "henka" again, move cursor down once and commit with Tab
    for (const ch of 'henka') {
      engine.handleKeyEvent({ type: 'keydown', key: ch, code: `Key${ch.toUpperCase()}` });
    }
    engine.handleKeyEvent({ type: 'keydown', key: 'ArrowDown', code: 'ArrowDown' });
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'Tab', code: 'Tab' })).toBe(true);
    expect(mockIme.lastCommit?.text).toBe('変換');
    expect(engine.state).toBe('IDLE');

    // Type "henka" again and commit 3rd prediction via onCandidateClicked
    for (const ch of 'henka') {
      engine.handleKeyEvent({ type: 'keydown', key: ch, code: `Key${ch.toUpperCase()}` });
    }
    engine.onCandidateClicked(ENGINE_ID, 2, 'left');
    expect(mockIme.lastCommit?.text).toBe('変革');
    expect(engine.state).toBe('IDLE');
  });

  it('commits raw kana on Enter (flushing trailing n), edits with Backspace, and clears on Escape', () => {
    const mockIme = new MockChromeInputIme();
    const engine = new ImeEngine(mockIme, createStubConverter());
    engine.onActivate(ENGINE_ID);
    engine.onFocus({ contextID: 2 });

    for (const ch of 'henkan') {
      engine.handleKeyEvent({ type: 'keydown', key: ch, code: `Key${ch.toUpperCase()}` });
    }
    expect(mockIme.lastComposition?.text).toBe('へんかn');

    // Enter flushes trailing 'n' -> 'ん' and commits kana directly
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'Enter', code: 'Enter' })).toBe(true);
    expect(mockIme.lastCommit?.text).toBe('へんかん');
    expect(engine.state).toBe('IDLE');

    // Backspace deletes pending then kana back to IDLE
    engine.handleKeyEvent({ type: 'keydown', key: 'k', code: 'KeyK' });
    engine.handleKeyEvent({ type: 'keydown', key: 'a', code: 'KeyA' });
    expect(mockIme.lastComposition?.text).toBe('か');
    engine.handleKeyEvent({ type: 'keydown', key: 'Backspace', code: 'Backspace' });
    expect(engine.state).toBe('IDLE');

    // Escape clears composition back to IDLE
    engine.handleKeyEvent({ type: 'keydown', key: 'a', code: 'KeyA' });
    expect(engine.state).toBe('COMPOSING');
    engine.handleKeyEvent({ type: 'keydown', key: 'Escape', code: 'Escape' });
    expect(engine.state).toBe('IDLE');
  });

  it('handles CONVERTING: Space/Arrow cycling, Shift+Space, segment move, number/click select, Enter commit, Escape/Backspace cancel', () => {
    const mockIme = new MockChromeInputIme();
    const engine = new ImeEngine(mockIme, createStubConverter());
    engine.onActivate(ENGINE_ID);
    engine.onFocus({ contextID: 3 });

    for (const ch of 'kyouhaiitenkidesu') {
      engine.handleKeyEvent({ type: 'keydown', key: ch, code: `Key${ch.toUpperCase()}` });
    }

    // Space -> CONVERTING
    expect(engine.handleKeyEvent({ type: 'keydown', key: ' ', code: 'Space' })).toBe(true);
    expect(engine.state).toBe('CONVERTING');
    expect(mockIme.lastComposition?.text).toBe('今日はいい天気です');
    expect(mockIme.lastComposition?.segments).toEqual([
      { start: 0, end: 3, style: 'doubleUnderline' },
      { start: 3, end: 9, style: 'underline' },
    ]);

    // Cycle segment 0 candidate forward (Space) and backward (Shift+Space)
    engine.handleKeyEvent({ type: 'keydown', key: ' ', code: 'Space' });
    expect(mockIme.lastComposition?.text).toBe('きょうはいい天気です');
    engine.handleKeyEvent({ type: 'keydown', key: ' ', code: 'Space', shiftKey: true });
    expect(mockIme.lastComposition?.text).toBe('今日はいい天気です');

    // Move right to segment 1 and pick candidate #2 with ArrowDown
    engine.handleKeyEvent({ type: 'keydown', key: 'ArrowRight', code: 'ArrowRight' });
    expect(engine.currentFocusedSegmentIndex).toBe(1);
    expect(mockIme.lastComposition?.segments).toEqual([
      { start: 0, end: 3, style: 'underline' },
      { start: 3, end: 9, style: 'doubleUnderline' },
    ]);
    engine.handleKeyEvent({ type: 'keydown', key: 'ArrowDown', code: 'ArrowDown' });
    expect(mockIme.lastComposition?.text).toBe('今日は良い天気です');

    // Select candidate #3 with key '3'
    engine.handleKeyEvent({ type: 'keydown', key: '3', code: 'Digit3' });
    expect(mockIme.lastComposition?.text).toBe('今日は好い天気です');

    // Select candidate #2 via onCandidateClicked
    engine.onCandidateClicked(ENGINE_ID, 1, 'left');
    expect(mockIme.lastComposition?.text).toBe('今日は良い天気です');

    // Move back left to segment 0
    engine.handleKeyEvent({ type: 'keydown', key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(engine.currentFocusedSegmentIndex).toBe(0);

    // Cancel with Escape -> back to COMPOSING with original reading
    engine.handleKeyEvent({ type: 'keydown', key: 'Escape', code: 'Escape' });
    expect(engine.state).toBe('COMPOSING');
    expect(mockIme.lastComposition?.text).toBe('きょうはいいてんきです');

    // Convert again and commit with Enter
    engine.handleKeyEvent({ type: 'keydown', key: ' ', code: 'Space' });
    engine.handleKeyEvent({ type: 'keydown', key: 'Enter', code: 'Enter' });
    expect(mockIme.lastCommit?.text).toBe('今日はいい天気です');
    expect(engine.state).toBe('IDLE');
  });

  it('supports HIRAGANA <-> DIRECT mode switching via menu items and JIS/US keys, and passes through modifiers', () => {
    const mockIme = new MockChromeInputIme();
    const engine = new ImeEngine(mockIme, createStubConverter());
    engine.onActivate(ENGINE_ID);
    engine.onFocus({ contextID: 4 });

    expect(mockIme.lastMenu?.items.find((i) => i.id === MENU_ITEM_HIRAGANA)?.checked).toBe(true);

    // Switch to DIRECT via menu
    engine.onMenuItemActivated(ENGINE_ID, MENU_ITEM_DIRECT);
    expect(engine.mode).toBe('DIRECT');
    expect(mockIme.lastMenu?.items.find((i) => i.id === MENU_ITEM_DIRECT)?.checked).toBe(true);
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'a', code: 'KeyA' })).toBe(false);

    // Switch back to HIRAGANA via JIS Henkan key
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'Henkan', code: 'Convert' })).toBe(true);
    expect(engine.mode).toBe('HIRAGANA');

    // Toggle to DIRECT via ZenkakuHankaku
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'ZenkakuHankaku', code: 'Backquote' })).toBe(true);
    expect(engine.mode).toBe('DIRECT');

    // Toggle back via US fallback Alt+Backquote
    expect(
      engine.handleKeyEvent({ type: 'keydown', key: '`', code: 'Backquote', altKey: true })
    ).toBe(true);
    expect(engine.mode).toBe('HIRAGANA');

    // OS / browser shortcuts pass through unhandled
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'c', code: 'KeyC', ctrlKey: true })).toBe(false);
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'Tab', code: 'Tab', altKey: true })).toBe(false);
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'l', code: 'KeyL', metaKey: true })).toBe(false);
    // keyup always passes through
    expect(engine.handleKeyEvent({ type: 'keyup', key: 'a', code: 'KeyA' })).toBe(false);
  });
});

describe('background.ts async onKeyEvent wiring & fault tolerance', () => {
  it('registers onKeyEvent with ["async"] and guarantees keyEventHandled even on exceptions', async () => {
    const mockIme = new MockChromeInputIme();
    const throwingConverter: MozcConverter = {
      convert() {
        throw new Error('simulated wasm trap');
      },
      predict() {
        throw new Error('simulated predict trap');
      },
    };
    const provider: ConverterProvider = {
      warmup: vi.fn(),
      getConverter: async () => throwingConverter,
      getConverterSafe: async () => throwingConverter,
      dispose: vi.fn(),
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const controller = setupImeBackground(mockIme, provider);
      expect(mockIme.onKeyEvent.listeners[0]?.extraInfoSpec).toEqual(['async']);

      mockIme.onActivate.emit(ENGINE_ID, 'normal');
      mockIme.onFocus.emit({ contextID: 10 });

      // keyup fast-path returns handled = false immediately
      const upReq = mockIme.dispatchKey(ENGINE_ID, 'a', { type: 'keyup' });
      expect(mockIme.handledEvents.find((e) => e.requestId === upReq)).toEqual({
        requestId: upReq,
        response: false,
      });

      // Ctrl+C fast-path returns handled = false immediately
      const copyReq = mockIme.dispatchKey(ENGINE_ID, 'c', { ctrlKey: true });
      expect(mockIme.handledEvents.find((e) => e.requestId === copyReq)).toEqual({
        requestId: copyReq,
        response: false,
      });

      // Key that triggers predict() throwing an exception still acknowledges keyEventHandled(reqId, false)
      const failReq = mockIme.dispatchKey(ENGINE_ID, 'a');
      await controller.waitForPendingEvents();
      expect(mockIme.handledEvents.find((e) => e.requestId === failReq)).toEqual({
        requestId: failReq,
        response: false,
      });
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('queues rapid keystrokes in FIFO order while awaiting delayed Wasm init and falls back safely if init fails', async () => {
    const mockIme = new MockChromeInputIme();
    let resolveConverter!: (c: MozcConverter | null) => void;
    const delayedPromise = new Promise<MozcConverter | null>((resolve) => {
      resolveConverter = resolve;
    });

    const provider: ConverterProvider = {
      warmup: vi.fn(),
      getConverter: async () => createStubConverter(),
      getConverterSafe: vi.fn(() => delayedPromise),
      dispose: vi.fn(),
    };

    const controller = setupImeBackground(mockIme, provider);
    mockIme.onActivate.emit(ENGINE_ID, 'normal');
    mockIme.onFocus.emit({ contextID: 20 });

    // Fire multiple keys before Wasm resolves
    const r1 = mockIme.dispatchKey(ENGINE_ID, 'k');
    const r2 = mockIme.dispatchKey(ENGINE_ID, 'a');
    const r3 = mockIme.dispatchKey(ENGINE_ID, 'Enter');

    // Resolve with null (simulating Wasm init failure -> safe kana fallback)
    resolveConverter(null);
    await controller.waitForPendingEvents();

    expect(mockIme.handledEvents.find((e) => e.requestId === r1)?.response).toBe(true);
    expect(mockIme.handledEvents.find((e) => e.requestId === r2)?.response).toBe(true);
    expect(mockIme.handledEvents.find((e) => e.requestId === r3)?.response).toBe(true);
    expect(mockIme.lastCommit?.text).toBe('か');
  });

  it('clears state safely on onReset, onBlur, onDeactivated and reverts CONVERTING on Backspace', () => {
    const mockIme = new MockChromeInputIme();
    const engine = new ImeEngine(mockIme, createStubConverter());
    engine.onActivate(ENGINE_ID);
    engine.onFocus({ contextID: 30 });

    for (const ch of 'henkan') {
      engine.handleKeyEvent({ type: 'keydown', key: ch, code: `Key${ch.toUpperCase()}` });
    }
    engine.handleKeyEvent({ type: 'keydown', key: ' ', code: 'Space' });
    expect(engine.state).toBe('CONVERTING');

    // Backspace in CONVERTING reverts to COMPOSING with original reading
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'Backspace', code: 'Backspace' })).toBe(true);
    expect(engine.state).toBe('COMPOSING');
    expect(mockIme.lastComposition?.text).toBe('へんかん');

    // onReset clears active composition back to IDLE
    engine.onReset(ENGINE_ID);
    expect(engine.state).toBe('IDLE');

    // onBlur clears contextID so subsequent keys pass through
    engine.onBlur(30);
    expect(engine.activeContextID).toBeNull();
    expect(engine.handleKeyEvent({ type: 'keydown', key: 'a', code: 'KeyA' })).toBe(false);

    // onDeactivated clears engineID
    engine.onDeactivated(ENGINE_ID);
    expect(engine.activeEngineID).toBeNull();
  });

  it('shares a single init promise in MozcWasmLoader under concurrent calls and recovers after failure', async () => {
    const { MozcWasmLoader } = await import('../../extension/src/wasm_loader.js');
    let failNext = true;
    const fetchBytes = vi.fn(async (url: string) => {
      if (failNext) {
        throw new Error(`network error for ${url}`);
      }
      return new Uint8Array([1, 2, 3]);
    });

    const loader = new MozcWasmLoader({
      getAssetUrl: (p) => `chrome-extension://test/${p}`,
      fetchBytes,
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // Concurrent calls during failure share the single attempt (2 asset fetches total, not 4)
      const [c1, c2] = await Promise.all([loader.getConverterSafe(), loader.getConverterSafe()]);
      expect(c1).toBeNull();
      expect(c2).toBeNull();
      expect(fetchBytes).toHaveBeenCalledTimes(2);

      // Next call retries cleanly (promise was cleared on failure)
      failNext = false;
      await expect(loader.getConverter()).rejects.toThrow(); // invalid wasm bytes, but did retry fetch
      expect(fetchBytes).toHaveBeenCalledTimes(4);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
