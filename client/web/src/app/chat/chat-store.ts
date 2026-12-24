import { computed, DestroyRef, effect, inject, Service, signal } from '@angular/core';
import { Auth } from '../account/auth';
import { CallSummaryView } from '../call/call-api';
import { E2eeService } from '../core/e2ee-service';
import { NotificationApi } from '../core/notification-api';
import { NotificationService } from '../core/notification-service';
import { WsClient, WsEnvelope } from '../core/ws-client';
import { PresenceStatus } from '../social/social-api';
import {
  AttachmentView,
  ChatApi,
  ConversationView,
  GroupMemberView,
  MessageView,
  ReactionSummaryView,
  ReplyPreviewView,
} from './chat-api';

export interface IncomingMessageToast {
  id: string;
  conversationId: string;
  kind: 'direct' | 'group';
  title: string;
  senderName: string;
  preview: string;
}

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  seq: number | null;
  senderId: string;
  senderUsername?: string;
  senderDisplayName?: string;
  clientMessageId: string;
  body: string;
  createdAt: string;
  editedAt?: string | null;
  deletedAt?: string | null;
  attachments?: AttachmentView[];
  kind?: 'text' | 'call';
  call?: CallSummaryView | null;
  replyTo?: ReplyPreviewView | null;
  reactions?: ReactionSummaryView[];
  encryptionVersion?: number;
  ciphertext?: string | null;
  nonce?: string | null;
  senderKeyId?: string | null;
  recipientKeyId?: string | null;
  decryptionFailed?: boolean;
  status: 'sending' | 'sent' | 'failed';
}

@Service()
export class ChatStore {
  private readonly api = inject(ChatApi);
  private readonly e2ee = inject(E2eeService);
  private readonly notificationApi = inject(NotificationApi);
  private readonly notifications = inject(NotificationService);
  private readonly auth = inject(Auth);
  private readonly ws = inject(WsClient);

  readonly myUserId = signal<string | null>(null);
  readonly conversations = signal<ConversationView[]>([]);
  readonly activeConversationId = signal<string | null>(null);
  readonly messagesByConversation = signal<Record<string, ChatMessageItem[]>>({});
  readonly hasMoreByConversation = signal<Record<string, boolean>>({});
  readonly typingByConversation = signal<Record<string, string[]>>({});
  readonly membersByConversation = signal<Record<string, GroupMemberView[]>>({});
  readonly loadingConversations = signal(false);
  readonly loadingMessages = signal(false);
  readonly error = signal('');
  readonly incomingToast = signal<IncomingMessageToast | null>(null);

