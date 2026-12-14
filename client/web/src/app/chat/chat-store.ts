import { computed, DestroyRef, effect, inject, Service, signal } from '@angular/core';
import { Auth } from '../account/auth';
import { WsClient, WsEnvelope } from '../core/ws-client';
import { PresenceStatus } from '../social/social-api';
import { ChatApi, ConversationView, MessageView } from './chat-api';

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  seq: number | null;
  senderId: string;
  clientMessageId: string;
  body: string;
  createdAt: string;
  status: 'sending' | 'sent' | 'failed';
}

@Service()
export class ChatStore {
  private readonly api = inject(ChatApi);
  private readonly auth = inject(Auth);
  private readonly ws = inject(WsClient);

  readonly myUserId = signal<string | null>(null);
  readonly conversations = signal<ConversationView[]>([]);
  readonly activeConversationId = signal<string | null>(null);
  readonly messagesByConversation = signal<Record<string, ChatMessageItem[]>>({});
  readonly hasMoreByConversation = signal<Record<string, boolean>>({});
  readonly typingByConversation = signal<Record<string, boolean>>({});
  readonly loadingConversations = signal(false);
  readonly loadingMessages = signal(false);
  readonly error = signal('');

  readonly totalUnreadCount = computed(() =>
    this.conversations().reduce((sum, conv) => sum + conv.unreadCount, 0),
  );
  readonly activeConversation = computed(
    () => this.conversations().find((c) => c.id === this.activeConversationId()) ?? null,
  );
  readonly activeMessages = computed(() => {
    const id = this.activeConversationId();
    return id ? (this.messagesByConversation()[id] ?? []) : [];
  });
  readonly activeHasMore = computed(() => {
    const id = this.activeConversationId();
    return id ? (this.hasMoreByConversation()[id] ?? false) : false;
  });
  readonly activePeerTyping = computed(() => {
    const id = this.activeConversationId();
    return id ? (this.typingByConversation()[id] ?? false) : false;
  });

  private initialHelloSeen = false;
  private readonly pendingByRequest = new Map<
    string,
    { conversationId: string; clientMessageId: string }
  >();
  private readonly typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private lastTypingSentAt = 0;
  private typingStopTimer?: ReturnType<typeof setTimeout>;
  private typingConversationId: string | null = null;

