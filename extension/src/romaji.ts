// Romaji-to-Hiragana table covering standard Japanese IME (Mozc / MS-IME) mappings:
// seion, dakuon, handakuon, youon, small kana (x/l), foreign-sound combinations,
// and standard Japanese punctuation.
const ROMAJI_TABLE: Readonly<Record<string, string>> = {
  // Vowels
  a: 'あ',
  i: 'い',
  u: 'う',
  e: 'え',
  o: 'お',

  // K-row
  ka: 'か',
  ki: 'き',
  ku: 'く',
  ke: 'け',
  ko: 'こ',
  kya: 'きゃ',
  kyi: 'きぃ',
  kyu: 'きゅ',
  kye: 'きぇ',
  kyo: 'きょ',
  kwa: 'くぁ',

  // C-variants
  ca: 'か',
  ci: 'し',
  cu: 'く',
  ce: 'せ',
  co: 'こ',
  cha: 'ちゃ',
  chi: 'ち',
  chu: 'ちゅ',
  che: 'ちぇ',
  cho: 'ちょ',
  cya: 'ちゃ',
  cyi: 'ちぃ',
  cyu: 'ちゅ',
  cye: 'ちぇ',
  cyo: 'ちょ',

  // S-row
  sa: 'さ',
  si: 'し',
  shi: 'し',
  su: 'す',
  se: 'せ',
  so: 'そ',
  sha: 'しゃ',
  shu: 'しゅ',
  she: 'しぇ',
  sho: 'しょ',
  sya: 'しゃ',
  syi: 'しぃ',
  syu: 'しゅ',
  sye: 'しぇ',
  syo: 'しょ',

  // T-row
  ta: 'た',
  ti: 'ち',
  tu: 'つ',
  tsu: 'つ',
  te: 'て',
  to: 'と',
  tya: 'ちゃ',
  tyi: 'ちぃ',
  tyu: 'ちゅ',
  tye: 'ちぇ',
  tyo: 'ちょ',
  tsa: 'つぁ',
  tsi: 'つぃ',
  tse: 'つぇ',
  tso: 'つぉ',
  tha: 'てゃ',
  thi: 'てぃ',
  thu: 'てゅ',
  the: 'てぇ',
  tho: 'てょ',
  twu: 'とぅ',

  // N-row
  na: 'な',
  ni: 'に',
  nu: 'ぬ',
  ne: 'ね',
  no: 'の',
  nya: 'にゃ',
  nyi: 'にぃ',
  nyu: 'にゅ',
  nye: 'にぇ',
  nyo: 'にょ',
  nn: 'ん',
  "n'": 'ん',
  xn: 'ん',

  // H-row
  ha: 'は',
  hi: 'ひ',
  hu: 'ふ',
  fu: 'ふ',
  he: 'へ',
  ho: 'ほ',
  hya: 'ひゃ',
  hyi: 'ひぃ',
  hyu: 'ひゅ',
  hye: 'ひぇ',
  hyo: 'ひょ',
  fa: 'ふぁ',
  fi: 'ふぃ',
  fe: 'ふぇ',
  fo: 'ふぉ',
  fya: 'ふゃ',
  fyu: 'ふゅ',
  fyo: 'ふょ',

  // M-row
  ma: 'ま',
  mi: 'み',
  mu: 'む',
  me: 'め',
  mo: 'も',
  mya: 'みゃ',
  myi: 'みぃ',
  myu: 'みゅ',
  mye: 'みぇ',
  myo: 'みょ',

  // Y-row
  ya: 'や',
  yi: 'い',
  yu: 'ゆ',
  ye: 'いぇ',
  yo: 'よ',

  // R-row
  ra: 'ら',
  ri: 'り',
  ru: 'る',
  re: 'れ',
  ro: 'ろ',
  rya: 'りゃ',
  ryi: 'りぃ',
  ryu: 'りゅ',
  rye: 'りぇ',
  ryo: 'りょ',

  // W-row
  wa: 'わ',
  wi: 'うぃ',
  wu: 'う',
  we: 'うぇ',
  wo: 'を',
  wyi: 'ゐ',
  wye: 'ゑ',
  wha: 'うぁ',
  whi: 'うぃ',
  whu: 'う',
  whe: 'うぇ',
  who: 'うぉ',

  // G-row (dakuon)
  ga: 'が',
  gi: 'ぎ',
  gu: 'ぐ',
  ge: 'げ',
  go: 'ご',
  gya: 'ぎゃ',
  gyi: 'ぎぃ',
  gyu: 'ぎゅ',
  gye: 'ぎぇ',
  gyo: 'ぎょ',
  gwa: 'ぐぁ',

  // Z/J-row (dakuon)
  za: 'ざ',
  zi: 'じ',
  zu: 'ず',
  ze: 'ぜ',
  zo: 'ぞ',
  zya: 'じゃ',
  zyi: 'じぃ',
  zyu: 'じゅ',
  zye: 'じぇ',
  zyo: 'じょ',
  ja: 'じゃ',
  ji: 'じ',
  ju: 'じゅ',
  je: 'じぇ',
  jo: 'じょ',
  jya: 'じゃ',
  jyi: 'じぃ',
  jyu: 'じゅ',
  jye: 'じぇ',
  jyo: 'じょ',

  // D-row (dakuon)
  da: 'だ',
  di: 'ぢ',
  du: 'づ',
  de: 'で',
  do: 'ど',
  dya: 'ぢゃ',
  dyi: 'ぢぃ',
  dyu: 'ぢゅ',
  dye: 'ぢぇ',
  dyo: 'ぢょ',
  dha: 'でゃ',
  dhi: 'でぃ',
  dhu: 'でゅ',
  dhe: 'でぇ',
  dho: 'でょ',
  dwu: 'どぅ',

  // B-row (dakuon)
  ba: 'ば',
  bi: 'び',
  bu: 'ぶ',
  be: 'べ',
  bo: 'ぼ',
  bya: 'びゃ',
  byi: 'びぃ',
  byu: 'びゅ',
  bye: 'びぇ',
  byo: 'びょ',

  // P-row (handakuon)
  pa: 'ぱ',
  pi: 'ぴ',
  pu: 'ぷ',
  pe: 'ぺ',
  po: 'ぽ',
  pya: 'ぴゃ',
  pyi: 'ぴぃ',
  pyu: 'ぴゅ',
  pye: 'ぴぇ',
  pyo: 'ぴょ',

  // V-row & Q-row
  va: 'ゔぁ',
  vi: 'ゔぃ',
  vu: 'ゔ',
  ve: 'ゔぇ',
  vo: 'ゔぉ',
  vya: 'ゔゃ',
  vyu: 'ゔゅ',
  vyo: 'ゔょ',
  qa: 'くぁ',
  qi: 'くぃ',
  qu: 'くぅ',
  qe: 'くぇ',
  qo: 'くぉ',

  // Small kana (x / l)
  xa: 'ぁ',
  xi: 'ぃ',
  xu: 'ぅ',
  xe: 'ぇ',
  xo: 'ぉ',
  la: 'ぁ',
  li: 'ぃ',
  lu: 'ぅ',
  le: 'ぇ',
  lo: 'ぉ',
  xya: 'ゃ',
  xyu: 'ゅ',
  xyo: 'ょ',
  lya: 'ゃ',
  lyu: 'ゅ',
  lyo: 'ょ',
  xtu: 'っ',
  xtsu: 'っ',
  ltu: 'っ',
  ltsu: 'っ',
  xwa: 'ゎ',
  lwa: 'ゎ',
  xka: 'ヵ',
  lka: 'ヵ',
  xke: 'ヶ',
  lke: 'ヶ',

  // Punctuation / symbols
  '-': 'ー',
  ',': '、',
  '.': '。',
  '[': '「',
  ']': '」',
  '/': '・',
};

