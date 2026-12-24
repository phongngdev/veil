import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CallSummaryView } from '../call/call-api';
import { PresenceStatus, UserSummary } from '../social/social-api';

export interface ConversationPeer extends UserSummary {
  online: boolean;
  presenceStatus?: PresenceStatus;
}

export type GroupRole = 'owner' | 'admin' | 'member';

export interface AttachmentView {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  image: boolean;
  width: number | null;
  height: number | null;
}

export interface ReplyPreviewView {
  id: string;
  senderId: string;
  senderUsername?: string;
  senderDisplayName?: string;
  body: string;
  deletedAt?: string | null;
  hasAttachments?: boolean;
  kind?: 'text' | 'call';
  encryptionVersion?: number;
}

export interface ReactionSummaryView {
  emoji: string;
  userIds: string[];
}

export interface MessageView {
  id: string;
  conversationId: string;
  seq: number;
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
}

export interface ConversationView {
  id: string;
  kind: 'direct' | 'group';
  peer: ConversationPeer | null;
  title?: string | null;
  myRole?: GroupRole | null;
  memberCount?: number;
  allowMemberInvite?: boolean;
  inviteLinksEnabled?: boolean;
  dissolvedAt?: string | null;
  canSend: boolean;
  lastMessage: MessageView | null;
  unreadCount: number;
  lastSeq: number;
  myLastReadSeq: number;
  peerLastDeliveredSeq: number;
  peerLastReadSeq: number;
  muted: boolean;
  e2eeEnabled?: boolean;
  updatedAt: string;
}

export interface MessagePage {
  messages: MessageView[];
  hasMore: boolean;
}

export interface GroupMemberView {
  userId: string;
  username: string;
  displayName: string;
  hasAvatar: boolean;
  role: GroupRole;
  joinedAt: string;
  lastReadSeq: number;
  online: boolean;
  presenceStatus: PresenceStatus;
}

export interface GroupInviteView {
  id: string;
  code: string;
  createdBy: string;
  expiresAt: string;
  maxUses: number | null;
  useCount: number;
  createdAt: string;
}

export interface InvitePreviewView {
  code: string;
  conversationId: string;
  title: string;
  memberCount: number;
  expiresAt: string;
  alreadyMember: boolean;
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

  createGroup(body: {
    title: string;
    memberIds: string[];
    allowMemberInvite?: boolean;
    inviteLinksEnabled?: boolean;
  }) {
    return firstValueFrom(this.http.post<ConversationView>('/api/v1/conversations/groups', body));
  }

  updateGroup(
    conversationId: string,
    body: { title?: string; allowMemberInvite?: boolean; inviteLinksEnabled?: boolean },
  ) {
    return firstValueFrom(
      this.http.patch<ConversationView>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}`,
        body,
      ),
    );
  }

  groupMembers(conversationId: string) {
    return firstValueFrom(
      this.http.get<GroupMemberView[]>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/members`,
      ),
    );
  }

  addGroupMember(conversationId: string, userId: string) {
    return firstValueFrom(
      this.http.post<void>(`/api/v1/conversations/${encodeURIComponent(conversationId)}/members`, {
        userId,
      }),
    );
  }

  updateMemberRole(conversationId: string, userId: string, role: 'admin' | 'member') {
    return firstValueFrom(
      this.http.patch<void>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(userId)}`,
        { role },
      ),
    );
  }

  removeGroupMember(conversationId: string, userId: string) {
    return firstValueFrom(
      this.http.delete<void>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(userId)}`,
      ),
    );
  }

  transferOwnership(conversationId: string, newOwnerUserId: string) {
    return firstValueFrom(
      this.http.post<void>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/transfer-ownership`,
        { newOwnerUserId },
      ),
    );
  }

  leaveGroup(conversationId: string, dissolve = false) {
    return firstValueFrom(
      this.http.post<void>(`/api/v1/conversations/${encodeURIComponent(conversationId)}/leave`, {
        dissolve,
      }),
    );
  }

  listInvites(conversationId: string) {
    return firstValueFrom(
      this.http.get<GroupInviteView[]>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/invites`,
      ),
    );
  }

  createInvite(
    conversationId: string,
    options?: { expiresInHours?: number; maxUses?: number | null },
  ) {
    return firstValueFrom(
      this.http.post<GroupInviteView>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/invites`,
        options ?? {},
      ),
    );
  }

  revokeInvite(conversationId: string, inviteId: string) {
    return firstValueFrom(
      this.http.delete<void>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/invites/${encodeURIComponent(inviteId)}`,
      ),
    );
  }

  previewInvite(code: string) {
    return firstValueFrom(
      this.http.get<InvitePreviewView>(`/api/v1/invites/${encodeURIComponent(code)}`),
    );
  }

  joinInvite(code: string) {
    return firstValueFrom(
      this.http.post<ConversationView>(`/api/v1/invites/${encodeURIComponent(code)}/join`, {}),
    );
  }

  messages(
    conversationId: string,
    options?: { beforeSeq?: number; afterSeq?: number; updatedSince?: string; limit?: number },
  ) {
    let params = new HttpParams();
    if (options?.beforeSeq !== undefined) params = params.set('beforeSeq', options.beforeSeq);
    if (options?.afterSeq !== undefined) params = params.set('afterSeq', options.afterSeq);
    if (options?.updatedSince !== undefined) params = params.set('updatedSince', options.updatedSince);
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

  editMessage(
    conversationId: string,
    messageId: string,
    body: string,
    envelope?: {
      encryptionVersion: 1;
      ciphertext: string;
      nonce: string;
      senderKeyId: string;
      recipientKeyId: string;
    },
  ) {
    return firstValueFrom(
      this.http.patch<MessageView>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
        envelope ? { body: '', ...envelope } : { body },
      ),
    );
  }

  setConversationE2ee(conversationId: string, enabled: boolean) {
    return firstValueFrom(
      this.http.patch<{ conversationId: string; e2eeEnabled: boolean }>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/e2ee`,
        { enabled },
      ),
    );
  }

  deleteMessage(conversationId: string, messageId: string) {
    return firstValueFrom(
      this.http.delete<{
        conversationId: string;
        messageId: string;
        deletedAt: string;
        deletedBy: string;
      }>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
      ),
    );
  }

  toggleReaction(conversationId: string, messageId: string, emoji: string) {
    return firstValueFrom(
      this.http.put<{
        conversationId: string;
        messageId: string;
        reactions: ReactionSummaryView[];
      }>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
        { emoji },
      ),
    );
  }

  uploadAttachment(conversationId: string, file: File) {
    const form = new FormData();
    form.append('file', file, file.name);
    return firstValueFrom(
      this.http.post<AttachmentView>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/attachments`,
        form,
      ),
    );
  }
}
