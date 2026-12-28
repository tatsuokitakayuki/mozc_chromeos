export interface ConversionSegment {
  key: string;
  candidates: string[];
}

export interface ConvertResult {
  segments: ConversionSegment[];
}

export interface InitOptions {
  wasmBinary?: ArrayBuffer | Uint8Array;
  locateFile?: (path: string, prefix: string) => string;
}

export declare class MozcWasmEngine {
  init(dictBytes: Uint8Array, options?: InitOptions): Promise<void>;
  convert(reading: string): ConvertResult;
  predict(reading: string): string[];
  dispose(): void;
  readonly isInitialized: boolean;
}

export declare function init(dictBytes: Uint8Array, options?: InitOptions): Promise<void>;
export declare function convert(reading: string): ConvertResult;
export declare function predict(reading: string): string[];
export declare function dispose(): void;
