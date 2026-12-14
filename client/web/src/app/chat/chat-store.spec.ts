import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Auth } from '../account/auth';
import { WsClient, WsEnvelope } from '../core/ws-client';
import { ChatStore } from './chat-store';

describe('ChatStore', () => {
  it('reconciles optimistic messages on ack without duplicates and syncs missed messages after reconnect', async () => {
    const authState = signal<'restoring' | 'signedIn' | 'signedOut' | 'unavailable'>('signedIn');
    const events$ = new Subject<WsEnvelope>();
    const send = vi.fn().mockReturnValue(true);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { state: authState.asReadonly() } },
        { provide: WsClient, useValue: { events$: events$.asObservable(), send } },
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
      updatedAt: '2026-12-14T00:00:00Z',
    };

    http.expectOne('/api/v1/conversations').flush([conv]);
    await Promise.resolve();

    events$.next({ type: 'hello', payload: { userId: 'alice', connectionId: 'c1' } });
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

    // Reconnect hello triggers offline sync via afterSeq=1
    events$.next({ type: 'hello', payload: { userId: 'alice', connectionId: 'c2' } });
    await Promise.resolve();
    http.expectOne('/api/v1/conversations').flush([
      {
        ...conv,
        lastSeq: 2,
      },
    ]);
    await Promise.resolve();
    await Promise.resolve();

    const syncReq = http.expectOne('/api/v1/conversations/conv-1/messages?afterSeq=1&limit=100');
    syncReq.flush({
      messages: [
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
    expect(store.activeMessages()[1].body).toBe('Missed while offline');
    http.verify();
  });
});
