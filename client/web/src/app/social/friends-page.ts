import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { accountError } from '../account/account-api';
import { ChatStore } from '../chat/chat-store';
import { I18nService } from '../core/i18n/i18n';
import { UserAvatar } from '../core/user-avatar';
import { SocialApi, UserSearchResult } from './social-api';
import { SocialStore } from './social-store';

type FriendsTab = 'friends' | 'requests' | 'search' | 'blocked';

@Component({
  imports: [DatePipe, RouterLink, UserAvatar],
  template: `
    <div class="mx-auto flex h-full w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">{{ i18n.t('friends.title') }}</h1>
          <p class="text-sm text-on-surface-variant">
            {{ i18n.t('friends.subtitle') }}
          </p>
        </div>
        <button type="button" class="m3-btn-tonal" [disabled]="busy()" (click)="refresh()">
          <span class="material-symbols-rounded" aria-hidden="true">refresh</span>
          {{ i18n.t('common.refresh') }}
        </button>
      </header>

      <div
        role="tablist"
        aria-label="Social sections"
        class="inline-flex flex-wrap gap-1 rounded-full bg-surface-container p-1 self-start"
      >
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'friends'"
          [class]="tabClass('friends')"
          (click)="tab.set('friends')"
        >
          {{ i18n.t('friends.tabFriends', { count: store.friends().length }) }}
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'requests'"
          [class]="tabClass('requests')"
          (click)="tab.set('requests')"
        >
          {{ i18n.t('friends.tabRequests') }}
          @if (store.pendingRequestCount() > 0) {
            <span
              class="ml-1 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-on-primary"
            >
              {{ store.pendingRequestCount() }}
            </span>
          }
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'search'"
          [class]="tabClass('search')"
          (click)="tab.set('search')"
        >
          {{ i18n.t('friends.tabFind') }}
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'blocked'"
          [class]="tabClass('blocked')"
          (click)="tab.set('blocked')"
        >
          {{ i18n.t('friends.tabBlocked', { count: store.blockedUsers().length }) }}
        </button>
      </div>

      @if (error()) {
        <p role="alert" class="m3-error-banner">{{ error() }}</p>
      }
      @if (status()) {
        <p role="status" class="m3-status-banner">{{ status() }}</p>
      }

      @switch (tab()) {
        @case ('friends') {
          <section aria-label="Friends list" class="veil-enter flex flex-col gap-3">
            @for (friend of sortedFriends(); track friend.id) {
              <article class="m3-surface-card flex flex-wrap items-center justify-between gap-3">
                <a
                  [routerLink]="['/users', friend.username]"
                  class="flex min-w-0 items-center gap-3 text-on-surface no-underline hover:opacity-85"
                >
                  <app-user-avatar
                    [userId]="friend.id"
                    [name]="friend.displayName"
                    [hasAvatar]="friend.hasAvatar"
                    [showPresence]="true"
                    [online]="friend.online"
                    [presenceStatus]="friend.presenceStatus ?? null"
                  />
                  <div class="min-w-0">
                    <p class="truncate font-semibold">{{ friend.displayName }}</p>
                    <p class="truncate text-sm text-on-surface-variant">
                      &#64;{{ friend.username }} ·
                      {{ statusLabel(friend.presenceStatus, friend.online) }}
                    </p>
                  </div>
                </a>
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    class="m3-btn-filled"
                    [disabled]="busy()"
                    (click)="openChat(friend.id)"
                  >
                    <span class="material-symbols-rounded" aria-hidden="true">chat</span>
                    {{ i18n.t('friends.message') }}
                  </button>
                  <button
                    type="button"
                    class="m3-btn-outlined"
                    [disabled]="busy()"
                    (click)="askAction('remove', friend.id, friend.displayName, confirmDialog)"
                  >
                    {{ i18n.t('common.remove') }}
                  </button>
                  <button
                    type="button"
                    class="m3-btn-text text-error"
                    [disabled]="busy()"
                    (click)="askAction('block', friend.id, friend.displayName, confirmDialog)"
                  >
                    {{ i18n.t('common.block') }}
                  </button>
                </div>
              </article>
            } @empty {
              <div class="m3-surface-card py-10 text-center text-on-surface-variant">
                <p class="font-medium">{{ i18n.t('friends.noFriends') }}</p>
                <p class="mt-1 text-sm">{{ i18n.t('friends.noFriendsHint') }}</p>
              </div>
            }
          </section>
        }

        @case ('requests') {
          <div class="veil-enter grid gap-6 md:grid-cols-2">
            <section aria-label="Incoming friend requests" class="flex flex-col gap-3">
              <h2 class="text-base font-semibold">
                {{ i18n.t('friends.incoming', { count: store.incomingRequests().length }) }}
              </h2>
              @for (req of store.incomingRequests(); track req.id) {
                <article class="m3-surface-card flex flex-col gap-3">
                  <a
                    [routerLink]="['/users', req.peer.username]"
                    class="flex items-center gap-3 text-on-surface no-underline hover:opacity-85"
                  >
                    <app-user-avatar
                      [userId]="req.peer.id"
                      [name]="req.peer.displayName"
                      [hasAvatar]="req.peer.hasAvatar"
                    />
                    <div class="min-w-0">
                      <p class="truncate font-semibold">{{ req.peer.displayName }}</p>
                      <p class="truncate text-sm text-on-surface-variant">
                        &#64;{{ req.peer.username }} · {{ req.createdAt | date: 'mediumDate' }}
                      </p>
                    </div>
                  </a>
                  <div class="flex flex-wrap gap-2">
                    <button
                      type="button"
                      class="m3-btn-filled"
                      [disabled]="busy()"
                      (click)="accept(req.id)"
                    >
                      {{ i18n.t('friends.accept') }}
                    </button>
                    <button
                      type="button"
                      class="m3-btn-outlined"
                      [disabled]="busy()"
                      (click)="reject(req.id)"
                    >
                      {{ i18n.t('friends.decline') }}
                    </button>
                  </div>
                </article>
              } @empty {
                <p class="m3-surface-card text-sm text-on-surface-variant">
                  {{ i18n.t('friends.noIncoming') }}
                </p>
              }
            </section>

            <section aria-label="Outgoing friend requests" class="flex flex-col gap-3">
              <h2 class="text-base font-semibold">
                {{ i18n.t('friends.sent', { count: store.outgoingRequests().length }) }}
              </h2>
              @for (req of store.outgoingRequests(); track req.id) {
                <article class="m3-surface-card flex items-center justify-between gap-3">
                  <a
                    [routerLink]="['/users', req.peer.username]"
                    class="flex min-w-0 items-center gap-3 text-on-surface no-underline hover:opacity-85"
                  >
                    <app-user-avatar
                      [userId]="req.peer.id"
                      [name]="req.peer.displayName"
                      [hasAvatar]="req.peer.hasAvatar"
                    />
                    <div class="min-w-0">
                      <p class="truncate font-semibold">{{ req.peer.displayName }}</p>
                      <p class="truncate text-sm text-on-surface-variant">
                        &#64;{{ req.peer.username }}
                      </p>
                    </div>
                  </a>
                  <button
                    type="button"
                    class="m3-btn-outlined"
                    [disabled]="busy()"
                    (click)="cancel(req.id)"
                  >
                    {{ i18n.t('common.cancel') }}
                  </button>
                </article>
              } @empty {
                <p class="m3-surface-card text-sm text-on-surface-variant">
                  {{ i18n.t('friends.noSent') }}
                </p>
              }
            </section>
          </div>
        }

        @case ('search') {
          <section aria-label="Find users" class="veil-enter flex flex-col gap-4">
            <form class="flex flex-wrap gap-2" (submit)="runSearch($event)">
              <label for="user-search" class="sr-only">Search by username or display name</label>
              <input
                id="user-search"
                type="search"
                class="m3-input flex-1 min-w-52"
                [placeholder]="i18n.t('friends.searchPlaceholder')"
                [value]="searchQuery()"
                (input)="onSearchInput($event)"
              />
              <button type="submit" class="m3-btn-filled" [disabled]="searching()">
                <span class="material-symbols-rounded" aria-hidden="true">search</span>
                {{ i18n.t('friends.searchButton') }}
              </button>
            </form>

            @for (user of searchResults(); track user.id) {
              <article class="m3-surface-card flex flex-wrap items-center justify-between gap-3">
                <a
                  [routerLink]="['/users', user.username]"
                  class="flex min-w-0 items-center gap-3 text-on-surface no-underline hover:opacity-85"
                >
                  <app-user-avatar
                    [userId]="user.id"
                    [name]="user.displayName"
                    [hasAvatar]="user.hasAvatar"
                  />
                  <div class="min-w-0">
                    <p class="truncate font-semibold">{{ user.displayName }}</p>
                    <p class="truncate text-sm text-on-surface-variant">&#64;{{ user.username }}</p>
                  </div>
                </a>
                <div class="flex flex-wrap gap-2">
                  @switch (user.relationship) {
                    @case ('friends') {
                      <button
                        type="button"
                        class="m3-btn-tonal"
                        [disabled]="busy()"
                        (click)="openChat(user.id)"
                      >
                        Message
                      </button>
                    }
                    @case ('incoming_request') {
                      <button
                        type="button"
                        class="m3-btn-filled"
                        [disabled]="busy() || !user.requestId"
                        (click)="acceptFromSearch(user)"
                      >
                        Accept request
                      </button>
                    }
                    @case ('outgoing_request') {
                      <button
                        type="button"
                        class="m3-btn-outlined"
                        [disabled]="busy() || !user.requestId"
                        (click)="cancelFromSearch(user)"
                      >
                        Cancel request
                      </button>
                    }
                    @default {
                      <button
                        type="button"
                        class="m3-btn-filled"
                        [disabled]="busy()"
                        (click)="sendRequest(user)"
                      >
                        <span class="material-symbols-rounded" aria-hidden="true">person_add</span>
                        Add friend
                      </button>
                    }
                  }
                  <button
                    type="button"
                    class="m3-btn-text text-error"
                    [disabled]="busy()"
                    (click)="askAction('block', user.id, user.displayName, confirmDialog)"
                  >
                    Block
                  </button>
                </div>
              </article>
            } @empty {
              @if (hasSearched()) {
                <p class="m3-surface-card text-sm text-on-surface-variant">
                  {{ i18n.t('friends.noSearchResults') }}
                </p>
              }
            }
          </section>
        }

        @case ('blocked') {
          <section aria-label="Blocked users" class="veil-enter flex flex-col gap-3">
            @for (entry of store.blockedUsers(); track entry.id) {
              <article class="m3-surface-card flex flex-wrap items-center justify-between gap-3">
                <div class="flex min-w-0 items-center gap-3">
                  <app-user-avatar
                    [userId]="entry.id"
                    [name]="entry.displayName"
                    [hasAvatar]="entry.hasAvatar"
                  />
                  <div class="min-w-0">
                    <p class="truncate font-semibold">{{ entry.displayName }}</p>
                    <p class="truncate text-sm text-on-surface-variant">
                      &#64;{{ entry.username }} ·
                      {{
                        i18n.t('friends.blockedOn', {
                          date: (entry.blockedAt | date: 'mediumDate') ?? '',
                        })
                      }}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  class="m3-btn-outlined"
                  [disabled]="busy()"
                  (click)="unblock(entry.id)"
                >
                  {{ i18n.t('common.unblock') }}
                </button>
              </article>
            } @empty {
              <p class="m3-surface-card text-sm text-on-surface-variant">
                {{ i18n.t('friends.noBlocked') }}
              </p>
            }
          </section>
        }
      }

      <dialog
        #confirmDialog
        closedby="any"
        aria-labelledby="social-confirm-title"
        aria-describedby="social-confirm-desc"
        class="m3-dialog"
        (click)="onDialogBackdropClick($event, confirmDialog)"
      >
        <h2 id="social-confirm-title" class="text-lg font-semibold">
          {{ pendingAction()?.kind === 'block' ? 'Block user?' : 'Remove friend?' }}
        </h2>
        <p id="social-confirm-desc" class="my-3 text-sm text-on-surface-variant">
          @if (pendingAction()?.kind === 'block') {
            Blocking {{ pendingAction()?.name }} removes any friendship or pending request and makes
            existing conversation history read-only.
          } @else {
            Removing {{ pendingAction()?.name }} stops new direct messages until you become friends
            again.
          }
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="m3-btn-text" (click)="confirmDialog.close()">Cancel</button>
          <button
            type="button"
            class="m3-btn-danger"
            [disabled]="busy()"
            (click)="confirmPendingAction(confirmDialog)"
          >
            {{ pendingAction()?.kind === 'block' ? 'Block' : 'Remove' }}
          </button>
        </div>
      </dialog>
    </div>
  `,
})
export class FriendsPage {
  protected readonly store = inject(SocialStore);
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(SocialApi);
  private readonly chat = inject(ChatStore);
  private readonly router = inject(Router);

