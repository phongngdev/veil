import { ALL_STICKERS, formatStickerToken, parseStickerToken } from './sticker-data';

describe('sticker-data', () => {
  it('formats and parses valid sticker tokens', () => {
    const sticker = ALL_STICKERS[0];
    const token = formatStickerToken(sticker.id);

    expect(token).toBe(`[sticker:${sticker.id}]`);
    expect(parseStickerToken(token)).toEqual(sticker);
    expect(parseStickerToken(`  ${token}  `)).toEqual(sticker);
  });

  it('returns null for unknown sticker IDs or non-sticker text', () => {
    expect(parseStickerToken('[sticker:veil-mochi/unknown]')).toBeNull();
    expect(parseStickerToken('hello [sticker:veil-mochi/wave]')).toBeNull();
    expect(parseStickerToken('just a normal message')).toBeNull();
    expect(parseStickerToken('')).toBeNull();
  });

  it('contains 16 unique stickers across 2 packs', () => {
    const ids = new Set(ALL_STICKERS.map((s) => s.id));
    expect(ids.size).toBe(16);
    for (const sticker of ALL_STICKERS) {
      expect(parseStickerToken(formatStickerToken(sticker.id))).toEqual(sticker);
    }
  });
});
