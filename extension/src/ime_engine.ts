import type {
  ImeApi,
  ImeCandidate,
  ImeCompositionSegment,
  ImeContext,
  ImeKeyEvent,
  MozcConverter,
} from './chrome_ime.js';
import { RomajiBuffer } from './romaji.js';

export type ImeState = 'IDLE' | 'COMPOSING' | 'CONVERTING';
export type InputMode = 'HIRAGANA' | 'DIRECT';

export const MENU_ITEM_HIRAGANA = 'mode_hiragana';
export const MENU_ITEM_DIRECT = 'mode_direct';

const PAGE_SIZE = 9;
const MAX_PREDICTIONS = 9;

interface ConversionSegmentState {
  key: string;
  candidates: string[];
  selectedIndex: number;
}

const PRINTABLE_ASCII_RE = /^[a-zA-Z0-9,\.\-\[\]\/?!']$/;

/**
 * Returns true if the key event represents an IME mode switch key (JIS dedicated
 * keys or US-layout fallback shortcuts). Used by the Service Worker fast path to
 * avoid letting IME switch keys bypass the state machine.
 */
export function isImeModeToggleKey(event: ImeKeyEvent): boolean {
  const k = event.key;
  const code = event.code;

  // Dedicated JIS / Japanese keyboard keys
  if (
    k === 'ZenkakuHankaku' ||
    k === 'Zenkaku' ||
    k === 'Hankaku' ||
    k === 'Alphanumeric' ||
    k === 'Eisu' ||
    k === 'Hiragana' ||
    k === 'Katakana' ||
    k === 'HiraganaKatakana' ||
    k === 'KanaMode' ||
    k === 'Henkan' ||
    k === 'Convert' ||
    k === 'Muhenkan' ||
    k === 'NonConvert' ||
    k === 'Lang1' ||
    k === 'Lang2' ||
    code === 'Lang1' ||
    code === 'Lang2' ||
    code === 'Convert' ||
    code === 'NonConvert' ||
    code === 'KanaMode'
  ) {
    return true;
  }

  // US-layout fallback: Alt+` (Backquote)
  if (event.altKey && !event.ctrlKey && !event.metaKey && (code === 'Backquote' || k === '`')) {
    return true;
  }

  // US-layout fallback: Ctrl+Shift+Space
  if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && (code === 'Space' || k === ' ')) {
    return true;
  }

  return false;
}

/**
 * Returns true if the key event is an OS/browser shortcut that the IME should
 * immediately pass through as unhandled (`handled = false`).
 */
export function isPassthroughModifierShortcut(event: ImeKeyEvent): boolean {
  if (isImeModeToggleKey(event)) {
    return false;
  }
  return Boolean(event.ctrlKey || event.altKey || event.metaKey);
}

export class ImeEngine {
  private readonly api: ImeApi;
  private converter: MozcConverter | null;

  private engineID: string | null = null;
  private contextID: number | null = null;
  private _state: ImeState = 'IDLE';
  private _mode: InputMode = 'HIRAGANA';

  private readonly romaji = new RomajiBuffer();
  private predictions: string[] = [];
  private predictionIndex = 0;

  private segments: ConversionSegmentState[] = [];
  private focusedSegmentIndex = 0;
  private originalReading = '';

  constructor(api: ImeApi, converter: MozcConverter | null = null) {
    this.api = api;
    this.converter = converter;
  }

  setConverter(converter: MozcConverter | null): void {
    this.converter = converter;
  }

  get state(): ImeState {
    return this._state;
  }

  get mode(): InputMode {
    return this._mode;
  }

  get activeEngineID(): string | null {
    return this.engineID;
  }

  get activeContextID(): number | null {
    return this.contextID;
  }

  get currentPredictions(): readonly string[] {
    return this.predictions;
  }

  get currentSegments(): readonly ConversionSegmentState[] {
    return this.segments;
  }

  get currentFocusedSegmentIndex(): number {
    return this.focusedSegmentIndex;
  }

  onActivate(engineID: string): void {
    this.engineID = engineID;
    this.resetInternalState(false);
    this.updateMenuItems();
  }