const VALID_PREFIXES: ReadonlySet<string> = (() => {
  const prefixes = new Set<string>();
  for (const key of Object.keys(ROMAJI_TABLE)) {
    for (let i = 1; i < key.length; i++) {
      prefixes.add(key.slice(0, i));
    }
  }
  return prefixes;
})();

const SOKUON_CONSONANTS = new Set([
  'b',
  'c',
  'd',
  'f',
  'g',
  'h',
  'j',
  'k',
  'l',
  'm',
  'p',
  'q',
  'r',
  's',
  't',
  'v',
  'w',
  'x',
  'y',
  'z',
]);

function isVowelOrYorN(ch: string): boolean {
  return ch === 'a' || ch === 'i' || ch === 'u' || ch === 'e' || ch === 'o' || ch === 'y' || ch === 'n';
}

export class RomajiBuffer {
  private _kana = '';
  private _pending = '';

  get kana(): string {
    return this._kana;
  }

  get pending(): string {
    return this._pending;
  }

  get text(): string {
    return this._kana + this._pending;
  }

  get isEmpty(): boolean {
    return this._kana.length === 0 && this._pending.length === 0;
  }

  clear(): void {
    this._kana = '';
    this._pending = '';
  }

  setKana(kana: string): void {
    this._kana = kana;
    this._pending = '';
  }

