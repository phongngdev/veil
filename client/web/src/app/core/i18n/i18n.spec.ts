import { TestBed } from '@angular/core/testing';
import { I18nService } from './i18n';

describe('I18nService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
  });

  it('defaults to English in JSDOM and switches cleanly to Vietnamese with persistence', () => {
    const i18n = TestBed.inject(I18nService);
    expect(i18n.locale()).toBe('en');
    expect(i18n.t('nav.chats')).toBe('Chats');

    i18n.setLocale('vi');
    TestBed.flushEffects();
    expect(i18n.locale()).toBe('vi');
    expect(i18n.t('nav.chats')).toBe('Trò chuyện');
    expect(i18n.t('chat.seenBy', { count: 3 })).toBe('Đã xem bởi 3');
    expect(localStorage.getItem('veil-locale')).toBe('vi');
    expect(document.documentElement.lang).toBe('vi');

    i18n.toggle();
    TestBed.flushEffects();
    expect(i18n.locale()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