  onDeactivated(engineID: string): void {
    if (this.engineID === engineID) {
      this.resetInternalState(true);
      this.engineID = null;
      this.contextID = null;
    }
  }

  onFocus(context: ImeContext): void {
    this.contextID = context.contextID;
    this.resetInternalState(false);
  }

  onBlur(contextID: number): void {
    if (this.contextID === contextID) {
      this.resetInternalState(false);
      this.contextID = null;
    }
  }

  onReset(_engineID: string): void {
    this.resetInternalState(true);
  }

  onMenuItemActivated(engineID: string, name: string): void {
    this.engineID = engineID;
    if (name === MENU_ITEM_HIRAGANA) {
      this.setMode('HIRAGANA');
    } else if (name === MENU_ITEM_DIRECT) {
      this.setMode('DIRECT');
    }
  }

  onCandidateClicked(_engineID: string, candidateID: number, button: string): void {
    if (button !== 'left' || this.contextID === null) {
      return;
    }

    if (this._state === 'COMPOSING') {
      if (candidateID >= 0 && candidateID < this.predictions.length) {
        this.commitAndReset(this.predictions[candidateID]);
      }
      return;
    }

    if (this._state === 'CONVERTING') {
      const seg = this.segments[this.focusedSegmentIndex];
      if (seg && candidateID >= 0 && candidateID < seg.candidates.length) {
        seg.selectedIndex = candidateID;
        this.renderConverting();
      }
    }
  }

  /**
   * Processes a single keyboard event and returns `handled` boolean.
   */
  handleKeyEvent(event: ImeKeyEvent): boolean {
    if (event.type !== 'keydown') {
      return false;
    }
    if (this.contextID === null) {
      return false;
    }

    // 1. Mode toggle shortcuts (JIS keys or US fallback)
    if (isImeModeToggleKey(event)) {
      return this.handleModeToggleKey(event);
    }

    // 2. OS / browser shortcuts with Ctrl / Alt / Meta pass through immediately
    if (isPassthroughModifierShortcut(event)) {
      return false;
    }

    // 3. Direct alphanumeric mode passes all normal keys through
    if (this._mode === 'DIRECT') {
      return false;
    }

    if (this._state === 'CONVERTING') {
      return this.handleConvertingKey(event);
    }

    if (this._state === 'COMPOSING') {
      return this.handleComposingKey(event);
    }

    return this.handleIdleKey(event);
  }

  private handleModeToggleKey(event: ImeKeyEvent): boolean {
    const k = event.key;
    const code = event.code;

    // Dedicated "switch to Direct" keys
    if (
      k === 'Alphanumeric' ||
      k === 'Eisu' ||
      k === 'Muhenkan' ||
      k === 'NonConvert' ||
      k === 'Lang2' ||
      code === 'NonConvert' ||
      code === 'Lang2'
    ) {
      this.setMode('DIRECT');
      return true;
    }

    // Dedicated "switch to Hiragana" keys
    if (
      k === 'Henkan' ||
      k === 'Convert' ||
      k === 'Hiragana' ||
      k === 'KanaMode' ||
      k === 'Lang1' ||
      code === 'Convert' ||
      code === 'KanaMode' ||
      code === 'Lang1'
    ) {
      // If already in HIRAGANA and currently COMPOSING, treat Henkan/Convert like Space conversion.
      if (this._mode === 'HIRAGANA' && this._state === 'COMPOSING' && (k === 'Henkan' || k === 'Convert' || code === 'Convert')) {
        return this.startConversion();
      }
      this.setMode('HIRAGANA');
      return true;
    }

    // Toggle keys: ZenkakuHankaku, Hankaku, Zenkaku, HiraganaKatakana, Alt+`, Ctrl+Shift+Space
    this.setMode(this._mode === 'HIRAGANA' ? 'DIRECT' : 'HIRAGANA');
    return true;
  }

