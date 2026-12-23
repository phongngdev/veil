import { computed, DestroyRef, inject, Service, signal } from '@angular/core';

export type ThemeMode = 'system' | 'schedule' | 'light' | 'dark';
export type ThemePalette = 'graphite' | 'ocean' | 'sage' | 'sand' | 'rose' | 'indigo';

export interface PaletteOption {
  readonly id: ThemePalette;
  readonly swatchLight: string;
  readonly swatchDark: string;
}

export const THEME_PALETTES: readonly PaletteOption[] = [
  { id: 'graphite', swatchLight: '#27272a', swatchDark: '#e4e4e7' },
  { id: 'ocean', swatchLight: '#0f628a', swatchDark: '#7ec8f0' },
  { id: 'sage', swatchLight: '#2f6b4f', swatchDark: '#8fd1ae' },
  { id: 'sand', swatchLight: '#8a5a2b', swatchDark: '#e6bd8f' },
  { id: 'rose', swatchLight: '#9d435a', swatchDark: '#f0b0be' },
  { id: 'indigo', swatchLight: '#4459a9', swatchDark: '#b6c4ff' },
];

const MODE_STORAGE_KEY = 'veil-color-scheme';
const PALETTE_STORAGE_KEY = 'veil-palette';
const DEFAULT_PALETTE: ThemePalette = 'graphite';
const PALETTE_IDS = new Set<ThemePalette>(THEME_PALETTES.map((p) => p.id));

function isNightNow(): boolean {
  const hour = new Date().getHours();
  return hour < 6 || hour >= 18;
}

@Service()
export class ThemeService {
  private readonly media =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  private readonly systemDark = signal(this.media?.matches ?? false);
  private readonly scheduledDark = signal(isNightNow());
  private readonly storedMode = signal<ThemeMode>(this.readStoredMode());
  private readonly storedPalette = signal<ThemePalette>(this.readStoredPalette());

  readonly mode = this.storedMode.asReadonly();
  readonly palette = this.storedPalette.asReadonly();
  readonly resolved = computed<'light' | 'dark'>(() => {
    const mode = this.storedMode();
    if (mode === 'light' || mode === 'dark') return mode;
    if (mode === 'schedule') return this.scheduledDark() ? 'dark' : 'light';
    return this.systemDark() ? 'dark' : 'light';
  });

  constructor() {
    this.applyMeta(this.storedMode());
    this.applyPalette(this.storedPalette());

    const onMediaChange = (event: MediaQueryListEvent) => this.systemDark.set(event.matches);
    const onStorage = (event: StorageEvent) => {
      if (event.key === MODE_STORAGE_KEY) {
        const next = this.readStoredMode();
        this.storedMode.set(next);
        this.applyMeta(next);
      } else if (event.key === PALETTE_STORAGE_KEY) {
        const next = this.readStoredPalette();
        this.storedPalette.set(next);
        this.applyPalette(next);
      }
    };

    const scheduleTimer =
      typeof window !== 'undefined'
        ? window.setInterval(() => {
            this.scheduledDark.set(isNightNow());
            if (this.storedMode() === 'schedule') {
              this.applyMeta('schedule');
            }
          }, 60_000)
        : undefined;

    this.media?.addEventListener('change', onMediaChange);
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }

    inject(DestroyRef).onDestroy(() => {
      this.media?.removeEventListener('change', onMediaChange);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
        if (scheduleTimer !== undefined) {
          window.clearInterval(scheduleTimer);
        }
      }
    });
  }

  setMode(mode: ThemeMode): void {
    if (mode === 'schedule') {
      this.scheduledDark.set(isNightNow());
    }
    this.storedMode.set(mode);
    this.writeStoredMode(mode);
    this.applyMeta(mode);
  }

  setPalette(palette: ThemePalette): void {
    this.storedPalette.set(palette);
    this.writeStoredPalette(palette);
    this.applyPalette(palette);
  }

  toggle(): void {
    const target: 'light' | 'dark' = this.resolved() === 'dark' ? 'light' : 'dark';
    const systemPref: 'light' | 'dark' = this.systemDark() ? 'dark' : 'light';
    this.setMode(target === systemPref ? 'system' : target);
  }

  private readStoredMode(): ThemeMode {
    try {
      const value = localStorage.getItem(MODE_STORAGE_KEY);
      if (value === 'light' || value === 'dark' || value === 'schedule') return value;
    } catch {
      // Ignore storage access restrictions.
    }
    return 'system';
  }

  private writeStoredMode(mode: ThemeMode): void {
    try {
      if (mode === 'system') localStorage.removeItem(MODE_STORAGE_KEY);
      else localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage access restrictions.
    }
  }

  private readStoredPalette(): ThemePalette {
    try {
      const value = localStorage.getItem(PALETTE_STORAGE_KEY) as ThemePalette | null;
      if (value && PALETTE_IDS.has(value)) return value;
    } catch {
      // Ignore storage access restrictions.
    }
    return DEFAULT_PALETTE;
  }

  private writeStoredPalette(palette: ThemePalette): void {
    try {
      if (palette === DEFAULT_PALETTE) localStorage.removeItem(PALETTE_STORAGE_KEY);
      else localStorage.setItem(PALETTE_STORAGE_KEY, palette);
    } catch {
      // Ignore storage access restrictions.
    }
  }

  private applyMeta(mode: ThemeMode): void {
    if (typeof document === 'undefined') return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) {
      if (mode === 'system') {
        meta.content = 'light dark';
      } else if (mode === 'schedule') {
        meta.content = this.scheduledDark() ? 'dark' : 'light';
      } else {
        meta.content = mode;
      }
    }
  }

  private applyPalette(palette: ThemePalette): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset['palette'] = palette;
  }
}
