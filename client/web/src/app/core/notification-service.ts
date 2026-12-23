import { DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Auth } from '../account/auth';
import { ConversationView, MessageView } from '../chat/chat-api';
import { FriendRequestView, UserSummary } from '../social/social-api';
import { NotificationApi, NotificationPreferences } from './notification-api';
import { WsClient } from './ws-client';

export interface VeilDesktopNotificationOptions {
  title: string;
  body: string;
  tag?: string;
  conversationId?: string;
  route?: string;
}

export interface VeilDesktopAuthBridge {
  getRefreshToken(): Promise<string | null>;
  setRefreshToken(token: string): Promise<void>;
  clearRefreshToken(): Promise<void>;
}

export interface VeilDesktopBridge {
  isDesktop?: boolean;
  platform?: string;
  notify(opts: VeilDesktopNotificationOptions): void;
  dismissNotification?(tag: string): void;
  setBadgeCount?(count: number): void;
  onNavigate?(listener: (route: string) => void): () => void;
  auth?: VeilDesktopAuthBridge;
}

declare global {
  interface Window {
    veilDesktop?: VeilDesktopBridge;
  }
}

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

const DEFAULT_PREFERENCES: NotificationPreferences = {
  messagesEnabled: true,
  friendRequestsEnabled: true,
  callsEnabled: true,
  soundEnabled: true,
  showPreview: true,
};

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly api = inject(NotificationApi);
  private readonly auth = inject(Auth);
  private readonly ws = inject(WsClient);
  private readonly router = inject(Router);

  readonly preferences = signal<NotificationPreferences | null>(null);
  readonly permission = signal<BrowserNotificationPermission>(this.readPermission());
  readonly loading = signal(false);

  private initialHelloSeen = false;
  private readonly activeByTag = new Map<string, Notification>();
  private audioCtx: AudioContext | null = null;

  constructor() {
    effect(() => {
      const state = this.auth.state();
      if (state === 'signedIn') {
        void this.loadPreferences();
      } else if (state === 'signedOut') {
        this.reset();
      }
    });

    const sub = this.ws.events$.subscribe((event) => {
      if (event.type === 'hello') {
        if (this.initialHelloSeen) {
          void this.loadPreferences();
        }
        this.initialHelloSeen = true;
      } else if (event.type === 'preferences.updated') {
        const payload = event.payload as { scope?: string } | null;
        if (payload?.scope === 'notifications') {
          void this.loadPreferences();
        }
      }
    });

    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      this.closeAll();
      if (this.audioCtx) {
        void this.audioCtx.close().catch(() => {});
        this.audioCtx = null;
      }
    });
  }

  async loadPreferences(): Promise<void> {
    if (this.auth.state() !== 'signedIn') return;
    this.loading.set(true);
    try {
      const prefs = await this.api.preferences();
      this.preferences.set(prefs);
    } catch {
      // Retain existing preferences or defaults if offline.
    } finally {
      this.loading.set(false);
    }
  }

  async updatePreferences(patch: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
    const prev = this.preferences();
    this.preferences.set({ ...(prev ?? DEFAULT_PREFERENCES), ...patch });
    try {
      const updated = await this.api.updatePreferences(patch);
      this.preferences.set(updated);
      return updated;
    } catch (err) {
      this.preferences.update((current) => {
        if (!prev || !current) return prev;
        const rolledBack = { ...current };
        for (const key of Object.keys(patch) as (keyof NotificationPreferences)[]) {
          rolledBack[key] = prev[key];
        }
        return rolledBack;
      });
      throw err;
    }
  }

  async requestPermission(): Promise<BrowserNotificationPermission> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      this.permission.set('unsupported');
      return 'unsupported';
    }
    try {
      const next = await Notification.requestPermission();
      this.permission.set(next);
      return next;
    } catch {
      const current = this.readPermission();
      this.permission.set(current);
      return current;
    }
  }

  notifyMessage(conv: ConversationView | undefined, message: MessageView): void {
    const prefs = this.effectivePreferences();
    if (!prefs.messagesEnabled || conv?.muted) {
      return;
    }
    const kind = conv?.kind ?? 'direct';
    const senderName =
      message.senderDisplayName ?? message.senderUsername ?? conv?.peer?.displayName ?? 'Someone';
    const title = kind === 'group' ? (conv?.title ?? 'Group chat') : senderName;
    const body = prefs.showPreview
      ? this.formatMessagePreview(kind, senderName, message)
      : 'New message';
    const route = `${kind === 'group' ? '/groups' : '/chats'}/${encodeURIComponent(message.conversationId)}`;
    this.deliver({
      title,
      body,
      tag: `conv:${message.conversationId}`,
      conversationId: message.conversationId,
      route,
    });
  }

  notifyFriendRequest(request: FriendRequestView): void {
    const prefs = this.effectivePreferences();
    if (!prefs.friendRequestsEnabled) {
      return;
    }
    const name = request.peer.displayName || request.peer.username;
    this.deliver({
      title: 'Friend request',
      body: `${name} sent you a friend request`,
      tag: `fr:${request.id}`,
      route: '/friends',
    });
  }

  notifyIncomingCall(call: {
    callId: string;
    conversationId: string;
    caller: UserSummary;
    mediaType: 'audio' | 'video';
  }): void {
    const prefs = this.effectivePreferences();
    if (!prefs.callsEnabled) {
      return;
    }
    const name = call.caller.displayName || call.caller.username;
    const label = call.mediaType === 'video' ? 'Incoming video call' : 'Incoming voice call';
    this.deliver({
      title: name,
      body: label,
      tag: `call:${call.callId}`,
      conversationId: call.conversationId,
      route: `/chats/${encodeURIComponent(call.conversationId)}`,
    });
  }

  notifyMissedCall(call: {
    callId: string;
    conversationId: string;
    peer: UserSummary;
    mediaType: 'audio' | 'video';
  }): void {
    const prefs = this.effectivePreferences();
    if (!prefs.callsEnabled) {
      return;
    }
    const name = call.peer.displayName || call.peer.username;
    const label = call.mediaType === 'video' ? 'Missed video call' : 'Missed voice call';
    this.deliver({
      title: name,
      body: label,
      tag: `call:${call.callId}`,
      conversationId: call.conversationId,
      route: `/chats/${encodeURIComponent(call.conversationId)}`,
    });
  }

  dismissConversation(conversationId: string): void {
    this.dismissTag(`conv:${conversationId}`);
  }

  dismissCall(callId: string): void {
    this.dismissTag(`call:${callId}`);
  }

  dismissTag(tag: string): void {
    const active = this.activeByTag.get(tag);
    if (active) {
      try {
        active.close();
      } catch {
        // Ignore close errors.
      }
      this.activeByTag.delete(tag);
    }
    if (typeof window !== 'undefined') {
      window.veilDesktop?.dismissNotification?.(tag);
    }
  }

  shouldShowInAppToast(conv: ConversationView | undefined): boolean {
    const prefs = this.effectivePreferences();
    return prefs.messagesEnabled && !conv?.muted;
  }

  private effectivePreferences(): NotificationPreferences {
    return this.preferences() ?? DEFAULT_PREFERENCES;
  }

  private deliver(opts: VeilDesktopNotificationOptions): void {
    if (this.effectivePreferences().soundEnabled) {
      this.playChime();
    }
    if (typeof window === 'undefined') {
      return;
    }
    if (window.veilDesktop?.notify) {
      window.veilDesktop.notify(opts);
      return;
    }
    if (!('Notification' in window) || Notification.permission !== 'granted') {
      return;
    }
    if (opts.tag) {
      const previous = this.activeByTag.get(opts.tag);
      if (previous) {
        try {
          previous.close();
        } catch {
          // Ignore close errors.
        }
      }
    }
    try {
      const notification = new Notification(opts.title, {
        body: opts.body,
        tag: opts.tag,
      });
      if (opts.tag) {
        this.activeByTag.set(opts.tag, notification);
      }
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          // Ignore focus errors.
        }
        if (opts.route) {
          void this.router.navigateByUrl(opts.route);
        }
        notification.close();
      };
      notification.onclose = () => {
        if (opts.tag && this.activeByTag.get(opts.tag) === notification) {
          this.activeByTag.delete(opts.tag);
        }
      };
    } catch {
      // Ignore environments where constructing Notification directly throws.
    }
  }

  private formatMessagePreview(
    kind: 'direct' | 'group',
    senderName: string,
    message: MessageView,
  ): string {
    const content =
      message.kind === 'call'
        ? message.call?.mediaType === 'video'
          ? 'Video call'
          : 'Voice call'
        : message.body.trim() ||
          ((message.attachments?.length ?? 0) > 1 ? 'Sent attachments' : 'Sent an attachment');
    return kind === 'group' ? `${senderName}: ${content}` : content;
  }

  private playChime(): void {
    if (typeof window === 'undefined') return;
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    try {
      const ctx = this.audioCtx ?? new AudioCtor();
      this.audioCtx = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    } catch {
      // Audio playback may be blocked in headless or autoplay-restricted environments.
    }
  }

  private closeAll(): void {
    for (const notification of this.activeByTag.values()) {
      try {
        notification.close();
      } catch {
        // Ignore close errors.
      }
    }
    this.activeByTag.clear();
  }

  private readPermission(): BrowserNotificationPermission {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  }

  private reset(): void {
    this.preferences.set(null);
    this.initialHelloSeen = false;
    this.closeAll();
  }
}
