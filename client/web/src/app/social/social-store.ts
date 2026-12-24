import { computed, DestroyRef, effect, inject, Service, signal } from '@angular/core';
import { Auth } from '../account/auth';
import { NotificationService } from '../core/notification-service';
import { WsClient } from '../core/ws-client';
import {
  BlockedUserView,
  FriendRequestView,
  FriendView,
  PresenceStatus,
  PrivacyPreferences,
  SocialApi,
} from './social-api';

@Service()
export class SocialStore {
  private readonly api = inject(SocialApi);
  private readonly notifications = inject(NotificationService);
  private readonly auth = inject(Auth);
  private readonly ws = inject(WsClient);

  readonly friends = signal<FriendView[]>([]);
  readonly incomingRequests = signal<FriendRequestView[]>([]);
  readonly outgoingRequests = signal<FriendRequestView[]>([]);
  readonly blockedUsers = signal<BlockedUserView[]>([]);
  readonly privacy = signal<PrivacyPreferences | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);

  readonly pendingRequestCount = computed(() => this.incomingRequests().length);

  private initialHelloSeen = false;

  constructor() {
    effect(() => {
      const state = this.auth.state();
      if (state === 'signedIn') {
        void this.loadAll();
      } else if (state === 'signedOut') {
        this.reset();
      }
    });

    const sub = this.ws.events$.subscribe((event) => {
      switch (event.type) {
        case 'hello':
          if (this.initialHelloSeen) {
            void this.refreshSocialLists();
            void this.refreshPrivacy();
          }
          this.initialHelloSeen = true;
          break;
        case 'preferences.updated': {
          const payload = event.payload as { scope?: string } | null;
          if (payload?.scope === 'privacy') {
            void this.refreshPrivacy();
          }
          break;
        }
        case 'presence.update': {
          const payload = event.payload as {
            userId?: string;
            online?: boolean;
            status?: PresenceStatus;
          };
          if (payload.userId && typeof payload.online === 'boolean') {
            const nextStatus: PresenceStatus =
              payload.status ?? (payload.online ? 'online' : 'offline');
            this.friends.update((list) =>
              list.map((friend) =>
                friend.id === payload.userId
                  ? { ...friend, online: payload.online!, presenceStatus: nextStatus }
                  : friend,
              ),
            );
          }
          break;
        }
        case 'social.friend_request.received': {
          const req = event.payload as FriendRequestView;
          if (req?.id) {
            this.incomingRequests.update((list) =>
              list.some((item) => item.id === req.id) ? list : [req, ...list],
            );
            this.notifications.notifyFriendRequest(req);
          }
          break;
        }
        case 'social.friend_request.sent': {
          const req = event.payload as FriendRequestView;
          if (req?.id) {
            this.outgoingRequests.update((list) =>
              list.some((item) => item.id === req.id) ? list : [req, ...list],
            );
          }
          break;
        }
        case 'social.friend_request.accepted':
        case 'social.friend_request.rejected':
        case 'social.friend_request.cancelled':
        case 'social.friend.removed':
        case 'social.relationship.updated':
          void this.refreshSocialLists();
          break;
      }
    });

    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    try {
      const [friends, requests, blocks, privacy] = await Promise.all([
        this.api.friends(),
        this.api.requests(),
        this.api.blocks(),
        this.api.privacy(),
      ]);
      this.friends.set(friends);
      this.incomingRequests.set(requests.incoming);
      this.outgoingRequests.set(requests.outgoing);
      this.blockedUsers.set(blocks);
      this.privacy.set(privacy);
      this.loaded.set(true);
    } catch {
      // Components handle explicit action errors; initial load retries on reconnect.
    } finally {
      this.loading.set(false);
    }
  }

  async refreshSocialLists(): Promise<void> {
    if (this.auth.state() !== 'signedIn') return;
    try {
      const [friends, requests, blocks] = await Promise.all([
        this.api.friends(),
        this.api.requests(),
        this.api.blocks(),
      ]);
      this.friends.set(friends);
      this.incomingRequests.set(requests.incoming);
      this.outgoingRequests.set(requests.outgoing);
      this.blockedUsers.set(blocks);
    } catch {
      // Ignore background refresh error.
    }
  }

  async refreshPrivacy(): Promise<void> {
    if (this.auth.state() !== 'signedIn') return;
    try {
      this.privacy.set(await this.api.privacy());
    } catch {
      // Ignore background refresh error.
    }
  }

  async sendFriendRequest(targetUserId: string) {
    const result = await this.api.sendRequest(targetUserId);
    if (result.status === 'accepted' && result.friend) {
      this.incomingRequests.update((list) => list.filter((req) => req.peer.id !== targetUserId));
      this.friends.update((list) =>
        list.some((f) => f.id === result.friend!.id) ? list : [...list, result.friend!],
      );
    } else if (result.request) {
      this.outgoingRequests.update((list) => [result.request!, ...list]);
    }
    return result;
  }

  async acceptRequest(requestId: string) {
    const friend = await this.api.acceptRequest(requestId);
    this.incomingRequests.update((list) => list.filter((req) => req.id !== requestId));
    this.friends.update((list) =>
      list.some((f) => f.id === friend.id) ? list : [...list, friend],
    );
    return friend;
  }

  async rejectRequest(requestId: string) {
    await this.api.rejectRequest(requestId);
    this.incomingRequests.update((list) => list.filter((req) => req.id !== requestId));
  }

  async cancelRequest(requestId: string) {
    await this.api.cancelRequest(requestId);
    this.outgoingRequests.update((list) => list.filter((req) => req.id !== requestId));
  }

  async removeFriend(userId: string) {
    await this.api.removeFriend(userId);
    this.friends.update((list) => list.filter((friend) => friend.id !== userId));
  }

  async blockUser(userId: string) {
    await this.api.blockUser(userId);
    this.friends.update((list) => list.filter((friend) => friend.id !== userId));
    this.incomingRequests.update((list) => list.filter((req) => req.peer.id !== userId));
    this.outgoingRequests.update((list) => list.filter((req) => req.peer.id !== userId));
    this.blockedUsers.set(await this.api.blocks());
  }

  async unblockUser(userId: string) {
    await this.api.unblockUser(userId);
    this.blockedUsers.update((list) => list.filter((entry) => entry.id !== userId));
  }

  async updatePrivacy(patch: Partial<PrivacyPreferences>) {
    const prev = this.privacy();
    if (prev) {
      this.privacy.set({ ...prev, ...patch });
    }
    try {
      const updated = await this.api.updatePrivacy(patch);
      this.privacy.set(updated);
      return updated;
    } catch (err) {
      this.privacy.update((current) => {
        if (!prev || !current) return prev;
        const rolledBack = { ...current };
        const assignKey = <K extends keyof PrivacyPreferences>(
          target: PrivacyPreferences,
          source: PrivacyPreferences,
          key: K,
        ) => {
          target[key] = source[key];
        };
        for (const key of Object.keys(patch) as (keyof PrivacyPreferences)[]) {
          assignKey(rolledBack, prev, key);
        }
        return rolledBack;
      });
      throw err;
    }
  }

  private reset(): void {
    this.friends.set([]);
    this.incomingRequests.set([]);
    this.outgoingRequests.set([]);
    this.blockedUsers.set([]);
    this.privacy.set(null);
    this.loaded.set(false);
    this.initialHelloSeen = false;
  }
}
