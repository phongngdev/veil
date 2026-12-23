import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { Auth } from '../account/auth';
import { ConversationView, MessageView } from '../chat/chat-api';
import { NotificationService } from './notification-service';
import { WsClient, WsEnvelope } from './ws-client';

describe('NotificationService', () => {
  afterEach(() => {
    delete window.veilDesktop;
  });

  function setup() {
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedIn');
    const events$ = new Subject<WsEnvelope>();

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Auth, useValue: { state: authState.asReadonly() } },
        { provide: WsClient, useValue: { events$: events$.asObservable(), send: vi.fn() } },
      ],
    });

    const service = TestBed.inject(NotificationService);
    const http = TestBed.inject(HttpTestingController);
    TestBed.flushEffects();

    return { service, http, events$, authState };
  }

  const baseConv: ConversationView = {
    id: 'conv-1',
    kind: 'direct',
    peer: {
      id: 'bob',
      username: 'bob',
      displayName: 'Bob',
      hasAvatar: false,
      online: true,
    },
    canSend: true,
    lastMessage: null,
    unreadCount: 1,
    lastSeq: 1,
    myLastReadSeq: 0,
    peerLastDeliveredSeq: 0,
    peerLastReadSeq: 0,
    muted: false,
    updatedAt: '2026-12-23T00:00:00Z',
  };

  const baseMessage: MessageView = {
    id: 'msg-1',
    conversationId: 'conv-1',
    seq: 1,
    senderId: 'bob',
    senderUsername: 'bob',
    senderDisplayName: 'Bob',
    clientMessageId: 'c1',
    body: 'Secret hello',
    createdAt: '2026-12-23T00:00:01Z',
  };

  it('delegates to window.veilDesktop, respects showPreview and muted, and dismisses by tag', async () => {
    const notify = vi.fn();
    const dismissNotification = vi.fn();
    window.veilDesktop = { notify, dismissNotification };

    const { service, http, events$ } = setup();
    http.expectOne('/api/v1/users/me/notifications').flush({
      messagesEnabled: true,
      friendRequestsEnabled: true,
      callsEnabled: true,
      soundEnabled: false,
      showPreview: false,
    });
    await Promise.resolve();

    // showPreview: false hides message text
    service.notifyMessage(baseConv, baseMessage);
    expect(notify).toHaveBeenCalledWith({
      title: 'Bob',
      body: 'New message',
      tag: 'conv:conv-1',
      conversationId: 'conv-1',
      route: '/chats/conv-1',
    });

    // muted conversation suppresses notifications and in-app toast
    notify.mockClear();
    const mutedConv = { ...baseConv, muted: true };
    service.notifyMessage(mutedConv, baseMessage);
    expect(notify).not.toHaveBeenCalled();
    expect(service.shouldShowInAppToast(mutedConv)).toBe(false);

    // cross-device dismissal forwards tag to desktop bridge
    service.dismissConversation('conv-1');
    expect(dismissNotification).toHaveBeenCalledWith('conv:conv-1');

    // preferences.updated reloads preferences from server
    events$.next({
      type: 'preferences.updated',
      payload: { scope: 'notifications' },
    });
    http.expectOne('/api/v1/users/me/notifications').flush({
      messagesEnabled: false,
      friendRequestsEnabled: true,
      callsEnabled: true,
      soundEnabled: false,
      showPreview: true,
    });
    await Promise.resolve();
    expect(service.preferences()?.messagesEnabled).toBe(false);
    expect(service.shouldShowInAppToast(baseConv)).toBe(false);
    http.verify();
  });
});
