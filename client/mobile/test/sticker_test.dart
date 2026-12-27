import 'package:flutter_test/flutter_test.dart';
import 'package:veil/core/veil_stickers.dart';

void main() {
  group('veil_stickers', () {
    test('formats and parses valid sticker tokens', () {
      final sticker = allVeilStickers.first;
      final token = formatStickerToken(sticker.id);

      expect(token, '[sticker:${sticker.id}]');
      expect(parseStickerToken(token)?.id, sticker.id);
      expect(parseStickerToken('  $token  ')?.id, sticker.id);
    });

    test('returns null for unknown IDs or plain messages', () {
      expect(parseStickerToken('[sticker:veil-mochi/nope]'), isNull);
      expect(parseStickerToken('hi [sticker:veil-mochi/wave]'), isNull);
      expect(parseStickerToken('hello world'), isNull);
      expect(parseStickerToken(''), isNull);
    });

    test('resolves all 16 unique built-in stickers', () {
      final ids = allVeilStickers.map((s) => s.id).toSet();
      expect(ids.length, 16);
      for (final sticker in allVeilStickers) {
        expect(parseStickerToken(formatStickerToken(sticker.id)), sticker);
      }
    });
  });
}
