import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import '../core/notification-service';
import { AccountApi } from './account-api';
import { Auth } from './auth';
import { CredentialsPage } from './credentials-page';

function setup(
  registration: boolean,
  overrides?: {
    auth?: Partial<Auth>;
    api?: Partial<AccountApi>;
    queryParams?: Record<string, string>;
  },
) {
  const login = vi.fn<Auth['login']>(async () => undefined);
  const register = vi.fn<AccountApi['register']>();
  TestBed.configureTestingModule({
    imports: [CredentialsPage],
    providers: [
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: {
          snapshot: {
            data: { registration },
            queryParamMap: convertToParamMap(overrides?.queryParams ?? {}),
          },
        },
      },
      {
        provide: Auth,
        useValue: {
          state: () => 'signedOut',
          restore: vi.fn(async () => undefined),
          login,
          ...overrides?.auth,
        },
      },
      {
        provide: AccountApi,
        useValue: {
          register,
          ...overrides?.api,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(CredentialsPage);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, login, register };
}

function setInputValue(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('CredentialsPage', () => {
  it('shows inline errors per invalid field on registration submit and focuses the first invalid input', async () => {
    const { fixture, el, register } = setup(true);
    const displayName = el.querySelector<HTMLInputElement>('#display-name')!;
    const username = el.querySelector<HTMLInputElement>('#username')!;
    const password = el.querySelector<HTMLInputElement>('#password')!;
    const form = el.querySelector<HTMLFormElement>('form')!;

    setInputValue(displayName, 'Apple Guy');
    setInputValue(username, 'appl-01');
    setInputValue(password, 'ihaveairm1');
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();

    const usernameError = el.querySelector('#username-error');
    const passwordError = el.querySelector('#password-error');
    expect(usernameError?.textContent).toContain('Username');
    expect(passwordError?.textContent).toContain('Password');
    expect(username.getAttribute('aria-invalid')).toBe('true');
    expect(username.getAttribute('aria-describedby')).toContain('username-error');
    expect(username.getAttribute('aria-describedby')).toContain('username-hint');
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(password.getAttribute('aria-describedby')).toContain('password-error');
    expect(password.getAttribute('aria-describedby')).toContain('password-hint');
    expect(el.querySelector('.m3-error-banner')).toBeNull();
    expect(document.activeElement).toBe(username);
    expect(register).not.toHaveBeenCalled();

    setInputValue(username, 'appl_01');
    fixture.detectChanges();

    expect(el.querySelector('#username-error')).toBeNull();
    expect(username.getAttribute('aria-invalid')).toBe('false');
    expect(username.getAttribute('aria-describedby')).toBe('username-hint');
  });

  it('keeps the bottom error banner for API errors on sign-in', async () => {
    const login = vi.fn<Auth['login']>(async () => {
      throw new Error('Authentication is missing or invalid.');
    });
    const { fixture, el } = setup(false, { auth: { login } });
    const username = el.querySelector<HTMLInputElement>('#username')!;
    const password = el.querySelector<HTMLInputElement>('#password')!;
    const form = el.querySelector<HTMLFormElement>('form')!;

    setInputValue(username, 'alice');
    setInputValue(password, 'wrong-password-123');
    fixture.detectChanges();

    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(login).toHaveBeenCalledTimes(1);
    const banner = el.querySelector('.m3-error-banner');
    expect(banner?.textContent).toContain('Authentication is missing or invalid.');
  });

  it('redirects away from login with replaceUrl when auth state becomes signedIn and renders logo badge', () => {
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedOut');
    const { fixture, el } = setup(false, {
      auth: { state: authState.asReadonly() },
      queryParams: { returnUrl: '/chats' },
    });
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    expect(el.querySelector('[data-veil-logo-badge]')).not.toBeNull();
    expect(navigateSpy).not.toHaveBeenCalled();

    authState.set('signedIn');
    fixture.detectChanges();

    expect(navigateSpy).toHaveBeenCalledWith('/chats', { replaceUrl: true });
  });
});