  protected readonly tab = signal<FriendsTab>('friends');
  protected readonly searchQuery = signal('');
  protected readonly searchResults = signal<UserSearchResult[]>([]);
  protected readonly searching = signal(false);
  protected readonly hasSearched = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly pendingAction = signal<{
    kind: 'remove' | 'block';
    userId: string;
    name: string;
  } | null>(null);

  protected readonly sortedFriends = computed(() =>
    [...this.store.friends()].sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    }),
  );

  private debounceTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.debounceTimer !== undefined) clearTimeout(this.debounceTimer);
    });
  }

  protected statusLabel(status: string | undefined, online: boolean): string {
    const resolved = status ?? (online ? 'online' : 'offline');
    if (resolved === 'away') return 'Away';
    return resolved === 'online' ? 'Online' : 'Offline';
  }

  protected tabClass(target: FriendsTab): string {
    return (
      'inline-flex min-h-9 cursor-pointer items-center rounded-full px-4 py-1.5 text-sm font-medium transition ' +
      (this.tab() === target
        ? 'bg-primary-container text-on-primary-container'
        : 'text-on-surface-variant hover:bg-on-surface/5')
    );
  }

  protected refresh(): void {
    void this.run('Could not refresh social lists.', () => this.store.loadAll());
  }

  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);
    if (this.debounceTimer !== undefined) clearTimeout(this.debounceTimer);
    const trimmed = value.trim();
    if (trimmed.length < 2) {
      this.searchResults.set([]);
      this.hasSearched.set(false);
      return;
    }
    this.debounceTimer = setTimeout(() => {
      void this.executeSearch();
    }, 300);
  }

  protected runSearch(event: SubmitEvent): void {
    event.preventDefault();
    if (this.debounceTimer !== undefined) clearTimeout(this.debounceTimer);
    void this.executeSearch();
  }

  private async executeSearch(): Promise<void> {
    const q = this.searchQuery().trim();
    if (q.length < 2) {
      this.error.set('Enter at least 2 characters to search.');
      return;
    }
    this.searching.set(true);
    this.error.set('');
    try {
      this.searchResults.set(await this.api.searchUsers(q));
      this.hasSearched.set(true);
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Search failed.'));
    } finally {
      this.searching.set(false);
    }
  }

  protected sendRequest(user: UserSearchResult): void {
    void this.run('Could not send friend request.', async () => {
      const res = await this.store.sendFriendRequest(user.id);
      this.searchResults.update((list) =>
        list.map((item) =>
          item.id === user.id
            ? {
                ...item,
                relationship: res.status === 'accepted' ? 'friends' : 'outgoing_request',
                requestId: res.request?.id ?? null,
              }
            : item,
        ),
      );
      this.status.set(
        res.status === 'accepted' ? 'Friend request accepted.' : 'Friend request sent.',
      );
    });
  }

  protected accept(requestId: string): void {
    void this.run('Could not accept request.', async () => {
      await this.store.acceptRequest(requestId);
      this.status.set('Friend added.');
    });
  }

  protected reject(requestId: string): void {
    void this.run('Could not decline request.', async () => {
      await this.store.rejectRequest(requestId);
      this.status.set('Request declined.');
    });
  }

  protected cancel(requestId: string): void {
    void this.run('Could not cancel request.', async () => {
      await this.store.cancelRequest(requestId);
      this.status.set('Request cancelled.');
    });
  }

  protected acceptFromSearch(user: UserSearchResult): void {
    if (!user.requestId) return;
    void this.run('Could not accept request.', async () => {
      await this.store.acceptRequest(user.requestId!);
      this.searchResults.update((list) =>
        list.map((item) =>
          item.id === user.id ? { ...item, relationship: 'friends', requestId: null } : item,
        ),
      );
      this.status.set('Friend added.');
    });
  }

  protected cancelFromSearch(user: UserSearchResult): void {
    if (!user.requestId) return;
    void this.run('Could not cancel request.', async () => {
      await this.store.cancelRequest(user.requestId!);
      this.searchResults.update((list) =>
        list.map((item) =>
          item.id === user.id ? { ...item, relationship: 'none', requestId: null } : item,
        ),
      );
      this.status.set('Request cancelled.');
    });
  }

  protected unblock(userId: string): void {
    void this.run('Could not unblock user.', async () => {
      await this.store.unblockUser(userId);
      this.status.set('User unblocked.');
    });
  }

  protected openChat(userId: string): void {
    void this.run('Could not open conversation.', async () => {
      const conv = await this.chat.openDirectConversation(userId);
      await this.router.navigate(['/chats', conv.id]);
    });
  }

  protected askAction(
    kind: 'remove' | 'block',
    userId: string,
    name: string,
    dialog: HTMLDialogElement,
  ): void {
    this.pendingAction.set({ kind, userId, name });
    dialog.showModal();
  }

  protected confirmPendingAction(dialog: HTMLDialogElement): void {
    const action = this.pendingAction();
    dialog.close();
    if (!action) return;
    if (action.kind === 'block') {
      void this.run('Could not block user.', async () => {
        await this.store.blockUser(action.userId);
        this.searchResults.update((list) => list.filter((u) => u.id !== action.userId));
        this.status.set('User blocked.');
      });
    } else {
      void this.run('Could not remove friend.', async () => {
        await this.store.removeFriend(action.userId);
        this.status.set('Friend removed.');
      });
    }
  }

  protected onDialogBackdropClick(event: MouseEvent, dialog: HTMLDialogElement): void {
    if ('closedBy' in HTMLDialogElement.prototype || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) dialog.close();
  }

  private async run(fallback: string, operation: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await operation();
    } catch (err: unknown) {
      this.error.set(accountError(err, fallback));
    } finally {
      this.busy.set(false);
    }
  }
}
