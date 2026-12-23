import { TestBed } from '@angular/core/testing';
import { EmojiPicker } from './emoji-picker';

describe('EmojiPicker', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders default smiley emojis', () => {
    TestBed.configureTestingModule({
      imports: [EmojiPicker],
    });
    const fixture = TestBed.createComponent(EmojiPicker);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    expect(el.querySelector('button[aria-label="Grinning face"]')?.textContent?.trim()).toBe('😀');
  });

  it('filters emojis by search keyword and shows an empty state when nothing matches', () => {
    TestBed.configureTestingModule({
      imports: [EmojiPicker],
    });
    const fixture = TestBed.createComponent(EmojiPicker);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const search = el.querySelector('input[type="search"]') as HTMLInputElement;

    search.value = 'coffee';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelector('button[aria-label="Hot beverage"]')?.textContent?.trim()).toBe('☕');
    expect(el.querySelector('button[aria-label="Grinning face"]')).toBeNull();

    search.value = 'zzzznotanemoji';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).toContain('No emojis found');
  });

  it('emits emojiSelect and records the emoji in recently used storage', () => {
    TestBed.configureTestingModule({
      imports: [EmojiPicker],
    });
    const fixture = TestBed.createComponent(EmojiPicker);
    const emitted: string[] = [];
    fixture.componentInstance.emojiSelect.subscribe((value) => emitted.push(value));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector('button[aria-label="Grinning face"]') as HTMLButtonElement;
    button.click();
    fixture.detectChanges();

    expect(emitted).toEqual(['😀']);
    expect(JSON.parse(localStorage.getItem('veil-recent-emojis') ?? '[]')).toEqual(['😀']);
    expect(el.querySelector('button[aria-label="Recently used"]')).not.toBeNull();
  });
});
