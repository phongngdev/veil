export interface StickerItem {
  readonly id: string;
  readonly packId: string;
  readonly label: string;
  readonly keywords: string;
  readonly assetPath: string;
}

export interface StickerPack {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly items: readonly StickerItem[];
}

const STICKER_TOKEN_PATTERN = /^\[sticker:([a-z0-9-]+\/[a-z0-9-]+)\]$/;

export const STICKER_PACKS: readonly StickerPack[] = [
  {
    id: 'veil-mochi',
    label: 'Mochi',
    icon: 'sentiment_satisfied',
    items: [
      {
        id: 'veil-mochi/wave',
        packId: 'veil-mochi',
        label: 'Wave',
        keywords: 'hi hello hey wave greet mochi',
        assetPath: 'stickers/veil-mochi/wave.svg',
      },
      {
        id: 'veil-mochi/love',
        packId: 'veil-mochi',
        label: 'Love',
        keywords: 'love heart crush adore mochi',
        assetPath: 'stickers/veil-mochi/love.svg',
      },
      {
        id: 'veil-mochi/laugh',
        packId: 'veil-mochi',
        label: 'Laugh',
        keywords: 'laugh lol haha joy funny mochi',
        assetPath: 'stickers/veil-mochi/laugh.svg',
      },
      {
        id: 'veil-mochi/ok',
        packId: 'veil-mochi',
        label: 'OK',
        keywords: 'ok yes check done agree approve mochi',
        assetPath: 'stickers/veil-mochi/ok.svg',
      },
      {
        id: 'veil-mochi/cry',
        packId: 'veil-mochi',
        label: 'Cry',
        keywords: 'cry sad tears sob upset mochi',
        assetPath: 'stickers/veil-mochi/cry.svg',
      },
      {
        id: 'veil-mochi/shock',
        packId: 'veil-mochi',
        label: 'Shock',
        keywords: 'shock surprise wow omg gasp mochi',
        assetPath: 'stickers/veil-mochi/shock.svg',
      },
      {
        id: 'veil-mochi/sleep',
        packId: 'veil-mochi',
        label: 'Sleep',
        keywords: 'sleep zzz tired nap goodnight mochi',
        assetPath: 'stickers/veil-mochi/sleep.svg',
      },
      {
        id: 'veil-mochi/cheer',
        packId: 'veil-mochi',
        label: 'Cheer',
        keywords: 'cheer party yay celebrate hooray mochi',
        assetPath: 'stickers/veil-mochi/cheer.svg',
      },
    ],
  },
  {
    id: 'veil-vibes',
    label: 'Vibes',
    icon: 'auto_awesome',
    items: [
      {
        id: 'veil-vibes/gg',
        packId: 'veil-vibes',
        label: 'GG',
        keywords: 'gg good game win well played vibes',
        assetPath: 'stickers/veil-vibes/gg.svg',
      },
      {
        id: 'veil-vibes/fire',
        packId: 'veil-vibes',
        label: 'Fire',
        keywords: 'fire lit hot awesome hype vibes',
        assetPath: 'stickers/veil-vibes/fire.svg',
      },
      {
        id: 'veil-vibes/coffee',
        packId: 'veil-vibes',
        label: 'Coffee',
        keywords: 'coffee morning drink cup break vibes',
        assetPath: 'stickers/veil-vibes/coffee.svg',
      },
      {
        id: 'veil-vibes/heart',
        packId: 'veil-vibes',
        label: 'Heart',
        keywords: 'heart love like thanks vibes',
        assetPath: 'stickers/veil-vibes/heart.svg',
      },
      {
        id: 'veil-vibes/star',
        packId: 'veil-vibes',
        label: 'Star',
        keywords: 'star shiny cool nice awesome vibes',
        assetPath: 'stickers/veil-vibes/star.svg',
      },
      {
        id: 'veil-vibes/rocket',
        packId: 'veil-vibes',
        label: 'Rocket',
        keywords: 'rocket launch ship go fast vibes',
        assetPath: 'stickers/veil-vibes/rocket.svg',
      },
      {
        id: 'veil-vibes/clap',
        packId: 'veil-vibes',
        label: 'Clap',
        keywords: 'clap applause bravo congrats vibes',
        assetPath: 'stickers/veil-vibes/clap.svg',
      },
      {
        id: 'veil-vibes/think',
        packId: 'veil-vibes',
        label: 'Think',
        keywords: 'think hmm question wonder idea vibes',
        assetPath: 'stickers/veil-vibes/think.svg',
      },
    ],
  },
];

export const ALL_STICKERS: readonly StickerItem[] = STICKER_PACKS.flatMap((pack) => pack.items);

const STICKERS_BY_ID = new Map(ALL_STICKERS.map((item) => [item.id, item]));

export function formatStickerToken(id: string): string {
  return `[sticker:${id}]`;
}

export function parseStickerToken(body: string): StickerItem | null {
  const match = STICKER_TOKEN_PATTERN.exec(body.trim());
  if (!match) return null;
  return STICKERS_BY_ID.get(match[1]) ?? null;
}
