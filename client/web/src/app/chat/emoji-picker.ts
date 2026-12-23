import { Component, computed, inject, output, signal } from '@angular/core';
import { TranslationKey } from '../core/i18n/en';
import { I18nService } from '../core/i18n/i18n';
import { ALL_EMOJI_ITEMS, EMOJI_CATEGORIES, EmojiCategoryId, EmojiItem } from './emoji-data';

const RECENT_KEY = 'veil-recent-emojis';
const MAX_RECENT = 24;

function loadRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string').slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function saveRecentEmojis(items: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(items.slice(0, MAX_RECENT)));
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
      <div class="px-3 pt-3 pb-2">
        <input
          type="search"
          class="m3-input py-2 text-xs"
          [placeholder]="i18n.t('emoji.searchPlaceholder')"
          [attr.aria-label]="i18n.t('emoji.searchLabel')"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
          (keydown.escape)="closed.emit()"
        />
      </div>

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
    </div>
  `,
})
export class EmojiPicker {
  protected readonly i18n = inject(I18nService);
  readonly emojiSelect = output<string>();
  readonly closed = output<void>();

  protected readonly categories = EMOJI_CATEGORIES;
  protected readonly query = signal('');
  protected readonly recent = signal<string[]>(loadRecentEmojis());
  protected readonly activeCategory = signal<EmojiCategoryId>('smileys');

  private readonly byChar = new Map(ALL_EMOJI_ITEMS.map((item) => [item.char, item]));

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

  protected tabClass(id: EmojiCategoryId): string {
    return (
      'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl transition ' +
      (this.activeCategory() === id
        ? 'bg-secondary-container text-on-secondary-container'
        : 'text-on-surface-variant hover:bg-on-surface/10')
    );
  }

  protected pick(char: string): void {
    const next = [char, ...this.recent().filter((item) => item !== char)].slice(0, MAX_RECENT);
    this.recent.set(next);
    saveRecentEmojis(next);
    this.emojiSelect.emit(char);
  }
}
