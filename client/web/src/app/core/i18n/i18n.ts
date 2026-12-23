import { effect, Service, signal } from '@angular/core';
import { EN_MESSAGES, TranslationKey } from './en';
import { VI_MESSAGES } from './vi';

export type Locale = 'en' | 'vi';

const LOCALE_STORAGE_KEY = 'veil-locale';

function detectInitialLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'en' || stored === 'vi') {
      return stored;
    }
  } catch {
    // Ignore storage access errors.
  }
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('vi')) {
    return 'vi';
  }
  return 'en';
}

@Service()
export class I18nService {
  private readonly current = signal<Locale>(detectInitialLocale());

  readonly locale = this.current.asReadonly();

  constructor() {
    effect(() => {
      const lang = this.current();
      if (typeof document !== 'undefined') {
        document.documentElement.lang = lang;
      }
    });
  }

  setLocale(locale: Locale): void {
    this.current.set(locale);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage access errors.
    }
  }

  toggle(): void {
    this.setLocale(this.current() === 'vi' ? 'en' : 'vi');
  }

  t(key: TranslationKey, params?: Record<string, string | number>): string {
    const dictionary = this.current() === 'vi' ? VI_MESSAGES : EN_MESSAGES;
    const template = dictionary[key];
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (_match, name: string) =>
      Object.hasOwn(params, name) ? String(params[name]) : `{${name}}`,
    );
  }
}
