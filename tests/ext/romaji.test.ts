import { describe, expect, it } from 'vitest';
import { RomajiBuffer, romajiToHiragana } from '../../extension/src/romaji.js';

describe('Romaji to Hiragana converter', () => {
  it('converts basic seion and standard IME aliases', () => {
    expect(romajiToHiragana('aiueo')).toBe('あいうえお');
    expect(romajiToHiragana('kakikukeko')).toBe('かきくけこ');
    expect(romajiToHiragana('sashisuseso')).toBe('さしすせそ');
    expect(romajiToHiragana('sasisuseso')).toBe('さしすせそ');
    expect(romajiToHiragana('tachitsuteto')).toBe('たちつてと');
    expect(romajiToHiragana('tatituteto')).toBe('たちつてと');
    expect(romajiToHiragana('naninuneno')).toBe('なにぬねの');
    expect(romajiToHiragana('hahifuheho')).toBe('はひふへほ');
    expect(romajiToHiragana('hahihuheho')).toBe('はひふへほ');
    expect(romajiToHiragana('mamimumemo')).toBe('まみむめも');
    expect(romajiToHiragana('yayuyo')).toBe('やゆよ');
    expect(romajiToHiragana('rarirurero')).toBe('らりるれろ');
    expect(romajiToHiragana('wawo')).toBe('わを');
  });

  it('converts dakuon and handakuon', () => {
    expect(romajiToHiragana('gagigugego')).toBe('がぎぐげご');
    expect(romajiToHiragana('zajizuzezo')).toBe('ざじずぜぞ');
    expect(romajiToHiragana('zazizuzezo')).toBe('ざじずぜぞ');
    expect(romajiToHiragana('dadidudedo')).toBe('だぢづでど');
    expect(romajiToHiragana('babibubebo')).toBe('ばびぶべぼ');
    expect(romajiToHiragana('papipupepo')).toBe('ぱぴぷぺぽ');
  });

  it('converts youon and foreign combinations', () => {
    expect(romajiToHiragana('kyakyukyo')).toBe('きゃきゅきょ');
    expect(romajiToHiragana('shashusho')).toBe('しゃしゅしょ');
    expect(romajiToHiragana('chachucho')).toBe('ちゃちゅちょ');
    expect(romajiToHiragana('nyanyunyo')).toBe('にゃにゅにょ');
    expect(romajiToHiragana('hyahyuhyo')).toBe('ひゃひゅひょ');
    expect(romajiToHiragana('myamyumyo')).toBe('みゃみゅみょ');
    expect(romajiToHiragana('ryaryuryo')).toBe('りゃりゅりょ');
    expect(romajiToHiragana('gyagyugyo')).toBe('ぎゃぎゅぎょ');
    expect(romajiToHiragana('jajujo')).toBe('じゃじゅじょ');
    expect(romajiToHiragana('byabyubyo')).toBe('びゃびゅびょ');
    expect(romajiToHiragana('pyapyupyo')).toBe('ぴゃぴゅぴょ');
    expect(romajiToHiragana('fafifefo')).toBe('ふぁふぃふぇふぉ');
    expect(romajiToHiragana('thi')).toBe('てぃ');
    expect(romajiToHiragana('dhi')).toBe('でぃ');
    expect(romajiToHiragana('va')).toBe('ゔぁ');
    expect(romajiToHiragana('vu')).toBe('ゔ');
  });

  it('converts small kana with x/l prefixes', () => {
    expect(romajiToHiragana('xaxixuxexo')).toBe('ぁぃぅぇぉ');
    expect(romajiToHiragana('lalilulelo')).toBe('ぁぃぅぇぉ');
    expect(romajiToHiragana('xyaxyuxyo')).toBe('ゃゅょ');
    expect(romajiToHiragana('lyalyulyo')).toBe('ゃゅょ');
    expect(romajiToHiragana('xtuxtsultultsu')).toBe('っっっっ');
    expect(romajiToHiragana('xwalwa')).toBe('ゎゎ');
    expect(romajiToHiragana('xkaxke')).toBe('ヵヶ');
  });

  it('converts sokuon (geminate consonants including tch/cch/ttsu)', () => {
    expect(romajiToHiragana('gakkou')).toBe('がっこう');
    expect(romajiToHiragana('kitte')).toBe('きって');
    expect(romajiToHiragana('zasshi')).toBe('ざっし');
    expect(romajiToHiragana('ippon')).toBe('いっぽん');
    expect(romajiToHiragana('mittsu')).toBe('みっつ');
    expect(romajiToHiragana('matcha')).toBe('まっちゃ');
    expect(romajiToHiragana('maccha')).toBe('まっちゃ');
  });

  it('converts hatsuon (nn, n apostrophe, n before consonants, trailing n flush)', () => {
    expect(romajiToHiragana('nn')).toBe('ん');
    expect(romajiToHiragana("n'")).toBe('ん');
    expect(romajiToHiragana('kanji')).toBe('かんじ');
    expect(romajiToHiragana('tenki')).toBe('てんき');
    expect(romajiToHiragana('nna')).toBe('んあ');
    expect(romajiToHiragana('nnna')).toBe('んな');
    expect(romajiToHiragana("n'ya")).toBe('んや');
    expect(romajiToHiragana('nihongonyuuryoku')).toBe('にほんごにゅうりょく');
    // Unflushed trailing n stays pending; flushed turns into ん
    expect(romajiToHiragana('henkan', false)).toBe('へんかn');
    expect(romajiToHiragana('henkan', true)).toBe('へんかん');
  });

  it('converts long vowel mark and Japanese punctuation', () => {
    expect(romajiToHiragana('ra-men')).toBe('らーめん');
    expect(romajiToHiragana('konnnichiwa,sekai.')).toBe('こんにちわ、せかい。');
    expect(romajiToHiragana('[tesuto]')).toBe('「てすと」');
    expect(romajiToHiragana('a/b')).toBe('あ・b');
  });

  it('preserves pending buffer incrementally and handles backspace accurately', () => {
    const buf = new RomajiBuffer();
    buf.push('s');
    expect(buf.kana).toBe('');
    expect(buf.pending).toBe('s');
    expect(buf.text).toBe('s');

    buf.push('h');
    expect(buf.kana).toBe('');
    expect(buf.pending).toBe('sh');

    buf.push('i');
    expect(buf.kana).toBe('し');
    expect(buf.pending).toBe('');

    buf.push('k');
    expect(buf.kana).toBe('し');
    expect(buf.pending).toBe('k');

    // Backspace deletes pending romaji first
    expect(buf.backspace()).toBe(true);
    expect(buf.kana).toBe('し');
    expect(buf.pending).toBe('');

    // Next backspace deletes the committed kana character
    expect(buf.backspace()).toBe(true);
    expect(buf.isEmpty).toBe(true);
    expect(buf.backspace()).toBe(false);
  });
});
