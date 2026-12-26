class VeilSticker {
  const VeilSticker({
    required this.id,
    required this.packId,
    required this.label,
    required this.keywords,
    required this.assetPath,
  });

  final String id;
  final String packId;
  final String label;
  final String keywords;
  final String assetPath;
}

class VeilStickerPack {
  const VeilStickerPack({
    required this.id,
    required this.label,
    required this.items,
  });

  final String id;
  final String label;
  final List<VeilSticker> items;
}

final RegExp _stickerTokenPattern = RegExp(
  r'^\[sticker:([a-z0-9-]+\/[a-z0-9-]+)\]$',
);

const List<VeilStickerPack> veilStickerPacks = [
  VeilStickerPack(
    id: 'veil-mochi',
    label: 'Mochi',
    items: [
      VeilSticker(
        id: 'veil-mochi/wave',
        packId: 'veil-mochi',
        label: 'Wave',
        keywords: 'hi hello hey wave greet mochi',
        assetPath: 'assets/stickers/veil-mochi/wave.svg',
      ),
      VeilSticker(
        id: 'veil-mochi/love',
        packId: 'veil-mochi',
        label: 'Love',
        keywords: 'love heart crush adore mochi',
        assetPath: 'assets/stickers/veil-mochi/love.svg',
      ),
      VeilSticker(
        id: 'veil-mochi/laugh',
        packId: 'veil-mochi',
        label: 'Laugh',
        keywords: 'laugh lol haha joy funny mochi',
        assetPath: 'assets/stickers/veil-mochi/laugh.svg',
      ),
      VeilSticker(
        id: 'veil-mochi/ok',
        packId: 'veil-mochi',
        label: 'OK',
        keywords: 'ok yes check done agree approve mochi',
        assetPath: 'assets/stickers/veil-mochi/ok.svg',
      ),
      VeilSticker(
        id: 'veil-mochi/cry',
        packId: 'veil-mochi',
        label: 'Cry',
        keywords: 'cry sad tears sob upset mochi',
        assetPath: 'assets/stickers/veil-mochi/cry.svg',
      ),
      VeilSticker(
        id: 'veil-mochi/shock',
        packId: 'veil-mochi',
        label: 'Shock',
        keywords: 'shock surprise wow omg gasp mochi',
        assetPath: 'assets/stickers/veil-mochi/shock.svg',
      ),
      VeilSticker(
        id: 'veil-mochi/sleep',
        packId: 'veil-mochi',
        label: 'Sleep',
        keywords: 'sleep zzz tired nap goodnight mochi',
        assetPath: 'assets/stickers/veil-mochi/sleep.svg',
      ),
      VeilSticker(
        id: 'veil-mochi/cheer',
        packId: 'veil-mochi',
        label: 'Cheer',
        keywords: 'cheer party yay celebrate hooray mochi',
        assetPath: 'assets/stickers/veil-mochi/cheer.svg',
      ),
    ],
  ),
  VeilStickerPack(
    id: 'veil-vibes',
    label: 'Vibes',
    items: [
      VeilSticker(
        id: 'veil-vibes/gg',
        packId: 'veil-vibes',
        label: 'GG',
        keywords: 'gg good game win well played vibes',
        assetPath: 'assets/stickers/veil-vibes/gg.svg',
      ),
      VeilSticker(
        id: 'veil-vibes/fire',
        packId: 'veil-vibes',
        label: 'Fire',
        keywords: 'fire lit hot awesome hype vibes',
        assetPath: 'assets/stickers/veil-vibes/fire.svg',
      ),
      VeilSticker(
        id: 'veil-vibes/coffee',
        packId: 'veil-vibes',
        label: 'Coffee',
        keywords: 'coffee morning drink cup break vibes',
        assetPath: 'assets/stickers/veil-vibes/coffee.svg',
      ),
      VeilSticker(
        id: 'veil-vibes/heart',
        packId: 'veil-vibes',
        label: 'Heart',
        keywords: 'heart love like thanks vibes',
        assetPath: 'assets/stickers/veil-vibes/heart.svg',
      ),
      VeilSticker(
        id: 'veil-vibes/star',
        packId: 'veil-vibes',
        label: 'Star',
        keywords: 'star shiny cool nice awesome vibes',
        assetPath: 'assets/stickers/veil-vibes/star.svg',
      ),
      VeilSticker(
        id: 'veil-vibes/rocket',
        packId: 'veil-vibes',
        label: 'Rocket',
        keywords: 'rocket launch ship go fast vibes',
        assetPath: 'assets/stickers/veil-vibes/rocket.svg',
      ),
      VeilSticker(
        id: 'veil-vibes/clap',
        packId: 'veil-vibes',
        label: 'Clap',
        keywords: 'clap applause bravo congrats vibes',
        assetPath: 'assets/stickers/veil-vibes/clap.svg',
      ),
      VeilSticker(
        id: 'veil-vibes/think',
        packId: 'veil-vibes',
        label: 'Think',
        keywords: 'think hmm question wonder idea vibes',
        assetPath: 'assets/stickers/veil-vibes/think.svg',
      ),
    ],
  ),
];

final List<VeilSticker> allVeilStickers = [
  for (final pack in veilStickerPacks) ...pack.items,
];

final Map<String, VeilSticker> _stickersById = {
  for (final sticker in allVeilStickers) sticker.id: sticker,
};

String formatStickerToken(String id) => '[sticker:$id]';

VeilSticker? parseStickerToken(String body) {
  final match = _stickerTokenPattern.firstMatch(body.trim());
  if (match == null) return null;
  return _stickersById[match.group(1)];
}