  readonly totalUnreadCount = computed(() =>
    this.conversations().reduce((sum, conv) => sum + conv.unreadCount, 0),
  );
  readonly directUnreadCount = computed(() =>
    this.conversations()
      .filter((conv) => conv.kind === 'direct')
      .reduce((sum, conv) => sum + conv.unreadCount, 0),
  );
  readonly groupUnreadCount = computed(() =>
    this.conversations()
      .filter((conv) => conv.kind === 'group')
      .reduce((sum, conv) => sum + conv.unreadCount, 0),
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
  readonly activeTypingUserIds = computed(() => {
    const id = this.activeConversationId();
    return id ? (this.typingByConversation()[id] ?? []) : [];
  });
  readonly activePeerTyping = computed(() => this.activeTypingUserIds().length > 0);
  readonly activeGroupMembers = computed(() => {
    const id = this.activeConversationId();
    return id ? (this.membersByConversation()[id] ?? []) : [];
  });

  private initialHelloSeen = false;
  private lastSyncedAt: string | null = null;
  private readonly pendingByRequest = new Map<
    string,
    { conversationId: string; clientMessageId: string }
  >();
  private readonly typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private lastTypingSentAt = 0;
  private typingStopTimer?: ReturnType<typeof setTimeout>;
  private typingConversationId: string | null = null;
  private toastTimer?: ReturnType<typeof setTimeout>;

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
      if (this.toastTimer !== undefined) clearTimeout(this.toastTimer);
    });
  }

  async loadConversations(): Promise<void> {
    this.loadingConversations.set(true);
    try {
      const list = await this.api.conversations();
      const hasEncrypted = list.some((c) => c.lastMessage?.encryptionVersion === 1 && c.peer);
      if (hasEncrypted) {
        const hydrated = await Promise.all(
          list.map(async (conv) => {
            if (conv.lastMessage?.encryptionVersion === 1 && conv.peer) {
              const decrypted = await this.decryptView(conv.lastMessage, conv.peer.id);
              return { ...conv, lastMessage: decrypted };
            }
            return conv;
          }),
        );
        this.conversations.set(hydrated);
      } else {
        this.conversations.set(list);
      }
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

    this.notifications.dismissConversation(conversationId);
    const conv = this.conversations().find((c) => c.id === conversationId);
    if (conv?.kind === 'group') {
      void this.loadGroupMembers(conversationId);
    }

    if (!this.messagesByConversation()[conversationId]) {
      await this.loadLatestMessages(conversationId);
    } else if (conv && conv.unreadCount > 0) {
      this.markConversationRead(conversationId, conv.lastSeq);
    }
  }

  async loadGroupMembers(conversationId: string): Promise<GroupMemberView[]> {
    try {
      const members = await this.api.groupMembers(conversationId);
      this.membersByConversation.update((map) => ({ ...map, [conversationId]: members }));
      return members;
    } catch {
      return this.membersByConversation()[conversationId] ?? [];
    }
  }

  async openDirectConversation(peerUserId: string): Promise<ConversationView> {
    const conv = await this.api.openDirect(peerUserId);
    this.upsertConversation(conv);
    await this.selectConversation(conv.id);
    return conv;
  }

  async createGroup(body: {
    title: string;
    memberIds: string[];
    allowMemberInvite?: boolean;
    inviteLinksEnabled?: boolean;
  }): Promise<ConversationView> {
    const conv = await this.api.createGroup(body);
    this.upsertConversation(conv);
    await this.selectConversation(conv.id);
    return conv;
  }

  async loadLatestMessages(conversationId: string): Promise<void> {
    this.loadingMessages.set(true);
    try {
      const page = await this.api.messages(conversationId, { limit: 50 });
      if (page.messages.some((m) => m.encryptionVersion === 1)) {
        this.mergeMessages(conversationId, await this.decryptBatch(conversationId, page.messages));
      } else {
        this.mergeMessages(conversationId, page.messages);
      }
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
      if (page.messages.some((m) => m.encryptionVersion === 1)) {
        this.mergeMessages(conversationId, await this.decryptBatch(conversationId, page.messages));
      } else {
        this.mergeMessages(conversationId, page.messages);
      }
      this.hasMoreByConversation.update((map) => ({ ...map, [conversationId]: page.hasMore }));
    } finally {
      this.loadingMessages.set(false);
    }
  }

  sendMessage(
    conversationId: string,
    rawBody: string,
    attachments: AttachmentView[] = [],
    replyTo: ReplyPreviewView | null = null,
  ): void {
    const body = rawBody.trim();
    if (!body && attachments.length === 0) return;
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
      attachments,
      replyTo,
      reactions: [],
      status: 'sending',
    };

    this.messagesByConversation.update((map) => ({
      ...map,
      [conversationId]: [...(map[conversationId] ?? []), optimistic],
    }));

    const attachmentIds = attachments.map((a) => a.id);
    this.pendingByRequest.set(requestId, { conversationId, clientMessageId });
    const myId = this.myUserId();
    if (conv?.kind === 'direct' && conv.e2eeEnabled && conv.peer && myId && body) {
      void this.e2ee
        .encryptForDirect(myId, conversationId, conv.peer.id, clientMessageId, body)
        .then((envelope) => {
          const sent = this.ws.send(
            'message.send',
            {
              conversationId,
              clientMessageId,
              body: '',
              attachmentIds,
              replyToMessageId: replyTo?.id ?? null,
              ...envelope,
            },
            requestId,
          );
          if (!sent) {
            this.pendingByRequest.delete(requestId);
            this.updateMessageStatus(conversationId, clientMessageId, 'failed');
          }
        })
        .catch(() => {
          this.pendingByRequest.delete(requestId);
          this.updateMessageStatus(conversationId, clientMessageId, 'failed');
          this.error.set('Could not encrypt message.');
        });
      return;
    }
    const sent = this.ws.send(
      'message.send',
      {
        conversationId,
        clientMessageId,
        body,
        attachmentIds,
        replyToMessageId: replyTo?.id ?? null,
      },
      requestId,
    );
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
    const attachmentIds = (item.attachments ?? []).map((a) => a.id);
    this.pendingByRequest.set(requestId, { conversationId, clientMessageId });
    const sent = this.ws.send(
      'message.send',
      {
        conversationId,
        clientMessageId,
        body: item.body,
        attachmentIds,
        replyToMessageId: item.replyTo?.id ?? null,
      },
      requestId,
    );
    if (!sent) {
      this.pendingByRequest.delete(requestId);
      this.updateMessageStatus(conversationId, clientMessageId, 'failed');
    }
  }

  toggleReaction(conversationId: string, messageId: string, emoji: string): void {
    const me = this.myUserId();
    if (me) {
      this.messagesByConversation.update((map) => {
        const list = map[conversationId];
        if (!list) return map;
        return {
          ...map,
          [conversationId]: list.map((m) => {
            if (m.id !== messageId) return m;
            const current = m.reactions ?? [];
            const idx = current.findIndex((r) => r.emoji === emoji);
            let next: ReactionSummaryView[];
            if (idx === -1) {
              next = [...current, { emoji, userIds: [me] }];
            } else {
              const target = current[idx];
              const hasMe = target.userIds.includes(me);
              const nextUsers = hasMe
                ? target.userIds.filter((id) => id !== me)
                : [...target.userIds, me];
              next =
                nextUsers.length === 0
                  ? current.filter((_, i) => i !== idx)
                  : current.map((r, i) => (i === idx ? { ...r, userIds: nextUsers } : r));
            }
            return { ...m, reactions: next };
          }),
        };
      });
    }
    if (!this.ws.send('message.react', { conversationId, messageId, emoji })) {
      void this.api
        .toggleReaction(conversationId, messageId, emoji)
        .then((res) => this.applyReactionsUpdated(res.conversationId, res.messageId, res.reactions))
        .catch(() => {});
    }
  }

  async editMessage(conversationId: string, messageId: string, body: string): Promise<void> {
    const conv = this.conversations().find((c) => c.id === conversationId);
    const existing = (this.messagesByConversation()[conversationId] ?? []).find(
      (m) => m.id === messageId,
    );
    const myId = this.myUserId();
    if (conv?.kind === 'direct' && conv.e2eeEnabled && conv.peer && existing && myId) {
      const envelope = await this.e2ee.encryptForDirect(
        myId,
        conversationId,
        conv.peer.id,
        existing.clientMessageId,
        body,
      );
      const updated = await this.api.editMessage(conversationId, messageId, '', envelope);
      this.reconcileServerMessage({ ...updated, body, decryptionFailed: false }, false);
      return;
    }
    const updated = await this.api.editMessage(conversationId, messageId, body);
    this.reconcileServerMessage(updated, false);
  }

  async toggleConversationE2ee(conversationId: string): Promise<boolean> {
    const conv = this.conversations().find((c) => c.id === conversationId);
    const next = !(conv?.e2eeEnabled ?? false);
    if (next && this.myUserId()) {
      await this.e2ee.ensureRegistered(this.myUserId()!);
    }
    const res = await this.api.setConversationE2ee(conversationId, next);
    this.conversations.update((list) =>
      list.map((c) => (c.id === res.conversationId ? { ...c, e2eeEnabled: res.e2eeEnabled } : c)),
    );
    return res.e2eeEnabled;
  }

  async safetyNumberFor(peerUserId: string): Promise<string | null> {
    const myId = this.myUserId();
    if (!myId) return null;
    return this.e2ee.safetyNumberFor(myId, peerUserId);
  }

  async deleteMessage(conversationId: string, messageId: string): Promise<void> {
    const result = await this.api.deleteMessage(conversationId, messageId);
    this.applyMessageDeleted(
      result.conversationId,
      result.messageId,
      result.deletedAt,
      result.deletedBy,
    );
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

  async toggleConversationMute(conversationId: string): Promise<boolean> {
    const current = this.conversations().find((c) => c.id === conversationId)?.muted ?? false;
    const result = await this.notificationApi.updateConversationNotifications(
      conversationId,
      !current,
    );
    this.applyConversationMuted(result.conversationId, result.muted);
    return result.muted;
  }

  markConversationRead(conversationId: string, seq: number): void {
    if (seq <= 0) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.notifications.dismissConversation(conversationId);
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
        if (payload?.userId) {
          this.myUserId.set(payload.userId);
          void this.e2ee.ensureRegistered(payload.userId).catch(() => {});
        }
        const helloTs = event.ts ?? new Date().toISOString();
        if (this.initialHelloSeen) {
          void this.syncAfterReconnect(helloTs);
        } else {
          this.lastSyncedAt = helloTs;
        }
        this.initialHelloSeen = true;
        break;
      }
      case 'conversation.created':
        void this.loadConversations();
        break;
      case 'conversation.notification.updated': {
        const payload = event.payload as { conversationId?: string; muted?: boolean };
        if (payload?.conversationId && typeof payload.muted === 'boolean') {
          this.applyConversationMuted(payload.conversationId, payload.muted);
        }
        break;
      }
      case 'message.ack': {
        const payload = event.payload as {
          clientMessageId?: string;
          message?: MessageView;
        };
        if (event.requestId) this.pendingByRequest.delete(event.requestId);
        if (payload?.message) {
          this.reconcileServerMessage(payload.message, true);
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
      case 'message.updated': {
        const payload = event.payload as { message?: MessageView };
        if (payload?.message) {
          if (payload.message.encryptionVersion === 1) {
            void this.decryptAndReconcile(payload.message, false);
          } else {
            this.reconcileServerMessage(payload.message, false);
          }
        }
        break;
      }
      case 'conversation.e2ee.updated': {
        const payload = event.payload as { conversationId?: string; e2eeEnabled?: boolean };
        if (payload?.conversationId && typeof payload.e2eeEnabled === 'boolean') {
          this.conversations.update((list) =>
            list.map((c) =>
              c.id === payload.conversationId ? { ...c, e2eeEnabled: payload.e2eeEnabled } : c,
            ),
          );
        }
        break;
      }
      case 'message.deleted': {
        const payload = event.payload as {
          conversationId?: string;
          messageId?: string;
          deletedAt?: string;
          deletedBy?: string;
        };
        if (payload?.conversationId && payload.messageId && payload.deletedAt) {
          this.applyMessageDeleted(
            payload.conversationId,
            payload.messageId,
            payload.deletedAt,
            payload.deletedBy ?? '',
          );
        }
        break;
      }
      case 'message.reactions.updated': {
        const payload = event.payload as {
          conversationId?: string;
          messageId?: string;
          reactions?: ReactionSummaryView[];
        };
        if (payload?.conversationId && payload.messageId && Array.isArray(payload.reactions)) {
          this.applyReactionsUpdated(
            payload.conversationId,
            payload.messageId,
            payload.reactions,
          );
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
          this.setTyping(payload.conversationId, payload.userId, payload.typing);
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
              conv.peer && conv.peer.id === payload.userId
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
      case 'group.member.removed': {
        const payload = event.payload as { conversationId?: string; userId?: string };
        if (payload?.userId && payload.userId === this.myUserId() && payload.conversationId) {
          this.removeConversationLocally(payload.conversationId);
        } else if (payload?.conversationId) {
          void this.refreshGroupState(payload.conversationId);
        }
        break;
      }
      case 'group.updated':
      case 'group.member.joined':
      case 'group.member.role_updated':
      case 'group.dissolved': {
        const payload = event.payload as { conversationId?: string };
        if (payload?.conversationId) {
          void this.refreshGroupState(payload.conversationId);
        } else {
          void this.loadConversations();
        }
        break;
      }
      case 'social.friend.removed':
      case 'social.friend_request.accepted':
      case 'social.relationship.updated':
        void this.loadConversations();
        break;
      case 'error': {
        const payload = event.payload as { code?: string; detail?: string };
        if (event.requestId && this.pendingByRequest.has(event.requestId)) {
          const pending = this.pendingByRequest.get(event.requestId)!;
          this.pendingByRequest.delete(event.requestId);
          this.updateMessageStatus(pending.conversationId, pending.clientMessageId, 'failed');
          this.error.set(payload?.detail ?? 'Could not deliver message.');
        } else if (payload?.code === 'rate_limited') {
          this.error.set(payload.detail ?? 'Too many requests. Please slow down.');
        }
        break;
      }
    }
  }

  async syncAfterReconnect(syncMark?: string): Promise<void> {
    if (this.auth.state() !== 'signedIn') return;
    const nextSyncAt = syncMark ?? new Date().toISOString();
    const prevSyncAt = this.lastSyncedAt;
    await this.loadConversations();

    const loadedIds = Object.keys(this.messagesByConversation());
    for (const convId of loadedIds) {
      const current = this.messagesByConversation()[convId] ?? [];
      try {
        if (prevSyncAt) {
          const parsed = Date.parse(prevSyncAt);
          let cursor = Number.isNaN(parsed)
            ? prevSyncAt
            : new Date(Math.max(0, parsed - 1000)).toISOString();
          let more = true;
          while (more) {
            const page = await this.api.messages(convId, { updatedSince: cursor, limit: 100 });
            if (page.messages.length > 0) {
              this.mergeMessages(convId, page.messages);
              const last = page.messages[page.messages.length - 1];
              const nextCursor = last.deletedAt ?? last.editedAt ?? last.createdAt;
              if (nextCursor === cursor) break;
              cursor = nextCursor;
            }
            more = page.hasMore && page.messages.length > 0;
          }
        } else {
          const maxSeq = current.reduce((max, item) => Math.max(max, item.seq ?? 0), 0);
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
        }
      } catch {
        // Ignore per-conversation sync error; user can refresh.
      }
    }
    this.lastSyncedAt = nextSyncAt;

    const active = this.activeConversation();
    if (active) {
      if (active.kind === 'group') {
        void this.loadGroupMembers(active.id);
      }
      if (active.unreadCount > 0) {
        this.markConversationRead(active.id, active.lastSeq);
      }
    }
  }

  removeConversationLocally(conversationId: string): void {
    this.conversations.update((list) => list.filter((c) => c.id !== conversationId));
    this.messagesByConversation.update((map) => {
      const next = { ...map };
      delete next[conversationId];
      return next;
    });
    this.membersByConversation.update((map) => {
      const next = { ...map };
      delete next[conversationId];
      return next;
    });
    if (this.activeConversationId() === conversationId) {
      this.activeConversationId.set(null);
    }
  }

  private async refreshGroupState(conversationId: string): Promise<void> {
    await this.loadConversations();
    if (
      this.activeConversationId() === conversationId ||
      this.membersByConversation()[conversationId]
    ) {
      await this.loadGroupMembers(conversationId);
    }
  }

  private handleIncomingMessage(message: MessageView): void {
    if (message.encryptionVersion === 1) {
      void this.handleIncomingEncrypted(message);
      return;
    }
    this.finishIncomingMessage(message);
  }

  private async handleIncomingEncrypted(message: MessageView): Promise<void> {
    const conv = this.conversations().find((c) => c.id === message.conversationId);
    const decrypted = conv?.peer ? await this.decryptView(message, conv.peer.id) : message;
    this.finishIncomingMessage(decrypted);
  }

  private async decryptAndReconcile(message: MessageView, bump: boolean): Promise<void> {
    const conv = this.conversations().find((c) => c.id === message.conversationId);
    const decrypted = conv?.peer ? await this.decryptView(message, conv.peer.id) : message;
    this.reconcileServerMessage(decrypted, bump);
  }

  private async decryptBatch(conversationId: string, messages: MessageView[]): Promise<MessageView[]> {
    const conv = this.conversations().find((c) => c.id === conversationId);
    const peerId = conv?.peer?.id;
    if (!peerId) return messages;
    return Promise.all(
      messages.map((m) => (m.encryptionVersion === 1 ? this.decryptView(m, peerId) : m)),
    );
  }

  private async decryptView(message: MessageView, peerUserId: string): Promise<MessageView> {
    const myId = this.myUserId();
    if (
      !myId ||
      message.encryptionVersion !== 1 ||
      !message.ciphertext ||
      !message.nonce ||
      message.deletedAt
    ) {
      return message;
    }
    const plaintext = await this.e2ee.decryptEnvelope(
      myId,
      message.conversationId,
      peerUserId,
      message.clientMessageId,
      message.ciphertext,
      message.nonce,
      message.senderKeyId,
      message.recipientKeyId,
    );
    if (plaintext === null) {
      return { ...message, body: '', decryptionFailed: true };
    }
    return { ...message, body: plaintext, decryptionFailed: false };
  }

  private finishIncomingMessage(message: MessageView): void {
    const convId = message.conversationId;
    const isMine = message.senderId === this.myUserId();
    this.setTyping(convId, message.senderId, false);
    this.reconcileServerMessage(message, true);

    const known = this.conversations().some((c) => c.id === convId);
    if (!known) {
      void this.loadConversations();
      return;
    }

    if (!isMine) {
      this.ws.send('receipt.delivered', { conversationId: convId, seq: message.seq });
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      const conv = this.conversations().find((c) => c.id === convId);
      if (this.activeConversationId() === convId && visible) {
        this.markConversationRead(convId, message.seq);
      } else {
        if (this.notifications.shouldShowInAppToast(conv)) {
          this.showIncomingToast(message);
        }
        if (!visible || this.activeConversationId() !== convId) {
          this.notifications.notifyMessage(conv, message);
        }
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

  dismissToast(): void {
    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
      this.toastTimer = undefined;
    }
    this.incomingToast.set(null);
  }

  private showIncomingToast(message: MessageView): void {
    const conv = this.conversations().find((c) => c.id === message.conversationId);
    const kind = conv?.kind ?? 'direct';
    const senderName =
      message.senderDisplayName ?? message.senderUsername ?? conv?.peer?.displayName ?? 'Someone';
    const title = kind === 'group' ? (conv?.title ?? 'Group chat') : senderName;
    const preview =
      message.kind === 'call'
        ? message.call?.mediaType === 'video'
          ? 'Video call'
          : 'Voice call'
        : message.decryptionFailed
          ? 'Encrypted message'
          : message.body.trim() ||
            ((message.attachments?.length ?? 0) > 1 ? 'Sent attachments' : 'Sent an attachment');

    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
    }
    this.incomingToast.set({
      id: message.id,
      conversationId: message.conversationId,
      kind,
      title,
      senderName,
      preview,
    });
    this.toastTimer = setTimeout(() => {
      this.incomingToast.set(null);
      this.toastTimer = undefined;
    }, 5000);
  }

  private reconcileServerMessage(message: MessageView, bumpConversation: boolean): void {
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
        if (!bumpConversation) {
          const updatedLast = conv.lastMessage?.id === message.id ? message : conv.lastMessage;
          return { ...conv, lastMessage: updatedLast };
        }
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
      return bumpConversation
        ? [...updated].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        : updated;
    });
  }

  private applyReactionsUpdated(
    conversationId: string,
    messageId: string,
    reactions: ReactionSummaryView[],
  ): void {
    this.messagesByConversation.update((map) => {
      const list = map[conversationId];
      if (!list) return map;
      return {
        ...map,
        [conversationId]: list.map((m) => (m.id === messageId ? { ...m, reactions } : m)),
      };
    });
  }

  private applyMessageDeleted(
    conversationId: string,
    messageId: string,
    deletedAt: string,
    _deletedBy: string,
  ): void {
    this.messagesByConversation.update((map) => {
      const list = map[conversationId];
      if (!list) return map;
      return {
        ...map,
        [conversationId]: list.map((m) =>
          m.id === messageId ? { ...m, body: '', deletedAt, attachments: [], reactions: [] } : m,
        ),
      };
    });
    this.conversations.update((list) =>
      list.map((conv) => {
        if (conv.id !== conversationId || conv.lastMessage?.id !== messageId) return conv;
        return {
          ...conv,
          lastMessage: { ...conv.lastMessage, body: '', deletedAt, attachments: [] },
        };
      }),
    );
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

  private applyConversationMuted(conversationId: string, muted: boolean): void {
    this.conversations.update((list) =>
      list.map((conv) => (conv.id === conversationId ? { ...conv, muted } : conv)),
    );
    if (muted) {
      this.notifications.dismissConversation(conversationId);
    }
  }

  private applyReceiptUpdate(
    conversationId: string,
    userId: string,
    deliveredSeq: number,
    readSeq: number | null,
  ): void {
    const isMe = userId === this.myUserId();
    if (isMe && readSeq !== null) {
      this.notifications.dismissConversation(conversationId);
    }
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

    if (readSeq !== null) {
      this.membersByConversation.update((map) => {
        const list = map[conversationId];
        if (!list) return map;
        return {
          ...map,
          [conversationId]: list.map((member) =>
            member.userId === userId
              ? { ...member, lastReadSeq: Math.max(member.lastReadSeq, readSeq) }
              : member,
          ),
        };
      });
    }
  }

  private setTyping(conversationId: string, userId: string, typing: boolean): void {
    const key = `${conversationId}:${userId}`;
    const prev = this.typingTimers.get(key);
    if (prev !== undefined) clearTimeout(prev);
    this.typingTimers.delete(key);

    this.typingByConversation.update((map) => {
      const current = map[conversationId] ?? [];
      const next = typing
        ? current.includes(userId)
          ? current
          : [...current, userId]
        : current.filter((id) => id !== userId);
      return { ...map, [conversationId]: next };
    });

    if (typing) {
      this.typingTimers.set(
        key,
        setTimeout(() => {
          this.typingByConversation.update((map) => ({
            ...map,
            [conversationId]: (map[conversationId] ?? []).filter((id) => id !== userId),
          }));
          this.typingTimers.delete(key);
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
    this.membersByConversation.set({});
    this.error.set('');
    this.dismissToast();
    this.initialHelloSeen = false;
    this.lastSyncedAt = null;
    this.pendingByRequest.clear();
  }
}