  private setMode(nextMode: InputMode): void {
    if (this._mode === nextMode) {
      this.updateMenuItems();
      return;
    }

    // Commit any active preedit cleanly when leaving HIRAGANA mode.
    if (nextMode === 'DIRECT' && this.contextID !== null) {
      if (this._state === 'CONVERTING') {
        this.commitAndReset(this.getJoinedConversionText());
      } else if (this._state === 'COMPOSING') {
        const text = this.romaji.flush();
        if (text.length > 0) {
          this.commitAndReset(text);
        } else {
          this.resetInternalState(true);
        }
      }
    }

    this._mode = nextMode;
    this.updateMenuItems();
  }

  private handleIdleKey(event: ImeKeyEvent): boolean {
    const key = event.key;
    if (key.length !== 1) {
      return false;
    }

    // In IDLE, digits and spaces pass directly through to the application.
    if (/^[0-9 ]$/.test(key)) {
      return false;
    }

    if (!PRINTABLE_ASCII_RE.test(key)) {
      return false;
    }

    this.romaji.clear();
    this.romaji.push(key);
    this._state = 'COMPOSING';
    this.renderComposing();
    return true;
  }

  private handleComposingKey(event: ImeKeyEvent): boolean {
    const key = event.key;

    if (key === ' ' || event.code === 'Space') {
      return this.startConversion();
    }

    if (key === 'Enter') {
      const committed = this.romaji.flush();
      this.commitAndReset(committed);
      return true;
    }

    if (key === 'Escape') {
      this.resetInternalState(true);
      return true;
    }

    if (key === 'Backspace') {
      this.romaji.backspace();
      if (this.romaji.isEmpty) {
        this.resetInternalState(true);
      } else {
        this.renderComposing();
      }
      return true;
    }

    if (key === 'Tab') {
      if (this.predictions.length > 0) {
        const idx = Math.min(this.predictionIndex, this.predictions.length - 1);
        this.commitAndReset(this.predictions[idx]);
        return true;
      }
      return this.startConversion();
    }

    if (key === 'ArrowDown' && this.predictions.length > 0) {
      this.predictionIndex = (this.predictionIndex + 1) % this.predictions.length;
      this.updatePredictionCursor();
      return true;
    }

    if (key === 'ArrowUp' && this.predictions.length > 0) {
      this.predictionIndex =
        (this.predictionIndex - 1 + this.predictions.length) % this.predictions.length;
      this.updatePredictionCursor();
      return true;
    }

    // Number keys 1..9 directly commit the corresponding prediction candidate when shown.
    if (key.length === 1 && key >= '1' && key <= '9' && this.predictions.length > 0) {
      const idx = Number(key) - 1;
      if (idx < this.predictions.length) {
        this.commitAndReset(this.predictions[idx]);
        return true;
      }
    }

    if (key.length === 1 && PRINTABLE_ASCII_RE.test(key)) {
      this.romaji.push(key);
      this.renderComposing();
      return true;
    }

    // Consume navigation keys during active composition rather than letting the
    // host text field move the cursor out from under the composition.
    if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') {
      return true;
    }