  /**
   * Pushes a single character (ASCII letter, digit, or punctuation) into the
   * buffer and immediately emits any resolved hiragana characters.
   */
  push(rawChar: string): void {
    if (rawChar.length === 0) {
      return;
    }
    for (const ch of rawChar) {
      this.pushSingle(ch.toLowerCase());
    }
  }

  private pushSingle(ch: string): void {
    // Handle pending 'n' followed by a non-vowel/non-y/non-n/non-apostrophe character:
    // commit 'ん' immediately and reprocess `ch`.
    if (this._pending === 'n' && ch !== "'" && !isVowelOrYorN(ch)) {
      this._kana += 'ん';
      this._pending = '';
      this.pushSingle(ch);
      return;
    }

    // Handle sokuon (geminate consonant): e.g. kk -> っ + k, tt -> っ + t, tch -> っ + ch.
    if (this._pending.length === 1 && this._pending === ch && SOKUON_CONSONANTS.has(ch)) {
      this._kana += 'っ';
      // Keep the second consonant in _pending.
      return;
    }
    if (this._pending === 't' && ch === 'c') {
      this._kana += 'っ';
      this._pending = 'c';
      return;
    }

    const candidate = this._pending + ch;

    // Exact match in romaji table.
    const exact = ROMAJI_TABLE[candidate];
    if (exact !== undefined) {
      this._kana += exact;
      this._pending = '';
      return;
    }

    // Valid prefix of a longer romaji sequence (e.g. 'k', 'sh', 'ts', 'ch', 'ny', 'n').
    if (VALID_PREFIXES.has(candidate)) {
      this._pending = candidate;
      return;
    }

    // Otherwise, flush unmatched pending prefix and re-evaluate `ch`.
    if (this._pending.length > 0) {
      if (this._pending === 'n') {
        this._kana += 'ん';
      } else {
        this._kana += this._pending;
      }
      this._pending = '';
      this.pushSingle(ch);
      return;
    }

    // Single character not in table and not a prefix (e.g. digits, symbols): pass through into kana.
    this._kana += ch;
  }

  /**
   * Flushes any trailing pending romaji buffer (converting standalone trailing 'n' to 'ん')
   * and returns the complete kana string.
   */
  flush(): string {
    if (this._pending === 'n') {
      this._kana += 'ん';
      this._pending = '';
    } else if (this._pending.length > 0) {
      this._kana += this._pending;
      this._pending = '';
    }
    return this._kana;
  }

  /**
   * Deletes one character: prefers removing the last character of the pending
   * romaji buffer before deleting the last Unicode code point of committed kana.
   * Returns true if something was deleted.
   */
  backspace(): boolean {
    if (this._pending.length > 0) {
      this._pending = this._pending.slice(0, -1);
      return true;
    }
    if (this._kana.length > 0) {
      const chars = Array.from(this._kana);
      chars.pop();
      this._kana = chars.join('');
      return true;
    }
    return false;
  }
}

export function romajiToHiragana(input: string, flush = true): string {
  const buf = new RomajiBuffer();
  buf.push(input);
  return flush ? buf.flush() : buf.text;
}