  constructor() {
    effect(() => {
      const state = this.auth.state();
      if (state === 'signedIn') {
        void this.loadConversations();
      } else if (state === 'signedOut') {
        this.reset();
      }
    });

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        const active = this.activeConversation();
        if (active && active.unreadCount > 0) {
          this.markConversationRead(active.id, active.lastSeq);
        }
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    const sub = this.ws.events$.subscribe((event) => this.handleWsEvent(event));

    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      for (const timer of this.typingTimers.values()) clearTimeout(timer);
      this.typingTimers.clear();
      if (this.typingStopTimer !== undefined) clearTimeout(this.typingStopTimer);
    });
  }

  async loadConversations(): Promise<void> {
    this.loadingConversations.set(true);
    try {
      const list = await this.api.conversations();
      this.conversations.set(list);
      this.error.set('');
    } catch {
      this.error.set('Could not load conversations.');
    } finally {
      this.loadingConversations.set(false);
    }
  }

  async selectConversation(conversationId: string | null): Promise<void> {
    this.activeConversationId.set(conversationId);
    if (!conversationId) return;

    if (!this.messagesByConversation()[conversationId]) {
      await this.loadLatestMessages(conversationId);
    } else {
      const conv = this.conversations().find((c) => c.id === conversationId);
      if (conv && conv.unreadCount > 0) {
        this.markConversationRead(conversationId, conv.lastSeq);
      }
    }
  }

  async openDirectConversation(peerUserId: string): Promise<ConversationView> {
    const conv = await this.api.openDirect(peerUserId);
    this.upsertConversation(conv);
    await this.selectConversation(conv.id);
    return conv;
  }

  async loadLatestMessages(conversationId: string): Promise<void> {
    this.loadingMessages.set(true);
    try {
      const page = await this.api.messages(conversationId, { limit: 50 });
      this.mergeMessages(conversationId, page.messages);
      this.hasMoreByConversation.update((map) => ({ ...map, [conversationId]: page.hasMore }));
      const last = page.messages.at(-1);
      if (last) {
        this.markConversationRead(conversationId, last.seq);
      }
    } finally {
      this.loadingMessages.set(false);
    }
  }

  async loadOlderMessages(conversationId: string): Promise<void> {
    const existing = this.messagesByConversation()[conversationId] ?? [];
    const firstSeq = existing.find((m) => m.seq !== null)?.seq;
    if (firstSeq === undefined || firstSeq === null) return;
    this.loadingMessages.set(true);
    try {
      const page = await this.api.messages(conversationId, { beforeSeq: firstSeq, limit: 50 });
      this.mergeMessages(conversationId, page.messages);
      this.hasMoreByConversation.update((map) => ({ ...map, [conversationId]: page.hasMore }));
    } finally {
      this.loadingMessages.set(false);
    }
  }

  sendMessage(conversationId: string, rawBody: string): void {
    const body = rawBody.trim();
    if (!body) return;
    const conv = this.conversations().find((c) => c.id === conversationId);
    if (conv && !conv.canSend) return;

    this.stopTypingNow(conversationId);

    const clientMessageId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const optimistic: ChatMessageItem = {
      id: clientMessageId,
      conversationId,
      seq: null,
      senderId: this.myUserId() ?? 'me',
      clientMessageId,
      body,
      createdAt: new Date().toISOString(),
      status: 'sending',
    };

    this.messagesByConversation.update((map) => ({
      ...map,
      [conversationId]: [...(map[conversationId] ?? []), optimistic],
    }));

    this.pendingByRequest.set(requestId, { conversationId, clientMessageId });
    const sent = this.ws.send('message.send', { conversationId, clientMessageId, body }, requestId);
    if (!sent) {
      this.pendingByRequest.delete(requestId);
      this.updateMessageStatus(conversationId, clientMessageId, 'failed');
    }
  }

  retryMessage(conversationId: string, clientMessageId: string): void {
    const item = (this.messagesByConversation()[conversationId] ?? []).find(
      (m) => m.clientMessageId === clientMessageId && m.status === 'failed',
    );
    if (!item) return;

    this.updateMessageStatus(conversationId, clientMessageId, 'sending');
    const requestId = crypto.randomUUID();
    this.pendingByRequest.set(requestId, { conversationId, clientMessageId });
    const sent = this.ws.send(
      'message.send',
      { conversationId, clientMessageId, body: item.body },
      requestId,
    );
    if (!sent) {
      this.pendingByRequest.delete(requestId);
      this.updateMessageStatus(conversationId, clientMessageId, 'failed');
    }
  }

  notifyTyping(conversationId: string): void {
    const now = Date.now();
    if (now - this.lastTypingSentAt >= 2000) {
      this.lastTypingSentAt = now;
      this.typingConversationId = conversationId;
      this.ws.send('typing.start', { conversationId });
    }
    if (this.typingStopTimer !== undefined) clearTimeout(this.typingStopTimer);
    this.typingStopTimer = setTimeout(() => {
      this.stopTypingNow(conversationId);
    }, 3000);
  }

  markConversationRead(conversationId: string, seq: number): void {
    if (seq <= 0) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.conversations.update((list) =>
      list.map((conv) => {
        if (conv.id !== conversationId) return conv;
        const nextRead = Math.max(conv.myLastReadSeq, Math.min(seq, conv.lastSeq));
        return {
          ...conv,
          myLastReadSeq: nextRead,
          unreadCount: Math.max(0, conv.lastSeq - nextRead),
        };
      }),
    );
    if (!this.ws.send('receipt.read', { conversationId, seq })) {
      void this.api.markRead(conversationId, seq).catch(() => {});
    }
  }

  handleWsEvent(event: WsEnvelope): void {
    switch (event.type) {
      case 'hello': {
        const payload = event.payload as { userId?: string };
        if (payload?.userId) this.myUserId.set(payload.userId);
        if (this.initialHelloSeen) {
          void this.syncAfterReconnect();
        }
        this.initialHelloSeen = true;
        break;
      }
      case 'message.ack': {
        const payload = event.payload as {
          clientMessageId?: string;
          message?: MessageView;
        };
        if (event.requestId) this.pendingByRequest.delete(event.requestId);
        if (payload?.message) {
          this.reconcileServerMessage(payload.message);
        }
        break;
      }
      case 'message.new': {
        const payload = event.payload as { message?: MessageView };
        if (payload?.message) {
          this.handleIncomingMessage(payload.message);
        }
        break;
      }
      case 'typing.update': {
        const payload = event.payload as {
          conversationId?: string;
          userId?: string;
          typing?: boolean;
        };
        if (
          payload?.conversationId &&
          payload.userId &&
          payload.userId !== this.myUserId() &&
          typeof payload.typing === 'boolean'
        ) {
          this.setTyping(payload.conversationId, payload.typing);
        }
        break;
      }
      case 'receipt.update': {
        const payload = event.payload as {
          conversationId?: string;
          userId?: string;
          deliveredSeq?: number;
          readSeq?: number | null;
        };
        if (payload?.conversationId && payload.userId) {
          this.applyReceiptUpdate(
            payload.conversationId,
            payload.userId,
            payload.deliveredSeq ?? 0,
            payload.readSeq ?? null,
          );
        }
        break;
      }
      case 'presence.update': {
        const payload = event.payload as {
          userId?: string;
          online?: boolean;
          status?: PresenceStatus;
        };
        if (payload?.userId && typeof payload.online === 'boolean') {
          const nextStatus: PresenceStatus =
            payload.status ?? (payload.online ? 'online' : 'offline');
          this.conversations.update((list) =>
            list.map((conv) =>
              conv.peer.id === payload.userId
                ? {
                    ...conv,
                    peer: { ...conv.peer, online: payload.online!, presenceStatus: nextStatus },
                  }
                : conv,
            ),
          );
        }
        break;
      }
      case 'social.friend.removed':
      case 'social.friend_request.accepted':
      case 'social.relationship.updated':
        void this.loadConversations();
        break;
      case 'error': {
        if (event.requestId && this.pendingByRequest.has(event.requestId)) {
          const pending = this.pendingByRequest.get(event.requestId)!;
          this.pendingByRequest.delete(event.requestId);
          this.updateMessageStatus(pending.conversationId, pending.clientMessageId, 'failed');
          const payload = event.payload as { detail?: string };
          this.error.set(payload?.detail ?? 'Could not deliver message.');
        }
        break;
      }
    }
  }

  async syncAfterReconnect(): Promise<void> {
    if (this.auth.state() !== 'signedIn') return;
    await this.loadConversations();

    const loadedIds = Object.keys(this.messagesByConversation());
    for (const convId of loadedIds) {
      const current = this.messagesByConversation()[convId] ?? [];
      const maxSeq = current.reduce((max, item) => Math.max(max, item.seq ?? 0), 0);
      try {
        let afterSeq = maxSeq;
        let more = true;
        while (more) {
          const page = await this.api.messages(convId, { afterSeq, limit: 100 });
          if (page.messages.length > 0) {
            this.mergeMessages(convId, page.messages);
            afterSeq = page.messages[page.messages.length - 1].seq;
          }
          more = page.hasMore && page.messages.length > 0;
        }
      } catch {
        // Ignore per-conversation sync error; user can refresh.
      }
    }

    const active = this.activeConversation();
    if (active && active.unreadCount > 0) {
      this.markConversationRead(active.id, active.lastSeq);
    }
  }

  private handleIncomingMessage(message: MessageView): void {
    const convId = message.conversationId;
    const isMine = message.senderId === this.myUserId();
    this.setTyping(convId, false);
    this.reconcileServerMessage(message);

    const known = this.conversations().some((c) => c.id === convId);
    if (!known) {
      void this.loadConversations();
      return;
    }

    if (!isMine) {
      this.ws.send('receipt.delivered', { conversationId: convId, seq: message.seq });
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (this.activeConversationId() === convId && visible) {
        this.markConversationRead(convId, message.seq);
      } else {
        this.conversations.update((list) =>
          list.map((conv) =>
            conv.id === convId
              ? { ...conv, unreadCount: Math.max(0, conv.lastSeq - conv.myLastReadSeq) }
              : conv,
          ),
        );
      }
    }
  }

  private reconcileServerMessage(message: MessageView): void {
    const convId = message.conversationId;
    const item: ChatMessageItem = { ...message, status: 'sent' };

    this.messagesByConversation.update((map) => {
      const list = map[convId];
      if (!list && this.activeConversationId() !== convId) {
        return map;
      }
      return { ...map, [convId]: this.mergeList(list ?? [], [item]) };
    });

    this.conversations.update((list) => {
      const updated = list.map((conv) => {
        if (conv.id !== convId) return conv;
        const nextSeq = Math.max(conv.lastSeq, message.seq);
        const nextMyRead =
          message.senderId === this.myUserId()
            ? Math.max(conv.myLastReadSeq, message.seq)
            : conv.myLastReadSeq;
        return {
          ...conv,
          lastMessage: message,
          lastSeq: nextSeq,
          myLastReadSeq: nextMyRead,
          unreadCount: Math.max(0, nextSeq - nextMyRead),
          updatedAt: message.createdAt,
        };
      });
      return [...updated].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
  }

  private mergeMessages(conversationId: string, incoming: MessageView[]): void {
    const mapped: ChatMessageItem[] = incoming.map((m) => ({ ...m, status: 'sent' }));
    this.messagesByConversation.update((map) => ({
      ...map,
      [conversationId]: this.mergeList(map[conversationId] ?? [], mapped),
    }));
  }

  private mergeList(existing: ChatMessageItem[], incoming: ChatMessageItem[]): ChatMessageItem[] {
    const byClientKey = new Map<string, ChatMessageItem>();
    for (const item of existing) {
      byClientKey.set(`${item.senderId}:${item.clientMessageId}`, item);
    }
    for (const item of incoming) {
      byClientKey.set(`${item.senderId}:${item.clientMessageId}`, item);
    }
    return [...byClientKey.values()].sort((a, b) => {
      if (a.seq !== null && b.seq !== null) return a.seq - b.seq;
      if (a.seq !== null) return -1;
      if (b.seq !== null) return 1;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }

  private applyReceiptUpdate(
    conversationId: string,
    userId: string,
    deliveredSeq: number,
    readSeq: number | null,
  ): void {
    const isMe = userId === this.myUserId();
    this.conversations.update((list) =>
      list.map((conv) => {
        if (conv.id !== conversationId) return conv;
        if (isMe) {
          const nextRead = Math.max(conv.myLastReadSeq, readSeq ?? 0);
          return {
            ...conv,
            myLastReadSeq: nextRead,
            unreadCount: Math.max(0, conv.lastSeq - nextRead),
          };
        }
        return {
          ...conv,
          peerLastDeliveredSeq: Math.max(conv.peerLastDeliveredSeq, deliveredSeq),
          peerLastReadSeq:
            readSeq !== null ? Math.max(conv.peerLastReadSeq, readSeq) : conv.peerLastReadSeq,
        };
      }),
    );
  }

  private setTyping(conversationId: string, typing: boolean): void {
    const prev = this.typingTimers.get(conversationId);
    if (prev !== undefined) clearTimeout(prev);
    this.typingTimers.delete(conversationId);

    this.typingByConversation.update((map) => ({ ...map, [conversationId]: typing }));
    if (typing) {
      this.typingTimers.set(
        conversationId,
        setTimeout(() => {
          this.typingByConversation.update((map) => ({ ...map, [conversationId]: false }));
          this.typingTimers.delete(conversationId);
        }, 5000),
      );
    }
  }

  private stopTypingNow(conversationId: string): void {
    if (this.typingStopTimer !== undefined) {
      clearTimeout(this.typingStopTimer);
      this.typingStopTimer = undefined;
    }
    if (this.typingConversationId === conversationId) {
      this.typingConversationId = null;
      this.lastTypingSentAt = 0;
      this.ws.send('typing.stop', { conversationId });
    }
  }

  private updateMessageStatus(
    conversationId: string,
    clientMessageId: string,
    status: ChatMessageItem['status'],
  ): void {
    this.messagesByConversation.update((map) => ({
      ...map,
      [conversationId]: (map[conversationId] ?? []).map((m) =>
        m.clientMessageId === clientMessageId ? { ...m, status } : m,
      ),
    }));
  }

  private upsertConversation(conv: ConversationView): void {
    this.conversations.update((list) => {
      const rest = list.filter((c) => c.id !== conv.id);
      return [conv, ...rest].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
  }

  private reset(): void {
    this.myUserId.set(null);
    this.conversations.set([]);
    this.activeConversationId.set(null);
    this.messagesByConversation.set({});
    this.hasMoreByConversation.set({});
    this.typingByConversation.set({});
    this.error.set('');
    this.initialHelloSeen = false;
    this.pendingByRequest.clear();
  }
}
