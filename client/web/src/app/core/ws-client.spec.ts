import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Auth } from '../account/auth';
import { WS_FACTORY, WsClient } from './ws-client';

class FakeWebSocket extends EventTarget {
  static readonly OPEN = 1;
  readyState: number = WebSocket.CONNECTING;
  sent: string[] = [];
  closeCalls: Array<{ code?: number; reason?: string }> = [];

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number, reason?: string) {
    this.readyState = WebSocket.CLOSED;
    this.closeCalls.push({ code, reason });
  }

  emitOpen() {
    this.readyState = WebSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  emitMessage(payload: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
  }

  emitClose(code: number) {
    this.readyState = WebSocket.CLOSED;
    this.dispatchEvent(new CloseEvent('close', { code }));
  }
}

describe('WsClient', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('mints a one-time ticket, connects, and refreshes auth on 4001 close', async () => {
    vi.useFakeTimers();
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedOut');
    const refresh = vi.fn().mockResolvedValue(null);
    const sockets: FakeWebSocket[] = [];

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { state: authState.asReadonly(), refresh } },
        {
          provide: WS_FACTORY,
          useValue: () => {
            const ws = new FakeWebSocket();
            sockets.push(ws);
            return ws as unknown as WebSocket;
          },
        },
      ],
    });

    const client = TestBed.inject(WsClient);
    const http = TestBed.inject(HttpTestingController);
    const received: string[] = [];
    client.events$.subscribe((ev) => received.push(ev.type));

    authState.set('signedIn');
    TestBed.flushEffects();

    const ticketReq = http.expectOne('/api/v1/ws/ticket');
    ticketReq.flush({ ticket: 'abc_ticket', expiresIn: 30 });
    await vi.runAllTicks();

    expect(sockets.length).toBe(1);
    sockets[0].emitOpen();
    expect(client.state()).toBe('connected');

    sockets[0].emitMessage({
      type: 'hello',
      payload: { connectionId: 'c1', userId: 'u1', heartbeatIntervalMs: 25000 },
    });
    expect(received).toContain('hello');

    sockets[0].emitClose(4001);
    await vi.runAllTicks();
    expect(refresh).toHaveBeenCalledTimes(1);
    http.verify();
  });

  it('reconnects with backoff and recovers immediately on browser online event', async () => {
    vi.useFakeTimers();
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedIn');
    const sockets: FakeWebSocket[] = [];

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { state: authState.asReadonly(), refresh: vi.fn() } },
        {
          provide: WS_FACTORY,
          useValue: () => {
            const ws = new FakeWebSocket();
            sockets.push(ws);
            return ws as unknown as WebSocket;
          },
        },
      ],
    });

    const client = TestBed.inject(WsClient);
    const http = TestBed.inject(HttpTestingController);
    TestBed.flushEffects();

    http.expectOne('/api/v1/ws/ticket').flush({ ticket: 't1', expiresIn: 30 });
    await vi.runAllTicks();
    sockets[0].emitOpen();
    sockets[0].emitClose(1006);

    expect(client.state()).toBe('reconnecting');
    window.dispatchEvent(new Event('online'));
    await vi.runAllTicks();

    http.expectOne('/api/v1/ws/ticket').flush({ ticket: 't2', expiresIn: 30 });
    await vi.runAllTicks();
    expect(sockets.length).toBe(2);
    http.verify();
  });
});
