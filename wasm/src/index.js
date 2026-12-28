import createMozcModule from '../dist/mozc_core.js';

/**
 * @typedef {Object} ConversionSegment
 * @property {string} key
 * @property {string[]} candidates
 */

/**
 * @typedef {Object} ConvertResult
 * @property {ConversionSegment[]} segments
 */

/**
 * @typedef {Object} InitOptions
 * @property {ArrayBuffer | Uint8Array} [wasmBinary]
 * @property {(path: string, prefix: string) => string} [locateFile]
 */

export class MozcWasmEngine {
  constructor() {
    /** @type {any} */
    this._module = null;
    this._initialized = false;
  }

  /**
   * Initializes the Mozc Wasm conversion engine from an in-memory mozc.data buffer.
   * @param {Uint8Array} dictBytes
   * @param {InitOptions} [options]
   * @returns {Promise<void>}
   */
  async init(dictBytes, options = {}) {
    if (!(dictBytes instanceof Uint8Array)) {
      throw new TypeError('dictBytes must be a Uint8Array');
    }
    if (dictBytes.byteLength === 0) {
      throw new Error('dictBytes must not be empty');
    }

    if (!this._module) {
      /** @type {Record<string, unknown>} */
      const moduleArgs = {};
      if (options.wasmBinary !== undefined) {
        const bytes =
          options.wasmBinary instanceof Uint8Array
            ? options.wasmBinary
            : new Uint8Array(options.wasmBinary);
        // Emscripten -O2 strips Module.wasmBinary when not explicitly exported,
        // whereas Module.instantiateWasm is preserved and avoids relative URL resolution
        // in bundled MV3 Service Workers.
        const compiledModule = await WebAssembly.compile(bytes);
        moduleArgs.instantiateWasm = (imports, successCallback) => {
          WebAssembly.instantiate(compiledModule, imports).then((instance) => {
            successCallback(instance, compiledModule);
          });
          return {};
        };
      }
      if (options.locateFile !== undefined) {
        moduleArgs.locateFile = options.locateFile;
      }
      this._module = await createMozcModule(moduleArgs);
    }

    const mod = this._module;
    const byteLength = dictBytes.byteLength;
    const ptr = mod._mozc_alloc(byteLength);
    if (!ptr) {
      throw new Error(`Failed to allocate ${byteLength} bytes in Wasm heap`);
    }

    mod.HEAPU8.set(dictBytes, ptr);
    // Ownership of `ptr` is transferred to mozc_init_take (freed on error or dispose).
    const rc = mod._mozc_init_take(ptr, byteLength);
    if (rc !== 0) {
      this._initialized = false;
      const errPtr = mod._mozc_last_error();
      const errMsg = errPtr ? mod.UTF8ToString(errPtr) : `error code ${rc}`;
      throw new Error(`Mozc initialization failed (${rc}): ${errMsg}`);
    }

    this._initialized = true;
  }

  /**
   * Converts a hiragana/reading string into segmented conversion candidates.
   * Returns `{ segments: [] }` safely if uninitialized or empty.
   * @param {string} reading
   * @returns {ConvertResult}
   */
  convert(reading) {
    if (!this._initialized || !this._module || typeof reading !== 'string' || reading.length === 0) {
      return { segments: [] };
    }

    const mod = this._module;
    const inputBytes = mod.lengthBytesUTF8(reading) + 1;
    const inputPtr = mod._mozc_alloc(inputBytes);
    if (!inputPtr) {
      return { segments: [] };
    }

    let resultPtr = 0;
    try {
      mod.stringToUTF8(reading, inputPtr, inputBytes);
      resultPtr = mod._mozc_convert(inputPtr);
      if (!resultPtr) {
        return { segments: [] };
      }
      const jsonStr = mod.UTF8ToString(resultPtr);
      const parsed = JSON.parse(jsonStr);
      if (!parsed || !Array.isArray(parsed.segments)) {
        return { segments: [] };
      }
      return parsed;
    } finally {
      mod._mozc_free(inputPtr);
      if (resultPtr) {
        mod._mozc_free(resultPtr);
      }
    }
  }

  /**
   * Predicts completion/conversion candidates for a reading string.
   * Returns `[]` safely if uninitialized or empty.
   * @param {string} reading
   * @returns {string[]}
   */
  predict(reading) {
    if (!this._initialized || !this._module || typeof reading !== 'string' || reading.length === 0) {
      return [];
    }

    const mod = this._module;
    const inputBytes = mod.lengthBytesUTF8(reading) + 1;
    const inputPtr = mod._mozc_alloc(inputBytes);
    if (!inputPtr) {
      return [];
    }

    let resultPtr = 0;
    try {
      mod.stringToUTF8(reading, inputPtr, inputBytes);
      resultPtr = mod._mozc_predict(inputPtr);
      if (!resultPtr) {
        return [];
      }
      const jsonStr = mod.UTF8ToString(resultPtr);
      const parsed = JSON.parse(jsonStr);
      return Array.isArray(parsed?.candidates) ? parsed.candidates : [];
    } finally {
      mod._mozc_free(inputPtr);
      if (resultPtr) {
        mod._mozc_free(resultPtr);
      }
    }
  }

  /**
   * Releases converter state and dictionary memory inside Wasm.
   */
  dispose() {
    if (this._module) {
      this._module._mozc_dispose();
    }
    this._initialized = false;
  }

  /**
   * @returns {boolean}
   */
  get isInitialized() {
    return this._initialized;
  }
}

const defaultEngine = new MozcWasmEngine();

/**
 * @param {Uint8Array} dictBytes
 * @param {InitOptions} [options]
 * @returns {Promise<void>}
 */
export async function init(dictBytes, options) {
  return defaultEngine.init(dictBytes, options);
}

/**
 * @param {string} reading
 * @returns {ConvertResult}
 */
export function convert(reading) {
  return defaultEngine.convert(reading);
}

/**
 * @param {string} reading
 * @returns {string[]}
 */
export function predict(reading) {
  return defaultEngine.predict(reading);
}

export function dispose() {
  defaultEngine.dispose();
}
