import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PresenceStatus, UserSummary } from '../social/social-api';

export interface ConversationPeer extends UserSummary {
  online: boolean;
  presenceStatus?: PresenceStatus;
}

export interface MessageView {
  id: string;
  conversationId: string;
  seq: number;
  senderId: string;
  clientMessageId: string;
  body: string;
  createdAt: string;
}

export interface ConversationView {
  id: string;
  kind: 'direct';
  peer: ConversationPeer;
  canSend: boolean;
  lastMessage: MessageView | null;
  unreadCount: number;
  lastSeq: number;
  myLastReadSeq: number;
  peerLastDeliveredSeq: number;
  peerLastReadSeq: number;
  updatedAt: string;
}

export interface MessagePage {
  messages: MessageView[];
  hasMore: boolean;
}

@Service()
export class ChatApi {
  private readonly http = inject(HttpClient);

  conversations() {
    return firstValueFrom(this.http.get<ConversationView[]>('/api/v1/conversations'));
  }

  openDirect(peerUserId: string) {
    return firstValueFrom(
      this.http.post<ConversationView>('/api/v1/conversations/direct', { peerUserId }),
    );
  }

  messages(
    conversationId: string,
    options?: { beforeSeq?: number; afterSeq?: number; limit?: number },
  ) {
    let params = new HttpParams();
    if (options?.beforeSeq !== undefined) params = params.set('beforeSeq', options.beforeSeq);
    if (options?.afterSeq !== undefined) params = params.set('afterSeq', options.afterSeq);
    if (options?.limit !== undefined) params = params.set('limit', options.limit);
    return firstValueFrom(
      this.http.get<MessagePage>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
        { params },
      ),
    );
  }

  markRead(conversationId: string, lastReadSeq: number) {
    return firstValueFrom(
      this.http.post<{ conversationId: string; lastReadSeq: number; deliveredSeq: number }>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/read`,
        { lastReadSeq },
      ),
    );
  }
}
