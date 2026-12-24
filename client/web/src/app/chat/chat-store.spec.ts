import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Auth } from '../account/auth';
import { E2eeService } from '../core/e2ee-service';
import { NotificationApi } from '../core/notification-api';
import { NotificationService } from '../core/notification-service';
import { WsClient, WsEnvelope } from '../core/ws-client';
import { ChatStore } from './chat-store';

function createNotificationServiceStub() {
  return {
    preferences: signal({
      messagesEnabled: true,
      friendRequestsEnabled: true,
      callsEnabled: true,
      soundEnabled: false,
      showPreview: true,
    }).asReadonly(),
    notifyMessage: vi.fn(),
    notifyFriendRequest: vi.fn(),
    notifyIncomingCall: vi.fn(),
    notifyMissedCall: vi.fn(),
    dismissConversation: vi.fn(),
    dismissCall: vi.fn(),
    shouldShowInAppToast: vi.fn((conv?: { muted?: boolean }) => !conv?.muted),
  };
}

describe('ChatStore', () => {
  it('reconciles optimistic messages on ack without duplicates and syncs missed messages after reconnect', async () => {
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedIn');
    const events$ = new Subject<WsEnvelope>();
    const send = vi.fn().mockReturnValue(true);
    const notifStub = createNotificationServiceStub();

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { state: authState.asReadonly() } },
        { provide: WsClient, useValue: { events$: events$.asObservable(), send } },
        { provide: NotificationService, useValue: notifStub },
        {
          provide: E2eeService,
          useValue: {
            ensureRegistered: vi.fn(async () => null),
            decryptEnvelope: vi.fn(async () => null),
          },
        },
        {
          provide: NotificationApi,
          useValue: {
            updateConversationNotifications: vi.fn(async (id: string, muted: boolean) => ({
              conversationId: id,
              muted,
            })),
          },
        },
      ],
    });

    const store = TestBed.inject(ChatStore);
    const http = TestBed.inject(HttpTestingController);
    TestBed.flushEffects();

    const conv = {
      id: 'conv-1',
      kind: 'direct' as const,
      peer: {
        id: 'bob',
        username: 'bob',
        displayName: 'Bob',
        hasAvatar: false,
        online: true,
      },
      canSend: true,
      lastMessage: null,
      unreadCount: 0,
      lastSeq: 0,
      myLastReadSeq: 0,
      peerLastDeliveredSeq: 0,
      peerLastReadSeq: 0,
      muted: false,
      updatedAt: '2026-12-14T00:00:00Z',
    };

    http.expectOne('/api/v1/conversations').flush([conv]);
    await Promise.resolve();

    events$.next({
      type: 'hello',
      ts: '2026-12-14T00:00:01Z',
      payload: { userId: 'alice', connectionId: 'c1' },
    });
    const selectPromise = store.selectConversation('conv-1');
    http.expectOne('/api/v1/conversations/conv-1/messages?limit=50').flush({
      messages: [],
      hasMore: false,
    });
    await selectPromise;

    store.sendMessage('conv-1', 'Hello Bob');
    expect(store.activeMessages().length).toBe(1);
    expect(store.activeMessages()[0].status).toBe('sending');

    const sentPayload = send.mock.calls[0][1] as {
      conversationId: string;
      clientMessageId: string;
      body: string;
    };
    const requestId = send.mock.calls[0][2] as string;

    const serverMsg = {
      id: 'msg-1',
      conversationId: 'conv-1',
      seq: 1,
      senderId: 'alice',
      clientMessageId: sentPayload.clientMessageId,
      body: 'Hello Bob',
      createdAt: '2026-12-14T00:00:01Z',
    };
    events$.next({
      type: 'message.ack',
      requestId,
      payload: {
        clientMessageId: sentPayload.clientMessageId,
        duplicate: false,
        message: serverMsg,
      },
    });

    expect(store.activeMessages().length).toBe(1);
    expect(store.activeMessages()[0].status).toBe('sent');
    expect(store.activeMessages()[0].seq).toBe(1);

    // Reconnect hello triggers delta offline sync via updatedSince (with 1s overlap)
    events$.next({
      type: 'hello',
      ts: '2026-12-14T00:00:05Z',
      payload: { userId: 'alice', connectionId: 'c2' },
    });
    await Promise.resolve();
    http.expectOne('/api/v1/conversations').flush([
      {
        ...conv,
        lastSeq: 2,
      },
    ]);
    await Promise.resolve();
    await Promise.resolve();

    const syncReq = http.expectOne(
      (req) =>
        req.url === '/api/v1/conversations/conv-1/messages' &&
        req.params.get('updatedSince') === '2026-12-14T00:00:00.000Z' &&
        req.params.get('limit') === '100',
    );
    syncReq.flush({
      messages: [
        {
          id: 'msg-1',
          conversationId: 'conv-1',
          seq: 1,
          senderId: 'alice',
          clientMessageId: sentPayload.clientMessageId,
          body: 'Hello Bob (edited offline)',
          createdAt: '2026-12-14T00:00:01Z',
          editedAt: '2026-12-14T00:00:03Z',
        },
        {
          id: 'msg-2',
          conversationId: 'conv-1',
          seq: 2,
          senderId: 'bob',
          clientMessageId: 'bob-c1',
          body: 'Missed while offline',
          createdAt: '2026-12-14T00:00:02Z',
        },
      ],
      hasMore: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(store.activeMessages().map((m) => m.seq)).toEqual([1, 2]);
    expect(store.activeMessages()[0].body).toBe('Hello Bob (edited offline)');
    expect(store.activeMessages()[1].body).toBe('Missed while offline');

    // Cross-device mute event updates conversation and dismisses notification
    events$.next({
      type: 'conversation.notification.updated',
      payload: { conversationId: 'conv-1', muted: true },
    });
    expect(store.conversations()[0].muted).toBe(true);
    expect(notifStub.dismissConversation).toHaveBeenCalledWith('conv-1');

    // Reply message includes replyToMessageId and reaction toggle updates optimistically + via WS
    const replyTarget = {
      id: 'msg-2',
      senderId: 'bob',
      senderDisplayName: 'Bob',
      body: 'Missed while offline',
    };
    send.mockClear();
    store.sendMessage('conv-1', 'Got it!', [], replyTarget);
    expect(send).toHaveBeenCalledWith(
      'message.send',
      expect.objectContaining({
        conversationId: 'conv-1',
        body: 'Got it!',
        replyToMessageId: 'msg-2',
      }),
      expect.any(String),
    );

    store.toggleReaction('conv-1', 'msg-2', '👍');
    expect(send).toHaveBeenCalledWith('message.react', {
      conversationId: 'conv-1',
      messageId: 'msg-2',
      emoji: '👍',
    });
    expect(store.activeMessages().find((m) => m.id === 'msg-2')?.reactions).toEqual([
      { emoji: '👍', userIds: ['alice'] },
    ]);

    events$.next({
      type: 'message.reactions.updated',
      payload: {
        conversationId: 'conv-1',
        messageId: 'msg-2',
        reactions: [{ emoji: '👍', userIds: ['alice', 'bob'] }],
      },
    });
    expect(store.activeMessages().find((m) => m.id === 'msg-2')?.reactions).toEqual([
      { emoji: '👍', userIds: ['alice', 'bob'] },
    ]);
    http.verify();
  });

  it('handles message edits, deletions, attachments, and group lifecycle events', async () => {
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedIn');
    const events$ = new Subject<WsEnvelope>();
    const send = vi.fn().mockReturnValue(true);
    const notifStub = createNotificationServiceStub();

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { state: authState.asReadonly() } },
        { provide: WsClient, useValue: { events$: events$.asObservable(), send } },
        { provide: NotificationService, useValue: notifStub },
        {
          provide: E2eeService,
          useValue: {
            ensureRegistered: vi.fn(async () => null),
            decryptEnvelope: vi.fn(async () => null),
          },
        },
      ],
    });

    const store = TestBed.inject(ChatStore);
    const http = TestBed.inject(HttpTestingController);
    TestBed.flushEffects();

    const group = {
      id: 'group-1',
      kind: 'group' as const,
      peer: null,
      title: 'Study Group',
      myRole: 'owner' as const,
      memberCount: 2,
      allowMemberInvite: true,
      inviteLinksEnabled: true,
      dissolvedAt: null,
      canSend: true,
      lastMessage: null,
      unreadCount: 0,
      lastSeq: 0,
      myLastReadSeq: 0,
      peerLastDeliveredSeq: 0,
      peerLastReadSeq: 0,
      muted: false,
      updatedAt: '2026-12-14T00:00:00Z',
    };

    http.expectOne('/api/v1/conversations').flush([group]);
    await Promise.resolve();

    events$.next({ type: 'hello', payload: { userId: 'alice', connectionId: 'c1' } });
    const selectPromise = store.selectConversation('group-1');
    http.expectOne('/api/v1/conversations/group-1/members').flush([
      {
        userId: 'alice',
        username: 'alice',
        displayName: 'Alice',
        hasAvatar: false,
        role: 'owner',
        joinedAt: '2026-12-14T00:00:00Z',
        lastReadSeq: 0,
        online: true,
        presenceStatus: 'online',
      },
      {
        userId: 'bob',
        username: 'bob',
        displayName: 'Bob',
        hasAvatar: false,
        role: 'member',
        joinedAt: '2026-12-14T00:00:00Z',
        lastReadSeq: 0,
        online: true,
        presenceStatus: 'online',
      },
    ]);
    http.expectOne('/api/v1/conversations/group-1/messages?limit=50').flush({
      messages: [],
      hasMore: false,
    });
    await selectPromise;

    const attachment = {
      id: 'att-1',
      filename: 'diagram.png',
      contentType: 'image/png',
      sizeBytes: 1200,
      image: true,
      width: 64,
      height: 64,
    };
    store.sendMessage('group-1', '', [attachment]);
    expect(send).toHaveBeenCalledWith(
      'message.send',
      expect.objectContaining({
        conversationId: 'group-1',
        body: '',
        attachmentIds: ['att-1'],
      }),
      expect.any(String),
    );

    const sentPayload = send.mock.calls[0][1] as { clientMessageId: string };
    const reqId = send.mock.calls[0][2] as string;
    const serverMsg = {
      id: 'msg-1',
      conversationId: 'group-1',
      seq: 1,
      senderId: 'alice',
      senderUsername: 'alice',
      senderDisplayName: 'Alice',
      clientMessageId: sentPayload.clientMessageId,
      body: '',
      createdAt: '2026-12-14T00:00:01Z',
      editedAt: null,
      deletedAt: null,
      attachments: [attachment],
    };
    events$.next({
      type: 'message.ack',
      requestId: reqId,
      payload: {
        clientMessageId: sentPayload.clientMessageId,
        duplicate: false,
        message: serverMsg,
      },
    });
    expect(store.activeMessages()[0].attachments).toHaveLength(1);

    events$.next({
      type: 'message.updated',
      payload: {
        message: { ...serverMsg, body: 'Edited caption', editedAt: '2026-12-14T00:00:05Z' },
      },
    });
    expect(store.activeMessages()[0].body).toBe('Edited caption');
    expect(store.activeMessages()[0].editedAt).toBe('2026-12-14T00:00:05Z');

    events$.next({
      type: 'message.deleted',
      payload: {
        conversationId: 'group-1',
        messageId: 'msg-1',
        deletedAt: '2026-12-14T00:00:10Z',
        deletedBy: 'alice',
      },
    });
    expect(store.activeMessages()[0].deletedAt).toBe('2026-12-14T00:00:10Z');
    expect(store.activeMessages()[0].attachments).toEqual([]);

    await store.selectConversation(null);
    events$.next({
      type: 'message.new',
      payload: {
        message: {
          id: 'msg-toast',
          conversationId: 'group-1',
          seq: 2,
          senderId: 'bob',
          senderUsername: 'bob',
          senderDisplayName: 'Bob',
          clientMessageId: 'bob-toast-1',
          body: 'New message while elsewhere',
          createdAt: '2026-12-14T00:00:11Z',
          editedAt: null,
          deletedAt: null,
          attachments: [],
        },
      },
    });
    expect(store.incomingToast()).toEqual({
      id: 'msg-toast',
      conversationId: 'group-1',
      kind: 'group',
      title: 'Study Group',
      senderName: 'Bob',
      preview: 'New message while elsewhere',
    });
    store.dismissToast();
    expect(store.incomingToast()).toBeNull();

    events$.next({
      type: 'group.member.removed',
      payload: { conversationId: 'group-1', userId: 'alice', actorId: 'alice' },
    });
    expect(store.conversations()).toEqual([]);
    expect(store.activeConversationId()).toBeNull();
    http.verify();
  });
});
