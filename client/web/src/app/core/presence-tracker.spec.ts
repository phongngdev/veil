import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Auth } from '../account/auth';
import { SocialStore } from '../social/social-store';
import { IDLE_TIMEOUT_MS, PresenceTracker } from './presence-tracker';
import { WsClient, WsConnectionState, WsEnvelope } from './ws-client';

describe('PresenceTracker', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('transitions to away after idle timeout and back to online on user activity', () => {
    vi.useFakeTimers();
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedIn');
    const wsState = signal<WsConnectionState>('connected');
    const events$ = new Subject<WsEnvelope>();
    const send = vi.fn().mockReturnValue(true);

    TestBed.configureTestingModule({
      providers: [
        { provide: Auth, useValue: { state: authState.asReadonly() } },
        {
          provide: WsClient,
          useValue: {
            state: wsState.asReadonly(),
            events$: events$.asObservable(),
            send,
          },
        },
        {
          provide: SocialStore,
          useValue: {
            privacy: signal({
              discoverable: true,
              allowFriendRequests: true,
              showOnlineStatus: true,
              showReadReceipts: true,
            }),
          },
        },
        { provide: IDLE_TIMEOUT_MS, useValue: 600_000 },
      ],
    });

    const tracker = TestBed.inject(PresenceTracker);
    TestBed.flushEffects();
    expect(tracker.effectiveStatus()).toBe('online');

    vi.advanceTimersByTime(600_000);
    expect(tracker.effectiveStatus()).toBe('away');
    expect(send).toHaveBeenCalledWith('presence.status', { status: 'away' });

    window.dispatchEvent(new Event('keydown'));
    expect(tracker.effectiveStatus()).toBe('online');
    expect(send).toHaveBeenCalledWith('presence.status', { status: 'online' });
  });

  it('keeps manual away even across activity until cleared', () => {
    vi.useFakeTimers();
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedIn');
    const wsState = signal<WsConnectionState>('connected');
    const events$ = new Subject<WsEnvelope>();
    const send = vi.fn().mockReturnValue(true);

    TestBed.configureTestingModule({
      providers: [
        { provide: Auth, useValue: { state: authState.asReadonly() } },
        {
          provide: WsClient,
          useValue: {
            state: wsState.asReadonly(),
            events$: events$.asObservable(),
            send,
          },
        },
        {
          provide: SocialStore,
          useValue: {
            privacy: signal({
              discoverable: true,
              allowFriendRequests: true,
              showOnlineStatus: true,
              showReadReceipts: true,
            }),
          },
        },
      ],
    });

    const tracker = TestBed.inject(PresenceTracker);
    TestBed.flushEffects();

    tracker.setManualAway(true);
    expect(tracker.effectiveStatus()).toBe('away');
    expect(send).toHaveBeenCalledWith('presence.status', { status: 'away' });

    window.dispatchEvent(new Event('pointerdown'));
    expect(tracker.effectiveStatus()).toBe('away');

    tracker.setManualAway(false);
    expect(tracker.effectiveStatus()).toBe('online');
    expect(send).toHaveBeenCalledWith('presence.status', { status: 'online' });
  });
});
