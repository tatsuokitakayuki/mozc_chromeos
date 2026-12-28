import type { ConvertResult } from '../../wasm/src/index.js';

export interface MozcConverter {
  convert(reading: string): ConvertResult;
  predict(reading: string): string[];
}

export interface ImeKeyEvent {
  type: 'keydown' | 'keyup';
  requestId?: string;
  extensionId?: string;
  key: string;
  code: string;
  keyCode?: number;
  altKey?: boolean;
  altgrKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  capsLock?: boolean;
  metaKey?: boolean;
}

export interface ImeContext {
  contextID: number;
  type?: string;
}

export interface ImeCompositionSegment {
  start: number;
  end: number;
  style: 'underline' | 'doubleUnderline' | 'noUnderline';
}

export interface ImeSetCompositionParams {
  contextID: number;
  text: string;
  selectionStart?: number;
  selectionEnd?: number;
  cursor: number;
  segments?: ImeCompositionSegment[];
}

export interface ImeClearCompositionParams {
  contextID: number;
}

export interface ImeCommitTextParams {
  contextID: number;
  text: string;
}

export interface ImeCandidate {
  candidate: string;
  id: number;
  parentId?: number;
  label?: string;
  annotation?: string;
}

export interface ImeSetCandidatesParams {
  contextID: number;
  candidates: ImeCandidate[];
}

export interface ImeCandidateWindowProperties {
  cursorVisible?: boolean;
  vertical?: boolean;
  pageSize?: number;
  auxiliaryText?: string;
  auxiliaryTextVisible?: boolean;
  visible?: boolean;
  windowPosition?: 'cursor' | 'composition';
}

export interface ImeSetCandidateWindowPropertiesParams {
  engineID: string;
  properties: ImeCandidateWindowProperties;
}

export interface ImeSetCursorPositionParams {
  contextID: number;
  candidateID: number;
}

export interface ImeMenuItem {
  id: string;
  label?: string;
  style?: 'check' | 'radio' | 'separator';
  visible?: boolean;
  checked?: boolean;
  enabled?: boolean;
}

export interface ImeMenuParameters {
  engineID: string;
  items: ImeMenuItem[];
}

export interface ImeApi {
  setComposition(parameters: ImeSetCompositionParams): void | Promise<unknown>;
  clearComposition(parameters: ImeClearCompositionParams): void | Promise<unknown>;
  commitText(parameters: ImeCommitTextParams): void | Promise<unknown>;
  setCandidates(parameters: ImeSetCandidatesParams): void | Promise<unknown>;
  setCandidateWindowProperties(
    parameters: ImeSetCandidateWindowPropertiesParams
  ): void | Promise<unknown>;
  setCursorPosition(parameters: ImeSetCursorPositionParams): void | Promise<unknown>;
  setMenuItems(parameters: ImeMenuParameters): void | Promise<unknown>;
  keyEventHandled(requestId: string, response: boolean): void;
}
