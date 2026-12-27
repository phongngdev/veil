import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { DestroyRef, inject, Service, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, firstValueFrom, from, switchMap, throwError } from 'rxjs';

const webAuth = '/api/v1/auth/web';
const nativeAuth = '/api/v1/auth/native';

interface Access {
  accessToken: string;
  expiresIn: number;
  sessionId: string;
}

interface NativeAccess extends Access {
  refreshToken: string;
}

export interface Credentials {
  username: string;
  password: string;
}

export function accountDestination(returnUrl: string | null): string {
  if (!returnUrl) return '/chats';
  if (
    returnUrl === '/friends' ||
    returnUrl === '/settings' ||
    returnUrl === '/profile' ||
    returnUrl === '/sessions' ||
    returnUrl === '/chats' ||
    returnUrl === '/groups' ||
    /^\/users\/[a-z0-9_]{3,32}$/i.test(returnUrl) ||
    /^\/(chats|groups)\/[0-9a-f-]+$/i.test(returnUrl) ||
    /^\/invite\/[A-Za-z0-9_-]+$/.test(returnUrl)
  ) {
    return returnUrl;
  }
  return '/chats';
}

@Service()
export class Auth {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('veil-auth') : undefined;
  private readonly current = signal<Access | null>(null);
  private readonly status = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>(
    'restoring',
  );
  private refreshing?: Promise<Access | null>;
  private generation = 0;
  private desktopLockChain: Promise<unknown> = Promise.resolve();

  readonly access = this.current.asReadonly();
  readonly state = this.status.asReadonly();
  readonly ready = this.restore();

  constructor() {
    this.channel?.addEventListener('message', () => this.clear(true));
    inject(DestroyRef).onDestroy(() => this.channel?.close());
  }

  async restore(): Promise<void> {
    try {
      await this.refresh();
    } catch {
      if (!this.current()) this.status.set('unavailable');
    }
  }

  async login(credentials: Credentials): Promise<void> {
    await this.lock(async () => {
      const desktop = this.desktopAuth();
      const loginPayload = {
        ...credentials,
        platform: this.clientPlatform(),
        deviceName: this.clientDeviceName(),
      };
      if (desktop) {
        const access = await firstValueFrom(
          this.http.post<NativeAccess>(nativeAuth + '/login', loginPayload, { timeout: 10_000 }),
        );
        await desktop.setRefreshToken(access.refreshToken);
        this.generation++;
        this.setAccess({
          accessToken: access.accessToken,
          expiresIn: access.expiresIn,
          sessionId: access.sessionId,
        });
        return;
      }
      await this.csrf();
      const access = await firstValueFrom(
        this.http.post<Access>(webAuth + '/login', loginPayload, { timeout: 10_000 }),
      );
      this.generation++;
      this.setAccess(access);
      this.channel?.postMessage('changed');
    });
  }

  async logout(): Promise<void> {
    const desktop = this.desktopAuth();
    if (desktop) {
      await this.lock(async () => {
        const refreshToken = await desktop.getRefreshToken();
        if (refreshToken) {
          try {
            await firstValueFrom(
              this.http.post<void>(nativeAuth + '/logout', { refreshToken }, { timeout: 10_000 }),
            );
          } catch {
            // Always clear the local credential even if the server cannot be reached.
          }
        }
        await desktop.clearRefreshToken();
        this.clear(true);
      });
      return;
    }
    const sessionId = this.current()?.sessionId;
    await this.lock(async () => {
      if (!sessionId || this.current()?.sessionId !== sessionId) return;
      await this.csrf();
      await firstValueFrom(
        this.http.post<void>(webAuth + '/logout', null, {
          headers: { 'X-Veil-Session': sessionId },
          timeout: 10_000,
        }),
      );
      this.clear(true);
      this.channel?.postMessage('changed');
    });
  }

  refresh(previous = this.current()): Promise<Access | null> {
    if (this.current() !== previous) return Promise.resolve(null);
    const generation = this.generation;
    this.refreshing ??= this.lock(async () => {
      if (generation !== this.generation) return null;
      const desktop = this.desktopAuth();
      if (desktop) {
        const refreshToken = await desktop.getRefreshToken();
        if (!refreshToken) {
          if (generation === this.generation) this.clear(!!previous);
          return null;
        }
        try {
          const response = await firstValueFrom(
            this.http.post<NativeAccess>(
              nativeAuth + '/refresh',
              { refreshToken },
              { timeout: 10_000 },
            ),
          );
          if (generation !== this.generation) return null;
          if (previous && previous.sessionId !== response.sessionId) {
            await desktop.clearRefreshToken();
            this.clear(true);
            return null;
          }
          await desktop.setRefreshToken(response.refreshToken);
          const access: Access = {
            accessToken: response.accessToken,
            expiresIn: response.expiresIn,
            sessionId: response.sessionId,
          };
          this.setAccess(access);
          return access;
        } catch (error: unknown) {
          if (error instanceof HttpErrorResponse && error.status === 401) {
            await desktop.clearRefreshToken();
            if (generation === this.generation) this.clear(!!previous);
            return null;
          }
          if (
            previous &&
            generation === this.generation &&
            (!(error instanceof HttpErrorResponse) ||
              error.status === 0 ||
              (error.status >= 500 && error.error?.code !== 'rate_limit_unavailable'))
          ) {
            // The server may already have consumed the rotated refresh token.
            await desktop.clearRefreshToken();
            this.clear(true);
          }
          throw error;
        }
      }
      await this.csrf();
      try {
        const access = await firstValueFrom(
          this.http.post<Access>(webAuth + '/refresh', null, { timeout: 10_000 }),
        );
        if (generation !== this.generation) return null;
        if (previous && previous.sessionId !== access.sessionId) {
          this.clear(true);
          return null;
        }
        this.setAccess(access);
        return access;
      } catch (error: unknown) {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          if (generation === this.generation) this.clear(!!previous);
          return null;
        }
        if (
          previous &&
          generation === this.generation &&
          (!(error instanceof HttpErrorResponse) ||
            error.status === 0 ||
            (error.status >= 500 && error.error?.code !== 'rate_limit_unavailable'))
        ) {
          // The server may already have consumed the token.
          this.clear(true);
        }
        throw error;
      }
    }).finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  private desktopAuth() {
    return typeof window !== 'undefined' ? window.veilDesktop?.auth : undefined;
  }

