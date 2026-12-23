import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { accountDestination, Auth, authInterceptor, guestGuard } from './auth';

describe('account authentication', () => {
  it('only accepts known account destinations after login', () => {
    expect(accountDestination('/sessions')).toBe('/sessions');
    expect(accountDestination('/friends')).toBe('/friends');
    expect(accountDestination('/chats/123e4567-e89b-12d3-a456-426614174000')).toBe(
      '/chats/123e4567-e89b-12d3-a456-426614174000',
    );
    expect(accountDestination('//elsewhere.example')).toBe('/chats');
  });

  it('uses the coordinated refresh result, retries once, and scopes the bearer', async () => {
    const previous = { accessToken: 'old', sessionId: 'session', expiresIn: 0 };
    const updated = { ...previous, accessToken: 'new' };
    let current = previous;
    let finishRefresh!: (access: typeof updated) => void;
    const sharedRefresh = new Promise<typeof updated>((resolve) => {
      finishRefresh = resolve;
    });
    const refresh = vi.fn(() => sharedRefresh);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { access: () => current, refresh } },
      ],
    });
    const client = TestBed.inject(HttpClient);
    const http = TestBed.inject(HttpTestingController);

    const outside = firstValueFrom(client.get('https://example.test/api/v1/users/me'));
    const external = http.expectOne('https://example.test/api/v1/users/me');
    expect(external.request.headers.has('Authorization')).toBe(false);
    external.flush({});
    await outside;

    const profile = firstValueFrom(client.get('/api/v1/users/me'));
    const sessions = firstValueFrom(client.get('/api/v1/auth/sessions'));
    for (const path of ['/api/v1/users/me', '/api/v1/auth/sessions']) {
      const request = http.expectOne(path);
      expect(request.request.headers.get('Authorization')).toBe('Bearer old');
      request.flush({}, { status: 401, statusText: 'Unauthorized' });
    }
    const failed = expect(sessions).rejects.toMatchObject({ status: 401 });
    current = updated;
    finishRefresh(updated);
    await sharedRefresh;
    const profileRetry = http.expectOne('/api/v1/users/me');
    expect(profileRetry.request.headers.get('Authorization')).toBe('Bearer new');
    profileRetry.flush({ username: 'alice' });
    const retry = http.expectOne('/api/v1/auth/sessions');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
    retry.flush({}, { status: 401, statusText: 'Unauthorized' });
    await failed;
    // The profile request is resolved by the same shared refresh result.
    http.verify();
    await expect(profile).resolves.toEqual({ username: 'alice' });
  });

  it('allows guests on the landing page and redirects signed-in users to chats', async () => {
    let status: 'signedOut' | 'signedIn' = 'signedOut';
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Auth,
          useValue: { ready: Promise.resolve(), state: () => status },
        },
      ],
    });
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/' } as RouterStateSnapshot;

    const guestResult = await TestBed.runInInjectionContext(() => guestGuard(route, state));
    expect(guestResult).toBe(true);

    status = 'signedIn';
    const signedInResult = await TestBed.runInInjectionContext(() => guestGuard(route, state));
    expect(signedInResult).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(signedInResult as UrlTree)).toBe('/chats');
  });
});
