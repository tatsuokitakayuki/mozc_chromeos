# AGENTS.md

## プロジェクト概要
ChromeOS 向けの Manifest V3 拡張機能として動作する日本語 IME を実装する。
かな漢字変換エンジンには `google/mozc` の変換コアを WebAssembly (Emscripten) 化したモジュールを使用し、OS との入出力連携には `chrome.input.ime` API を使用する。

## 想定ディレクトリ構成
- `third_party/mozc/` : `google/mozc` ソース（Git submodule または取得先。ビルドキャッシュはコミット禁止）
- `wasm/` : Mozc 変換コアの C/C++ 最小ラッパー、ビルドスクリプト、生成された `.wasm` / `.js` / `mozc.data`
- `extension/` : Manifest V3 拡張機能の TypeScript ソースコード (`manifest.json`, `background.ts`, ローマ字→かな変換, IME 状態機械)
- `tests/` : Node.js 上で実行する Wasm 変換スモークテストおよび `chrome.input.ime` モックを使った単体テスト
- `dist/` : ChromeOS の `chrome://extensions` からそのまま読み込めるビルド済み拡張機能一式

## 開発フェーズの進め方（厳守）
作業は必ずフェーズ単位で区切り、指示がない限り次のフェーズへ勝手に進まないこと。

1. **フェーズ1（Mozc Wasm コア化）**
   - `wasm/` のビルドと `mozc.data` の生成、Node.js からの変換スモークテスト通過までを完了させる。
2. **フェーズ2（Manifest V3 IME 拡張機能実装）**
   - `extension/` の実装、`chrome.input.ime` モックによる単体テスト、`dist/` へのパッケージングまでを完了させる。

## 技術制約：Mozc の Wasm 化
- **IPC / GUI / スレッド依存の排除**: `google/mozc` 全体をビルドしようとしないこと。変換コア（Converter / Engine 層）とシステム辞書データ（`mozc.data`）の生成に必要なターゲットのみを対象とする。
- **最小 C/C++ ラッパー**: 外部公開するインターフェースは最小限に保つ（例: 辞書バイト列での初期化、かな文字列を受け取り文節・候補リストを JSON で返す関数、メモリ解放）。
- **Emscripten 出力条件**:
  - `-sMODULARIZE=1` および `-sEXPORT_ES6=1` を有効にし、ES Module として読み込めること。
  - `-sENVIRONMENT=worker,node` を指定し、MV3 Service Worker と Node.js テストの両方で動作させること。
  - `-sALLOW_MEMORY_GROWTH=1` を有効にすること。
  - MV3 の CSP 違反を防ぐため、`eval` や `new Function` に依存するオプション（`DYNAMIC_EXECUTION` 等）は使用しないこと。

## 技術制約：Chrome 拡張機能（Manifest V3 / `chrome.input.ime`）
- **`manifest.json` 必須設定**:
  - `manifest_version`: `3`
  - `permissions`: `["input"]`
  - `input_components`: 日本語 IME として認識される `id`, `name`, `language: "ja"`, `layouts: ["jp", "us"]` を定義すること。
  - `content_security_policy.extension_pages`: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'` を明示すること。
- **Service Worker ライフサイクル対策**:
  - MV3 の Service Worker はアイドル時に終了するため、起動ごとの再初期化を前提に設計すること。
  - Wasm と `mozc.data` のロードは非同期・遅延初期化とし、ロード完了前のキー入力で例外終了しないフォールバックを入れること。
  - 辞書データは拡張機能パッケージ同梱または Cache API / IndexedDB で高速に再取得できる構成とすること。
- **テスト方針**:
  - クラウド VM 環境には ChromeOS の実 IME ランタイムが存在しない。`chrome.input.ime` のイベント（`onActivate`, `onFocus`, `onKeyEvent`, `onCandidateClicked`, `onReset`）および描画メソッド（`setComposition`, `setCandidates`, `commitText`）はモック化し、Node.js（Vitest 等）で状態遷移を自動検証すること。

## 完了条件（Definition of Done）
PR を作成・報告する前に、該当フェーズの検証コマンドを必ず実行し、全件パスした結果ログを添えること。
- フェーズ1: `npm run test:wasm`（代表的なひらがな入力に対して妥当な漢字変換候補が返るスモークテスト）
- フェーズ2: `npm run test:ext` および `npm run build`（`dist/manifest.json` と Wasm/辞書アセットが正しく出力されること）

## Git・リポジトリ運用ルール
- `emsdk/`、Bazel キャッシュ、`third_party/mozc` 内の巨大中間生成物、`node_modules/` は絶対にコミットしないこと。
- ビルドエラーの修正ループが3回以上同じ箇所で停滞した場合は、原因仮説と試した内容を整理してユーザーへ報告・相談すること。