    return false;
  }

  private startConversion(): boolean {
    const reading = this.romaji.flush();
    if (reading.length === 0) {
      this.resetInternalState(true);
      return true;
    }

    this.originalReading = reading;
    const rawResult = this.converter ? this.converter.convert(reading) : { segments: [] };

    const builtSegments: ConversionSegmentState[] = [];
    for (const seg of rawResult.segments) {
      const cands = seg.candidates.length > 0 ? [...seg.candidates] : [seg.key];
      builtSegments.push({
        key: seg.key,
        candidates: cands,
        selectedIndex: 0,
      });
    }

    // Fallback when converter is unavailable or returned empty segments: never crash.
    if (builtSegments.length === 0) {
      builtSegments.push({
        key: reading,
        candidates: [reading],
        selectedIndex: 0,
      });
    }

    this.segments = builtSegments;
    this.focusedSegmentIndex = 0;
    this.predictions = [];
    this.predictionIndex = 0;
    this._state = 'CONVERTING';
    this.renderConverting();
    return true;
  }

  private handleConvertingKey(event: ImeKeyEvent): boolean {
    const key = event.key;
    const seg = this.segments[this.focusedSegmentIndex];
    if (!seg) {
      this.resetInternalState(true);
      return true;
    }

    if (key === ' ' || event.code === 'Space') {
      if (event.shiftKey) {
        seg.selectedIndex =
          (seg.selectedIndex - 1 + seg.candidates.length) % seg.candidates.length;
      } else {
        seg.selectedIndex = (seg.selectedIndex + 1) % seg.candidates.length;
      }
      this.renderConverting();
      return true;
    }

    if (key === 'ArrowDown') {
      seg.selectedIndex = (seg.selectedIndex + 1) % seg.candidates.length;
      this.renderConverting();
      return true;
    }

    if (key === 'ArrowUp') {
      seg.selectedIndex =
        (seg.selectedIndex - 1 + seg.candidates.length) % seg.candidates.length;
      this.renderConverting();
      return true;
    }

    if (key === 'ArrowRight') {
      if (this.focusedSegmentIndex < this.segments.length - 1) {
        this.focusedSegmentIndex += 1;
        this.renderConverting();
      }
      return true;
    }

    if (key === 'ArrowLeft') {
      if (this.focusedSegmentIndex > 0) {
        this.focusedSegmentIndex -= 1;
        this.renderConverting();
      }
      return true;
    }

    if (key === 'Enter') {
      this.commitAndReset(this.getJoinedConversionText());
      return true;
    }

    if (key === 'Escape' || key === 'Backspace') {
      // Revert to COMPOSING with the original reading.
      this.segments = [];
      this.focusedSegmentIndex = 0;
      this.romaji.setKana(this.originalReading);
      this._state = 'COMPOSING';
      this.renderComposing();
      return true;
    }

    // Number keys 1..9 select the candidate on the current page.
    if (key.length === 1 && key >= '1' && key <= '9') {
      const pageStart = Math.floor(seg.selectedIndex / PAGE_SIZE) * PAGE_SIZE;
      const targetIndex = pageStart + (Number(key) - 1);
      if (targetIndex < seg.candidates.length) {
        seg.selectedIndex = targetIndex;
        this.renderConverting();
        return true;
      }
      return true;
    }

    // Typing a new printable character auto-commits the conversion and begins fresh composition.
    if (key.length === 1 && PRINTABLE_ASCII_RE.test(key)) {
      this.commitAndReset(this.getJoinedConversionText());
      return this.handleIdleKey(event);
    }

    return true;
  }

  private renderComposing(): void {
    if (this.contextID === null) {
      return;
    }
    const text = this.romaji.text;
    this.api.setComposition({
      contextID: this.contextID,
      text,
      cursor: text.length,
      selectionStart: 0,
      selectionEnd: text.length,
      segments:
        text.length > 0
          ? [{ start: 0, end: text.length, style: 'underline' }]
          : [],
    });

    const reading = this.romaji.kana;
    if (reading.length > 0 && this.converter) {
      const rawPreds = this.converter.predict(reading);
      this.predictions = rawPreds.slice(0, MAX_PREDICTIONS);
      this.predictionIndex = 0;
    } else {
      this.predictions = [];
      this.predictionIndex = 0;
    }

    if (this.predictions.length > 0) {
      const candidates: ImeCandidate[] = this.predictions.map((cand, idx) => ({
        candidate: cand,
        id: idx,
        label: String(idx + 1),
      }));
      this.setCandidateWindowVisible(true, '予測');
      this.api.setCandidates({
        contextID: this.contextID,
        candidates,
      });
      this.api.setCursorPosition({
        contextID: this.contextID,
        candidateID: this.predictionIndex,
      });
    } else {
      this.hideCandidates();
    }
  }

  private updatePredictionCursor(): void {
    if (this.contextID === null || this.predictions.length === 0) {
      return;
    }
    this.api.setCursorPosition({
      contextID: this.contextID,
      candidateID: this.predictionIndex,
    });
  }

  private renderConverting(): void {
    if (this.contextID === null || this.segments.length === 0) {
      return;
    }

    let fullText = '';
    let focusStart = 0;
    let focusEnd = 0;
    const compSegments: ImeCompositionSegment[] = [];

    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      const value = seg.candidates[seg.selectedIndex] ?? seg.key;
      const start = fullText.length;
      fullText += value;
      const end = fullText.length;
      const isFocused = i === this.focusedSegmentIndex;
      if (isFocused) {
        focusStart = start;
        focusEnd = end;
      }
      compSegments.push({
        start,
        end,
        style: isFocused ? 'doubleUnderline' : 'underline',
      });
    }

    this.api.setComposition({
      contextID: this.contextID,
      text: fullText,
      cursor: focusEnd,
      selectionStart: focusStart,
      selectionEnd: focusEnd,
      segments: compSegments,
    });

    const focused = this.segments[this.focusedSegmentIndex];
    const pageStart = Math.floor(focused.selectedIndex / PAGE_SIZE) * PAGE_SIZE;
    const pageEnd = Math.min(pageStart + PAGE_SIZE, focused.candidates.length);
    const pageCandidates: ImeCandidate[] = [];
    for (let i = pageStart; i < pageEnd; i++) {
      pageCandidates.push({
        candidate: focused.candidates[i],
        id: i,
        label: String(i - pageStart + 1),
      });
    }

    const auxText = `${focused.selectedIndex + 1}/${focused.candidates.length}`;
    this.setCandidateWindowVisible(true, auxText);
    this.api.setCandidates({
      contextID: this.contextID,
      candidates: pageCandidates,
    });
    this.api.setCursorPosition({
      contextID: this.contextID,
      candidateID: focused.selectedIndex,
    });
  }

  private getJoinedConversionText(): string {
    return this.segments
      .map((s) => s.candidates[s.selectedIndex] ?? s.key)
      .join('');
  }

  private commitAndReset(text: string): void {
    if (this.contextID !== null) {
      if (text.length > 0) {
        this.api.commitText({
          contextID: this.contextID,
          text,
        });
      }
      this.api.clearComposition({ contextID: this.contextID });
    }
    this.hideCandidates();
    this.romaji.clear();
    this.predictions = [];
    this.predictionIndex = 0;
    this.segments = [];
    this.focusedSegmentIndex = 0;
    this.originalReading = '';
    this._state = 'IDLE';
  }

  private resetInternalState(clearUi: boolean): void {
    if (clearUi && this.contextID !== null && this._state !== 'IDLE') {
      this.api.clearComposition({ contextID: this.contextID });
    }
    if (clearUi) {
      this.hideCandidates();
    }
    this.romaji.clear();
    this.predictions = [];
    this.predictionIndex = 0;
    this.segments = [];
    this.focusedSegmentIndex = 0;
    this.originalReading = '';
    this._state = 'IDLE';
  }

  private setCandidateWindowVisible(visible: boolean, auxiliaryText?: string): void {
    if (!this.engineID) {
      return;
    }
    this.api.setCandidateWindowProperties({
      engineID: this.engineID,
      properties: {
        visible,
        cursorVisible: visible,
        vertical: true,
        pageSize: PAGE_SIZE,
        auxiliaryTextVisible: Boolean(visible && auxiliaryText),
        auxiliaryText: auxiliaryText ?? '',
        windowPosition: 'cursor',
      },
    });
  }

  private hideCandidates(): void {
    this.setCandidateWindowVisible(false);
    if (this.contextID !== null) {
      this.api.setCandidates({
        contextID: this.contextID,
        candidates: [],
      });
    }
  }

  private updateMenuItems(): void {
    if (!this.engineID) {
      return;
    }
    this.api.setMenuItems({
      engineID: this.engineID,
      items: [
        {
          id: MENU_ITEM_HIRAGANA,
          label: 'ひらがな (あ)',
          style: 'radio',
          visible: true,
          checked: this._mode === 'HIRAGANA',
          enabled: true,
        },
        {
          id: MENU_ITEM_DIRECT,
          label: '直接入力 (A)',
          style: 'radio',
          visible: true,
          checked: this._mode === 'DIRECT',
          enabled: true,
        },
      ],
    });
  }
}
