import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['palette'];
  });

  it('defaults to graphite palette and updates palette persistence and DOM attribute', () => {
    const theme = TestBed.inject(ThemeService);
    expect(theme.palette()).toBe('graphite');
    expect(document.documentElement.dataset['palette']).toBe('graphite');

    theme.setPalette('sage');
    expect(theme.palette()).toBe('sage');
    expect(localStorage.getItem('veil-palette')).toBe('sage');
    expect(document.documentElement.dataset['palette']).toBe('sage');

    theme.setPalette('graphite');
    expect(localStorage.getItem('veil-palette')).toBeNull();
    expect(document.documentElement.dataset['palette']).toBe('graphite');
  });

  it('supports explicit light/dark, schedule, and toggle modes', () => {
    const theme = TestBed.inject(ThemeService);
    theme.setMode('dark');
    expect(theme.mode()).toBe('dark');
    expect(theme.resolved()).toBe('dark');
    expect(localStorage.getItem('veil-color-scheme')).toBe('dark');

    theme.toggle();
    expect(theme.resolved()).toBe('light');

    theme.setMode('schedule');
    expect(theme.mode()).toBe('schedule');
    expect(localStorage.getItem('veil-color-scheme')).toBe('schedule');
    expect(['light', 'dark']).toContain(theme.resolved());
  });
});
