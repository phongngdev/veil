import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export type PresenceStatus = 'online' | 'away' | 'offline';

export interface UserSummary {
  id: string;
  username: string;
  displayName: string;
  hasAvatar: boolean;
}

export type SearchRelationship = 'none' | 'friends' | 'incoming_request' | 'outgoing_request';

export interface UserSearchResult extends UserSummary {
  relationship: SearchRelationship;
  requestId: string | null;
}

export interface FriendView extends UserSummary {
  friendsSince: string;
  online: boolean;
  presenceStatus?: PresenceStatus;
}

export interface FriendRequestView {
  id: string;
  peer: UserSummary;
  createdAt: string;
}

export interface FriendRequestsView {
  incoming: FriendRequestView[];
  outgoing: FriendRequestView[];
}

export interface FriendRequestResult {
  status: 'pending' | 'accepted';
  request: FriendRequestView | null;
  friend: FriendView | null;
}

export interface BlockedUserView extends UserSummary {
  blockedAt: string;
}

export type AvatarVisibility = 'everyone' | 'friends' | 'nobody';
export type ContactPermission = 'friends' | 'nobody';

export interface PrivacyPreferences {
  discoverable: boolean;
  allowFriendRequests: boolean;
  showOnlineStatus: boolean;
  showReadReceipts: boolean;
  showTypingIndicators: boolean;
  avatarVisibility: AvatarVisibility;
  callPermission: ContactPermission;
  groupInvitePermission: ContactPermission;
  aiEnabled: boolean;
  aiTranslationEnabled: boolean;
  aiSummarizationEnabled: boolean;
  aiAssistantEnabled: boolean;
  aiConsentUpdatedAt?: string | null;
}

@Service()
export class SocialApi {
  private readonly http = inject(HttpClient);

  searchUsers(query: string, limit = 20) {
    return firstValueFrom(
      this.http.get<UserSearchResult[]>('/api/v1/users/search', {
        params: { q: query, limit: String(limit) },
      }),
    );
  }

  friends() {
    return firstValueFrom(this.http.get<FriendView[]>('/api/v1/friends'));
  }

  removeFriend(userId: string) {
    return firstValueFrom(this.http.delete<void>(`/api/v1/friends/${encodeURIComponent(userId)}`));
  }

  requests() {
    return firstValueFrom(this.http.get<FriendRequestsView>('/api/v1/friends/requests'));
  }

  sendRequest(targetUserId: string) {
    return firstValueFrom(
      this.http.post<FriendRequestResult>('/api/v1/friends/requests', { targetUserId }),
    );
  }

  acceptRequest(requestId: string) {
    return firstValueFrom(
      this.http.post<FriendView>(
        `/api/v1/friends/requests/${encodeURIComponent(requestId)}/accept`,
        null,
      ),
    );
  }

  rejectRequest(requestId: string) {
    return firstValueFrom(
      this.http.post<void>(
        `/api/v1/friends/requests/${encodeURIComponent(requestId)}/reject`,
        null,
      ),
    );
  }

  cancelRequest(requestId: string) {
    return firstValueFrom(
      this.http.delete<void>(`/api/v1/friends/requests/${encodeURIComponent(requestId)}`),
    );
  }

  blocks() {
    return firstValueFrom(this.http.get<BlockedUserView[]>('/api/v1/blocks'));
  }

  blockUser(userId: string) {
    return firstValueFrom(
      this.http.put<void>(`/api/v1/blocks/${encodeURIComponent(userId)}`, null),
    );
  }

  unblockUser(userId: string) {
    return firstValueFrom(this.http.delete<void>(`/api/v1/blocks/${encodeURIComponent(userId)}`));
  }

  privacy() {
    return firstValueFrom(this.http.get<PrivacyPreferences>('/api/v1/users/me/privacy'));
  }

  updatePrivacy(patch: Partial<PrivacyPreferences>) {
    return firstValueFrom(this.http.patch<PrivacyPreferences>('/api/v1/users/me/privacy', patch));
  }
}