  private clientPlatform(): 'desktop' | 'web' {
    return typeof window !== 'undefined' && window.veilDesktop?.isDesktop ? 'desktop' : 'web';
  }

  private clientDeviceName(): string | undefined {
    if (typeof window === 'undefined') return undefined;
    if (window.veilDesktop?.isDesktop) {
      const os = window.veilDesktop.platform || 'Desktop';
      return `Veil Desktop (${os})`;
    }
    return undefined;
  }

  private csrf(): Promise<void> {
    return firstValueFrom(this.http.get<void>(webAuth + '/csrf', { timeout: 10_000 }));
  }

  private lock<T>(operation: () => Promise<T>): Promise<T> {
    if (this.desktopAuth() && (!navigator.locks || !this.channel)) {
      const next = this.desktopLockChain.then(operation, operation);
      this.desktopLockChain = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    }
    if (!navigator.locks || !this.channel) {
      return Promise.reject(
        new Error('This browser does not support secure session coordination.'),
      );
    }
    return navigator.locks.request('veil-auth', operation);
  }

  private setAccess(access: Access): void {
    this.current.set(access);
    this.status.set('signedIn');
  }

  private clear(redirect: boolean): void {
    this.generation++;
    this.current.set(null);
    this.status.set('signedOut');
    if (
      redirect &&
      /^\/(chats|groups|friends|settings|profile|sessions|invite)([/?#]|$)/.test(this.router.url)
    ) {
      void this.router.navigate(['/login'], {
        queryParams: { returnUrl: accountDestination(this.router.url.split(/[?#]/)[0]) },
      });
    }
  }
}

export const accountGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(Auth);
  const router = inject(Router);
  await auth.ready;
  return (
    auth.state() === 'signedIn' ||
    router.createUrlTree(['/login'], {
      queryParams: { returnUrl: accountDestination(state.url.split(/[?#]/)[0]) },
    })
  );
};

export const guestGuard: CanActivateFn = async () => {
  const auth = inject(Auth);
  const router = inject(Router);
  await auth.ready;
  if (auth.state() === 'signedIn') {
    return router.createUrlTree(['/chats']);
  }
  if (typeof window !== 'undefined' && window.veilDesktop?.isDesktop) {
    return router.createUrlTree(['/login']);
  }
  return true;
};

export const signedOutGuard: CanActivateFn = async (route) => {
  const auth = inject(Auth);
  const router = inject(Router);
  await auth.ready;
  if (auth.state() === 'signedIn') {
    return router.parseUrl(accountDestination(route.queryParamMap.get('returnUrl')));
  }
  return true;
};

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (
    !/^\/api\/v1\/(users|auth\/(sessions|password)|friends|blocks|conversations|attachments|invites|ws\/ticket|rtc|calls|e2ee|ai)(\/|\?|$)/.test(
      request.url,
    )
  ) {
    return next(request);
  }
  const auth = inject(Auth);
  const access = auth.access();
  if (!access) return next(request);

  const authorized = (token: string) =>
    request.clone({ setHeaders: { Authorization: 'Bearer ' + token } });
  return next(authorized(access.accessToken)).pipe(
    switchMap((event) =>
      auth.access()?.sessionId === access.sessionId
        ? [event]
        : throwError(() => new Error('The active session changed.')),
    ),
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        return throwError(() => error);
      }
      const current = auth.access();
      if (current?.sessionId !== access.sessionId) return throwError(() => error);
      return from(current === access ? auth.refresh(access) : Promise.resolve(current)).pipe(
        switchMap((updated) =>
          updated?.sessionId === access.sessionId && auth.access()?.sessionId === access.sessionId
            ? next(authorized(updated.accessToken)).pipe(
                switchMap((event) =>
                  auth.access()?.sessionId === access.sessionId
                    ? [event]
                    : throwError(() => new Error('The active session changed.')),
                ),
              )
            : throwError(() => error),
        ),
      );
    }),
  );
};
