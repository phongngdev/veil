import { Component, computed, inject, output, signal } from '@angular/core';
import { TranslationKey } from '../core/i18n/en';
import { I18nService } from '../core/i18n/i18n';
import { ALL_EMOJI_ITEMS, EMOJI_CATEGORIES, EmojiCategoryId, EmojiItem } from './emoji-data';
import { ALL_STICKERS, STICKER_PACKS, StickerItem } from './sticker-data';

const RECENT_KEY = 'veil-recent-emojis';
const MAX_RECENT = 24;
const RECENT_STICKERS_KEY = 'veil-recent-stickers';
const MAX_RECENT_STICKERS = 16;

function loadRecentList(storageKey: string, limit: number): string[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string').slice(0, limit);
  } catch {
    return [];
  }
}

function saveRecentList(storageKey: string, items: string[], limit: number): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(items.slice(0, limit)));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

@Component({
  selector: 'app-emoji-picker',
  template: `
    <div
      role="dialog"
      [attr.aria-label]="i18n.t('emoji.pickerLabel')"
      class="veil-pop flex w-[min(21rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-outline-variant/60 bg-surface-high shadow-xl"
      (click)="$event.stopPropagation()"
    >
      <div class="flex gap-1 px-3 pt-3">
        <button
          type="button"
          [class]="modeTabClass('emoji')"
          [attr.aria-pressed]="mode() === 'emoji'"
          (click)="switchMode('emoji')"
        >
          {{ i18n.t('emoji.tabEmoji') }}
        </button>
        <button
          type="button"
          [class]="modeTabClass('sticker')"
          [attr.aria-pressed]="mode() === 'sticker'"
          (click)="switchMode('sticker')"
        >
          {{ i18n.t('emoji.tabStickers') }}
        </button>
      </div>

      <div class="px-3 pt-2 pb-2">
        <input
          type="search"
          class="m3-input py-2 text-xs"
          [placeholder]="
            mode() === 'sticker'
              ? i18n.t('sticker.searchPlaceholder')
              : i18n.t('emoji.searchPlaceholder')
          "
          [attr.aria-label]="
            mode() === 'sticker' ? i18n.t('sticker.searchLabel') : i18n.t('emoji.searchLabel')
          "
          [value]="query()"
          (input)="query.set($any($event.target).value)"
          (keydown.escape)="closed.emit()"
        />
      </div>

      @if (mode() === 'emoji') {
        @if (!query().trim()) {
          <div
            role="tablist"
            [attr.aria-label]="i18n.t('emoji.categoriesLabel')"
            class="flex items-center gap-0.5 overflow-x-auto border-b border-outline-variant/50 px-2 pb-2"
          >
            @if (recent().length > 0) {
              <button
                type="button"
                role="tab"
                [attr.aria-label]="i18n.t('emoji.recent')"
                [title]="i18n.t('emoji.recent')"
                [attr.aria-selected]="activeCategory() === 'recent'"
                [class]="tabClass('recent')"
                (click)="activeCategory.set('recent')"
              >
                <span class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true"
                  >schedule</span
                >
              </button>
            }
            @for (cat of categories; track cat.id) {
              <button
                type="button"
                role="tab"
                [attr.aria-label]="categoryLabel(cat.id)"
                [title]="categoryLabel(cat.id)"
                [attr.aria-selected]="activeCategory() === cat.id"
                [class]="tabClass(cat.id)"
                (click)="activeCategory.set(cat.id)"
              >
                <span class="material-symbols-rounded" style="font-size: 18px" aria-hidden="true">{{
                  cat.icon
                }}</span>
              </button>
            }
          </div>
        }

        <div class="grid h-56 grid-cols-8 content-start gap-1 overflow-y-auto p-2.5">
          @for (item of visibleItems(); track item.char) {
            <button
              type="button"
              class="flex size-9 cursor-pointer items-center justify-center rounded-xl text-xl transition hover:bg-on-surface/10 motion-safe:active:scale-95"
              [attr.aria-label]="item.name"
              [title]="item.name"
              (click)="pick(item.char)"
            >
              {{ item.char }}
            </button>
          } @empty {
            <p class="col-span-8 py-12 text-center text-xs text-on-surface-variant">
              {{ i18n.t('emoji.empty') }}
            </p>
          }
        </div>
      } @else {
        @if (!query().trim()) {
          <div
            role="tablist"
            [attr.aria-label]="i18n.t('sticker.packsLabel')"
            class="flex items-center gap-1 overflow-x-auto border-b border-outline-variant/50 px-2.5 pb-2"
          >
            @if (recentStickers().length > 0) {
              <button
                type="button"
                role="tab"
                [attr.aria-label]="i18n.t('emoji.recent')"
                [title]="i18n.t('emoji.recent')"
                [attr.aria-selected]="activePackId() === 'recent'"
                [class]="stickerPackTabClass('recent')"
                (click)="activePackId.set('recent')"
              >
                <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true"
                  >schedule</span
                >
              </button>
            }
            @for (pack of stickerPacks; track pack.id) {
              <button
                type="button"
                role="tab"
                [attr.aria-selected]="activePackId() === pack.id"
                [class]="stickerPackTabClass(pack.id)"
                (click)="activePackId.set(pack.id)"
              >
                <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true">{{
                  pack.icon
                }}</span>
                <span>{{ pack.label }}</span>
              </button>
            }
          </div>
        }

        <div class="grid h-56 grid-cols-4 content-start gap-2 overflow-y-auto p-2.5">
          @for (sticker of visibleStickers(); track sticker.id) {
            <button
              type="button"
              class="flex cursor-pointer flex-col items-center justify-center rounded-2xl p-1.5 transition hover:bg-on-surface/10 motion-safe:active:scale-95"
              [attr.aria-label]="sticker.label"
              [title]="sticker.label"
              (click)="pickSticker(sticker)"
            >
              <img
                [src]="sticker.assetPath"
                [alt]="sticker.label"
                class="size-14 object-contain"
                loading="lazy"
              />
            </button>
          } @empty {
            <p class="col-span-4 py-12 text-center text-xs text-on-surface-variant">
              {{ i18n.t('sticker.empty') }}
            </p>
          }
        </div>
      }
    </div>
  `,
})
export class EmojiPicker {
  protected readonly i18n = inject(I18nService);
  readonly emojiSelect = output<string>();
  readonly stickerSelect = output<StickerItem>();
  readonly closed = output<void>();

