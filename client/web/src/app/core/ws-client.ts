import { HttpClient } from '@angular/common/http';
import { DestroyRef, effect, inject, InjectionToken, Service, signal } from '@angular/core';
import { firstValueFrom, Subject } from 'rxjs';
import { Auth } from '../account/auth';

export type WsConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface WsEnvelope<T = unknown> {
  type: string;
  requestId?: string | null;
  ts?: string;
  payload: T;
}

export interface WsTicketResponse {
  ticket: string;
  expiresIn: number;
}

export const WS_FACTORY = new InjectionToken<(url: string) => WebSocket>('WS_FACTORY', {
  providedIn: 'root',
  factory: () => (url: string) => new WebSocket(url),
});

@Service()
export class WsClient {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly createSocket = inject(WS_FACTORY);
  private readonly destroy = inject(DestroyRef);

  private readonly connectionState = signal<WsConnectionState>('disconnected');
  private readonly inboundSubject = new Subject<WsEnvelope>();

  private socket: WebSocket | null = null;
  private manualClose = false;
  private connecting = false;
  private attempt = 0;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private heartbeatTimer?: ReturnType<typeof setInterval>;
  private pongTimer?: ReturnType<typeof setTimeout>;
  private heartbeatMs = 25_000;

  readonly state = this.connectionState.asReadonly();
  readonly events$ = this.inboundSubject.asObservable();

  constructor() {
    effect(() => {
      const authState = this.auth.state();
      if (authState === 'signedIn') {
        void this.ensureConnected();
      } else if (authState === 'signedOut') {
        this.disconnect();
      }
    });

    const onOnline = () => {
      if (this.auth.state() === 'signedIn' && this.connectionState() === 'reconnecting') {
        this.clearReconnectTimer();
        this.attempt = 0;
        void this.ensureConnected();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
    }

    this.destroy.onDestroy(() => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
      }
      this.disconnect();
      this.inboundSubject.complete();
    });
  }

  async ensureConnected(): Promise<void> {
    if (
      this.connecting ||
      this.auth.state() !== 'signedIn' ||
      (this.socket &&
        (this.socket.readyState === WebSocket.OPEN ||
          this.socket.readyState === WebSocket.CONNECTING))
    ) {
      return;
    }

    this.manualClose = false;
    this.connecting = true;
    this.clearReconnectTimer();
    this.connectionState.set(this.attempt > 0 ? 'reconnecting' : 'connecting');

    try {
      const { ticket } = await firstValueFrom(
        this.http.post<WsTicketResponse>('/api/v1/ws/ticket', null, { timeout: 10_000 }),
      );
      if (this.manualClose || this.auth.state() !== 'signedIn') {
        this.connectionState.set('disconnected');
        return;
      }
      const ws = this.createSocket(this.buildWsUrl(ticket));
      this.socket = ws;

      ws.addEventListener('open', () => {
        if (this.socket !== ws) return;
        this.attempt = 0;
        this.connectionState.set('connected');
        this.startHeartbeat();
      });

      ws.addEventListener('message', (event) => {
        if (this.socket !== ws || typeof event.data !== 'string') return;
        try {
          const envelope = JSON.parse(event.data) as WsEnvelope;
          if (envelope.type === 'pong') {
            this.clearPongTimer();
            return;
          }
          if (
            envelope.type === 'hello' &&
            envelope.payload &&
            typeof envelope.payload === 'object' &&
            'heartbeatIntervalMs' in envelope.payload &&
            typeof (envelope.payload as { heartbeatIntervalMs?: unknown }).heartbeatIntervalMs ===
              'number'
          ) {
            this.heartbeatMs = (
              envelope.payload as { heartbeatIntervalMs: number }
            ).heartbeatIntervalMs;
            this.startHeartbeat();
          }
          this.inboundSubject.next(envelope);
        } catch {
          // Ignore malformed server frame.
        }
      });

      ws.addEventListener('close', (event) => {
        if (this.socket !== ws) return;
        this.socket = null;
        this.stopHeartbeat();
        if (this.manualClose || this.auth.state() !== 'signedIn') {
          this.connectionState.set('disconnected');
          return;
        }
        if (event.code === 4001) {
          void this.handleSessionRevoked();
          return;
        }
        this.scheduleReconnect();
      });

      ws.addEventListener('error', () => {
        // Close event follows error; handled there.
      });
    } catch {
      if (!this.manualClose && this.auth.state() === 'signedIn') {
        this.scheduleReconnect();
      } else {
        this.connectionState.set('disconnected');
      }
    } finally {
      this.connecting = false;
    }
  }

  disconnect(): void {
    this.manualClose = true;
    this.attempt = 0;
    this.clearReconnectTimer();
    this.stopHeartbeat();
    if (this.socket) {
      const active = this.socket;
      this.socket = null;
      try {
        active.close(1000, 'client_disconnect');
      } catch {
        // Ignore close errors on already closed socket.
      }
    }
    this.connectionState.set('disconnected');
  }

  send(type: string, payload: unknown, requestId?: string): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.socket.send(
        JSON.stringify({
          type,
          requestId: requestId ?? crypto.randomUUID(),
          ts: new Date().toISOString(),
          payload,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }

  private async handleSessionRevoked(): Promise<void> {
    this.connectionState.set('reconnecting');
    try {
      await this.auth.refresh();
    } catch {
      // Auth.refresh handles clearing on terminal failures.
    }
    if (this.auth.state() === 'signedIn' && !this.manualClose) {
      this.scheduleReconnect();
    } else {
      this.connectionState.set('disconnected');
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    this.connectionState.set('reconnecting');
    const base = Math.min(30_000, 1000 * 2 ** Math.min(this.attempt, 5));
    const jittered = Math.round(base * (0.75 + Math.random() * 0.5));
    this.attempt++;
    this.reconnectTimer = setTimeout(() => {
      void this.ensureConnected();
    }, jittered);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
      this.send('ping', {});
      this.clearPongTimer();
      this.pongTimer = setTimeout(() => {
        try {
          this.socket?.close(4000, 'pong_timeout');
        } catch {
          // Ignore close error.
        }
      }, 10_000);
    }, this.heartbeatMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== undefined) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
    this.clearPongTimer();
  }

  private clearPongTimer(): void {
    if (this.pongTimer !== undefined) {
      clearTimeout(this.pongTimer);
      this.pongTimer = undefined;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== undefined) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  private buildWsUrl(ticket: string): string {
    if (typeof window === 'undefined') {
      return `/api/v1/ws?ticket=${encodeURIComponent(ticket)}`;
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/api/v1/ws?ticket=${encodeURIComponent(ticket)}`;
  }
}
