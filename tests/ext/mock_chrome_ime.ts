import type {
  ImeClearCompositionParams,
  ImeCommitTextParams,
  ImeContext,
  ImeKeyEvent,
  ImeMenuParameters,
  ImeSetCandidatesParams,
  ImeSetCandidateWindowPropertiesParams,
  ImeSetCompositionParams,
  ImeSetCursorPositionParams,
} from '../../extension/src/chrome_ime.js';
import type { ChromeImeEvent, ChromeInputImeHost } from '../../extension/src/background.js';

class MockEvent<T extends (...args: never[]) => void> implements ChromeImeEvent<T> {
  listeners: Array<{ callback: T; extraInfoSpec?: string[] }> = [];

  addListener(callback: T, extraInfoSpec?: string[]): void {
    this.listeners.push({ callback, extraInfoSpec });
  }

  emit(...args: Parameters<T>): void {
    for (const l of this.listeners) {
      l.callback(...args);
    }
  }
}

export class MockChromeInputIme implements ChromeInputImeHost {
  readonly onActivate = new MockEvent<(engineID: string, screen: string) => void>();
  readonly onDeactivated = new MockEvent<(engineID: string) => void>();
  readonly onFocus = new MockEvent<(context: ImeContext) => void>();
  readonly onBlur = new MockEvent<(contextID: number) => void>();
  readonly onReset = new MockEvent<(engineID: string) => void>();
  readonly onCandidateClicked = new MockEvent<
    (engineID: string, candidateID: number, button: string) => void
  >();
  readonly onMenuItemActivated = new MockEvent<(engineID: string, name: string) => void>();
  readonly onKeyEvent = new MockEvent<
    (engineID: string, keyData: ImeKeyEvent, requestId?: string) => void
  >();

  readonly compositions: ImeSetCompositionParams[] = [];
  readonly clearedCompositions: ImeClearCompositionParams[] = [];
  readonly commits: ImeCommitTextParams[] = [];
  readonly candidatesUpdates: ImeSetCandidatesParams[] = [];
  readonly windowPropsUpdates: ImeSetCandidateWindowPropertiesParams[] = [];
  readonly cursorUpdates: ImeSetCursorPositionParams[] = [];
  readonly menuUpdates: ImeMenuParameters[] = [];
  readonly handledEvents: Array<{ requestId: string; response: boolean }> = [];

  private nextRequestSeq = 1;

  setComposition(parameters: ImeSetCompositionParams): void {
    this.compositions.push(structuredClone(parameters));
  }

  clearComposition(parameters: ImeClearCompositionParams): void {
    this.clearedCompositions.push(structuredClone(parameters));
  }

  commitText(parameters: ImeCommitTextParams): void {
    this.commits.push(structuredClone(parameters));
  }

  setCandidates(parameters: ImeSetCandidatesParams): void {
    this.candidatesUpdates.push(structuredClone(parameters));
  }

  setCandidateWindowProperties(parameters: ImeSetCandidateWindowPropertiesParams): void {
    this.windowPropsUpdates.push(structuredClone(parameters));
  }

  setCursorPosition(parameters: ImeSetCursorPositionParams): void {
    this.cursorUpdates.push(structuredClone(parameters));
  }

  setMenuItems(parameters: ImeMenuParameters): void {
    this.menuUpdates.push(structuredClone(parameters));
  }

  keyEventHandled(requestId: string, response: boolean): void {
    this.handledEvents.push({ requestId, response });
  }

  dispatchKey(
    engineID: string,
    key: string,
    overrides: Partial<ImeKeyEvent> = {}
  ): string {
    const requestId = overrides.requestId ?? `req-${this.nextRequestSeq++}`;
    const event: ImeKeyEvent = {
      type: 'keydown',
      requestId,
      key,
      code: overrides.code ?? keyToDefaultCode(key),
      ...overrides,
    };
    this.onKeyEvent.emit(engineID, event, requestId);
    return requestId;
  }

  get lastComposition(): ImeSetCompositionParams | undefined {
    return this.compositions.at(-1);
  }

  get lastCandidates(): ImeSetCandidatesParams | undefined {
    return this.candidatesUpdates.at(-1);
  }

  get lastCommit(): ImeCommitTextParams | undefined {
    return this.commits.at(-1);
  }

  get lastMenu(): ImeMenuParameters | undefined {
    return this.menuUpdates.at(-1);
  }
}

function keyToDefaultCode(key: string): string {
  if (key === ' ') return 'Space';
  if (key.length === 1 && key >= 'a' && key <= 'z') return `Key${key.toUpperCase()}`;
  if (key.length === 1 && key >= 'A' && key <= 'Z') return `Key${key}`;
  if (key.length === 1 && key >= '0' && key <= '9') return `Digit${key}`;
  return key;
}
