import { MozcWasmEngine } from '../../wasm/src/index.js';
import type { MozcConverter } from './chrome_ime.js';

const CACHE_NAME = 'mozc-chromeos-assets-v1';

export interface AssetFetcher {
  getAssetUrl(path: string): string;
  fetchBytes(url: string): Promise<Uint8Array>;
}

async function fetchBytesWithCache(url: string): Promise<Uint8Array> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        return new Uint8Array(await cached.arrayBuffer());
      }
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
      }
      try {
        await cache.put(url, response.clone());
      } catch {
        // Cache API may reject chrome-extension:// URLs on some Chrome versions; ignore.
      }
      return new Uint8Array(await response.arrayBuffer());
    } catch {
      // Fall back to direct fetch if Cache API is unavailable.
    }
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export function createChromeAssetFetcher(): AssetFetcher {
  return {
    getAssetUrl(path: string): string {
      return chrome.runtime.getURL(path);
    },
    fetchBytes: fetchBytesWithCache,
  };
}

export interface ConverterProvider {
  warmup(): void;
  getConverter(): Promise<MozcConverter>;
  getConverterSafe(): Promise<MozcConverter | null>;
  dispose(): void;
}

/**
 * Promise-sharing lazy singleton loader for MozcWasmEngine inside MV3 Service Worker.
 * Ensures mozc_core.wasm and mozc.data are fetched and initialized only once per
 * worker lifetime even under concurrent keystrokes.
 */
export class MozcWasmLoader implements ConverterProvider {
  private readonly fetcher: AssetFetcher;
  private initPromise: Promise<MozcWasmEngine> | null = null;
  private engine: MozcWasmEngine | null = null;

  constructor(fetcher: AssetFetcher = createChromeAssetFetcher()) {
    this.fetcher = fetcher;
  }

  warmup(): void {
    void this.getConverterSafe();
  }

  async getConverter(): Promise<MozcWasmEngine> {
    if (this.engine && this.engine.isInitialized) {
      return this.engine;
    }
    if (!this.initPromise) {
      this.initPromise = this.loadInternal().catch((err) => {
        // Clear failed promise so subsequent attempts can recover.
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  async getConverterSafe(): Promise<MozcConverter | null> {
    try {
      return await this.getConverter();
    } catch (err) {
      console.error('[mozc_chromeos] Failed to initialize Mozc Wasm engine:', err);
      return null;
    }
  }

  dispose(): void {
    if (this.engine) {
      this.engine.dispose();
      this.engine = null;
    }
    this.initPromise = null;
  }

  private async loadInternal(): Promise<MozcWasmEngine> {
    const wasmUrl = this.fetcher.getAssetUrl('mozc_core.wasm');
    const dictUrl = this.fetcher.getAssetUrl('mozc.data');

    const [wasmBinary, dictBytes] = await Promise.all([
      this.fetcher.fetchBytes(wasmUrl),
      this.fetcher.fetchBytes(dictUrl),
    ]);

    const engine = new MozcWasmEngine();
    await engine.init(dictBytes, {
      wasmBinary,
      locateFile: (path: string) => this.fetcher.getAssetUrl(path),
    });

    this.engine = engine;
    return engine;
  }
}
