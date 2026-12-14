import {
  computed,
  DestroyRef,
  effect,
  inject,
  InjectionToken,
  Service,
  signal,
} from '@angular/core';
import { Auth } from '../account/auth';
import { PresenceStatus } from '../social/social-api';
import { SocialStore } from '../social/social-store';
import { WsClient } from './ws-client';

export const IDLE_TIMEOUT_MS = new InjectionToken<number>('IDLE_TIMEOUT_MS', {
  providedIn: 'root',
  factory: () => 10 * 60 * 1000,
});

@Service()
export class PresenceTracker {
  private readonly auth = inject(Auth);
  private readonly ws = inject(WsClient);
  private readonly social = inject(SocialStore);
  private readonly idleTimeoutMs = inject(IDLE_TIMEOUT_MS);

  private readonly manualAwayState = signal(false);
  private readonly idleAwayState = signal(false);

  readonly manualAway = this.manualAwayState.asReadonly();
  readonly idleAway = this.idleAwayState.asReadonly();

  readonly effectiveStatus = computed<PresenceStatus>(() => {
    if (this.ws.state() !== 'connected' || this.social.privacy()?.showOnlineStatus === false) {
      return 'offline';
    }
    return this.manualAwayState() || this.idleAwayState() ? 'away' : 'online';
  });

  private idleTimer?: ReturnType<typeof setTimeout>;
  private lastActivityHandledAt = 0;

  constructor() {
    effect(() => {
      const state = this.auth.state();
      if (state === 'signedIn') {
        this.resetIdleTimer();
      } else if (state === 'signedOut') {
        this.clearTimer();
        this.manualAwayState.set(false);
        this.idleAwayState.set(false);
      }
    });

    const sub = this.ws.events$.subscribe((event) => {
      if (event.type === 'hello' && (this.manualAwayState() || this.idleAwayState())) {
        this.ws.send('presence.status', { status: 'away' });
      }
    });

    const onActivity = () => this.recordActivity(false);
    const onPointerOrKey = () => this.recordActivity(true);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        this.recordActivity(true);
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', onPointerOrKey, { passive: true });
      window.addEventListener('keydown', onPointerOrKey, { passive: true });
      window.addEventListener('mousemove', onActivity, { passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      this.clearTimer();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', onPointerOrKey);
        window.removeEventListener('keydown', onPointerOrKey);
        window.removeEventListener('mousemove', onActivity);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    });
  }

  setManualAway(away: boolean): void {
    this.manualAwayState.set(away);
    if (!away) {
      this.idleAwayState.set(false);
      this.resetIdleTimer();
    }
    this.pushDesiredStatus();
  }

  private recordActivity(immediate: boolean): void {
    if (this.auth.state() !== 'signedIn') return;
    const now = Date.now();
    if (!immediate && !this.idleAwayState() && now - this.lastActivityHandledAt < 15_000) {
      return;
    }
    this.lastActivityHandledAt = now;
    const wasIdleAway = this.idleAwayState();
    this.idleAwayState.set(false);
    this.resetIdleTimer();
    if (wasIdleAway && !this.manualAwayState()) {
      this.pushDesiredStatus();
    }
  }

  private resetIdleTimer(): void {
    this.clearTimer();
    if (this.auth.state() !== 'signedIn') return;
    this.idleTimer = setTimeout(() => {
      if (this.auth.state() !== 'signedIn') return;
      if (!this.idleAwayState()) {
        this.idleAwayState.set(true);
        if (!this.manualAwayState()) {
          this.pushDesiredStatus();
        }
      }
    }, this.idleTimeoutMs);
  }

  private pushDesiredStatus(): void {
    if (this.ws.state() !== 'connected') return;
    const desired = this.manualAwayState() || this.idleAwayState() ? 'away' : 'online';
    this.ws.send('presence.status', { status: desired });
  }

  private clearTimer(): void {
    if (this.idleTimer !== undefined) {
      clearTimeout(this.idleTimer);
      this.idleTimer = undefined;
    }
  }
}
