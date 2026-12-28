import type { ImeApi, ImeContext, ImeKeyEvent } from './chrome_ime.js';
import { ImeEngine, isPassthroughModifierShortcut } from './ime_engine.js';
import { MozcWasmLoader, type ConverterProvider } from './wasm_loader.js';

export interface ChromeImeEvent<T extends (...args: never[]) => void> {
  addListener(callback: T, extraInfoSpec?: string[]): void;
}

export interface ChromeInputImeHost extends ImeApi {
  onActivate: ChromeImeEvent<(engineID: string, screen: string) => void>;
  onDeactivated: ChromeImeEvent<(engineID: string) => void>;
  onFocus: ChromeImeEvent<(context: ImeContext) => void>;
  onBlur: ChromeImeEvent<(contextID: number) => void>;
  onReset: ChromeImeEvent<(engineID: string) => void>;
  onCandidateClicked: ChromeImeEvent<
    (engineID: string, candidateID: number, button: string) => void
  >;
  onMenuItemActivated: ChromeImeEvent<(engineID: string, name: string) => void>;
  onKeyEvent: ChromeImeEvent<
    (engineID: string, keyData: ImeKeyEvent, requestId?: string) => void
  >;
}

export interface BackgroundController {
  readonly imeEngine: ImeEngine;
  waitForPendingEvents(): Promise<void>;
}

/**
 * Wires Chrome's `chrome.input.ime` lifecycle and async key event listeners
 * to `ImeEngine` and a lazy `ConverterProvider`.
 */
export function setupImeBackground(
  imeHost: ChromeInputImeHost,
  converterProvider: ConverterProvider
): BackgroundController {
  const imeEngine = new ImeEngine(imeHost, null);

  // Serialize async key handling in FIFO order so rapid typing during cold Wasm
  // initialization never reorders keystrokes.
  let eventQueue: Promise<void> = Promise.resolve();

  const enqueue = (task: () => Promise<void>): void => {
    eventQueue = eventQueue.then(task, task);
  };

  imeHost.onActivate.addListener((engineID) => {
    imeEngine.onActivate(engineID);
    converterProvider.warmup();
  });

  imeHost.onDeactivated.addListener((engineID) => {
    imeEngine.onDeactivated(engineID);
  });

  imeHost.onFocus.addListener((context) => {
    imeEngine.onFocus(context);
    converterProvider.warmup();
  });

  imeHost.onBlur.addListener((contextID) => {
    imeEngine.onBlur(contextID);
  });

  imeHost.onReset.addListener((engineID) => {
    imeEngine.onReset(engineID);
  });

  imeHost.onCandidateClicked.addListener((engineID, candidateID, button) => {
    enqueue(async () => {
      try {
        imeEngine.onCandidateClicked(engineID, candidateID, button);
      } catch (err) {
        console.error('[mozc_chromeos] onCandidateClicked error:', err);
      }
    });
  });

  imeHost.onMenuItemActivated.addListener((engineID, name) => {
    enqueue(async () => {
      try {
        imeEngine.onMenuItemActivated(engineID, name);
      } catch (err) {
        console.error('[mozc_chromeos] onMenuItemActivated error:', err);
      }
    });
  });

  // Register onKeyEvent with ["async"] so we can await Wasm initialization
  // without blocking Chrome's synchronous event dispatch, and ALWAYS acknowledge
  // every event via keyEventHandled(requestId, handled).
  imeHost.onKeyEvent.addListener(
    (_engineID, keyData, requestId) => {
      const reqId = requestId ?? keyData.requestId ?? '';

      // Fast path: non-keydown events, unfocused context, or OS/browser shortcuts
      // return handled = false immediately without waiting on Wasm or the queue.
      if (
        keyData.type !== 'keydown' ||
        imeEngine.activeContextID === null ||
        isPassthroughModifierShortcut(keyData)
      ) {
        imeHost.keyEventHandled(reqId, false);
        return;
      }

      enqueue(async () => {
        let handled = false;
        try {
          const converter = await converterProvider.getConverterSafe();
          imeEngine.setConverter(converter);
          handled = imeEngine.handleKeyEvent(keyData);
        } catch (err) {
          console.error('[mozc_chromeos] onKeyEvent error:', err);
          handled = false;
        } finally {
          imeHost.keyEventHandled(reqId, handled);
        }
      });
    },
    ['async']
  );

  return {
    imeEngine,
    waitForPendingEvents: () => eventQueue,
  };
}

// Auto-register when executed inside the ChromeOS MV3 Service Worker runtime.
if (typeof chrome !== 'undefined' && chrome.input && chrome.input.ime) {
  const host = chrome.input.ime as unknown as ChromeInputImeHost;
  setupImeBackground(host, new MozcWasmLoader());
}