  protected readonly categories = EMOJI_CATEGORIES;
  protected readonly stickerPacks = STICKER_PACKS;
  protected readonly mode = signal<'emoji' | 'sticker'>('emoji');
  protected readonly query = signal('');
  protected readonly recent = signal<string[]>(loadRecentList(RECENT_KEY, MAX_RECENT));
  protected readonly activeCategory = signal<EmojiCategoryId>('smileys');
  protected readonly recentStickers = signal<string[]>(
    loadRecentList(RECENT_STICKERS_KEY, MAX_RECENT_STICKERS),
  );
  protected readonly activePackId = signal<string>(STICKER_PACKS[0].id);

  private readonly byChar = new Map(ALL_EMOJI_ITEMS.map((item) => [item.char, item]));
  private readonly stickerById = new Map(ALL_STICKERS.map((item) => [item.id, item]));

  protected categoryLabel(id: Exclude<EmojiCategoryId, 'recent'>): string {
    return this.i18n.t(`emoji.${id}` as TranslationKey);
  }

  protected readonly visibleItems = computed<EmojiItem[]>(() => {
    const q = this.query().trim().toLowerCase();
    if (q) {
      return ALL_EMOJI_ITEMS.filter(
        (item) => item.name.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q),
      );
    }
    const categoryId = this.activeCategory();
    if (categoryId === 'recent') {
      return this.recent().map(
        (char) => this.byChar.get(char) ?? { char, name: char, keywords: '' },
      );
    }
    return this.categories.find((c) => c.id === categoryId)?.items ?? [];
  });

  protected readonly visibleStickers = computed<readonly StickerItem[]>(() => {
    const q = this.query().trim().toLowerCase();
    if (q) {
      return ALL_STICKERS.filter(
        (item) => item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q),
      );
    }
    const packId = this.activePackId();
    if (packId === 'recent') {
      return this.recentStickers()
        .map((id) => this.stickerById.get(id))
        .filter((item): item is StickerItem => item !== undefined);
    }
    return this.stickerPacks.find((p) => p.id === packId)?.items ?? [];
  });

  protected switchMode(next: 'emoji' | 'sticker'): void {
    if (this.mode() === next) return;
    this.mode.set(next);
    this.query.set('');
  }

  protected modeTabClass(tab: 'emoji' | 'sticker'): string {
    return (
      'flex-1 cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ' +
      (this.mode() === tab
        ? 'bg-secondary-container text-on-secondary-container'
        : 'text-on-surface-variant hover:bg-on-surface/10')
    );
  }

  protected tabClass(id: EmojiCategoryId): string {
    return (
      'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl transition ' +
      (this.activeCategory() === id
        ? 'bg-secondary-container text-on-secondary-container'
        : 'text-on-surface-variant hover:bg-on-surface/10')
    );
  }

  protected stickerPackTabClass(id: string): string {
    return (
      'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-xs font-medium transition ' +
      (this.activePackId() === id
        ? 'bg-secondary-container text-on-secondary-container'
        : 'text-on-surface-variant hover:bg-on-surface/10')
    );
  }

  protected pick(char: string): void {
    const next = [char, ...this.recent().filter((item) => item !== char)].slice(0, MAX_RECENT);
    this.recent.set(next);
    saveRecentList(RECENT_KEY, next, MAX_RECENT);
    this.emojiSelect.emit(char);
  }

  protected pickSticker(sticker: StickerItem): void {
    const next = [sticker.id, ...this.recentStickers().filter((id) => id !== sticker.id)].slice(
      0,
      MAX_RECENT_STICKERS,
    );
    this.recentStickers.set(next);
    saveRecentList(RECENT_STICKERS_KEY, next, MAX_RECENT_STICKERS);
    this.stickerSelect.emit(sticker);
  }
}
