import { computed, DestroyRef, inject, Service, signal } from '@angular/core';

export type ThemeMode = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'veil-color-scheme';

@Service()
export class ThemeService {
  private readonly media =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  private readonly systemDark = signal(this.media?.matches ?? false);
  private readonly storedMode = signal<ThemeMode>(this.readStored());

  readonly mode = this.storedMode.asReadonly();
  readonly resolved = computed<'light' | 'dark'>(() => {
    const mode = this.storedMode();
    if (mode === 'light' || mode === 'dark') return mode;
    return this.systemDark() ? 'dark' : 'light';
  });

  constructor() {
    this.applyMeta(this.storedMode());
    const onMediaChange = (event: MediaQueryListEvent) => this.systemDark.set(event.matches);
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        const next = this.readStored();
        this.storedMode.set(next);
        this.applyMeta(next);
      }
    };
    this.media?.addEventListener('change', onMediaChange);
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }
    inject(DestroyRef).onDestroy(() => {
      this.media?.removeEventListener('change', onMediaChange);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    });
  }

  setMode(mode: ThemeMode): void {
    this.storedMode.set(mode);
    this.writeStored(mode);
    this.applyMeta(mode);
  }

  toggle(): void {
    const target: 'light' | 'dark' = this.resolved() === 'dark' ? 'light' : 'dark';
    const systemPref: 'light' | 'dark' = this.systemDark() ? 'dark' : 'light';
    this.setMode(target === systemPref ? 'system' : target);
  }

  private readStored(): ThemeMode {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      if (value === 'light' || value === 'dark') return value;
    } catch {
      // Ignore storage access restrictions.
    }
    return 'system';
  }

  private writeStored(mode: ThemeMode): void {
    try {
      if (mode === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Ignore storage access restrictions.
    }
  }

  private applyMeta(mode: ThemeMode): void {
    if (typeof document === 'undefined') return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) {
      meta.content = mode === 'system' ? 'light dark' : mode;
    }
  }
}
