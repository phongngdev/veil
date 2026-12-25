import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CallStore } from '../call/call-store';
import { ChatStore } from '../chat/chat-store';
import { I18nService } from '../core/i18n/i18n';
import { UserAvatar } from '../core/user-avatar';
import { SocialApi } from '../social/social-api';
import { SocialStore } from '../social/social-store';
import { AccountApi, accountError, PublicProfile } from './account-api';

@Component({
  imports: [DatePipe, RouterLink, UserAvatar],
  template: `
    <div class="mx-auto flex h-full w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6">
      <div class="flex items-center gap-2">
        <a routerLink="/friends" class="m3-btn-text no-underline">
          <span class="material-symbols-rounded" aria-hidden="true">arrow_back</span>
          {{ i18n.t('profile.backToFriends') }}
        </a>
      </div>

      @if (error()) {
        <section class="m3-card flex flex-col items-center gap-3 py-10 text-center">
          <span class="material-symbols-rounded text-4xl text-on-surface-variant" aria-hidden="true">
            person_off
          </span>
          <p class="font-medium">{{ error() }}</p>
          <a routerLink="/friends" class="m3-btn-tonal no-underline">
            {{ i18n.t('profile.backToFriends') }}
          </a>
        </section>
      } @else if (loading() && !profile()) {
        <section class="m3-card py-12 text-center text-sm text-on-surface-variant">
          {{ i18n.t('common.loading') }}
        </section>
      } @else if (profile(); as p) {
        <article class="m3-card veil-enter overflow-hidden p-0">
          <div class="relative h-40 w-full bg-gradient-to-br from-primary-container via-secondary-container to-surface-high sm:h-48">
            @if (bannerUrl(); as bUrl) {
              <img [src]="bUrl" alt="" class="h-full w-full object-cover" />
            }
          </div>

          <div class="px-5 pb-6 sm:px-6">
            <div class="-mt-10 flex flex-wrap items-end justify-between gap-4">
              <div class="rounded-full bg-surface-lowest p-1.5 shadow-sm">
                <app-user-avatar
                  [userId]="p.id"
                  [name]="p.displayName"
                  [hasAvatar]="p.hasAvatar"
                  size="lg"
                  [showPresence]="p.self || p.relationship === 'friends'"
                  [online]="p.online"
                  [presenceStatus]="p.presenceStatus ?? null"
                />
              </div>

              <div class="flex flex-wrap items-center gap-2 pt-2">
                @if (p.self) {
                  <a routerLink="/settings" class="m3-btn-tonal no-underline">
                    <span class="material-symbols-rounded" aria-hidden="true">edit</span>
                    {{ i18n.t('profile.editProfile') }}
                  </a>
                } @else {
                  @switch (p.relationship) {
                    @case ('friends') {
                      <button
                        type="button"
                        class="m3-btn-filled"
                        [disabled]="busy()"
                        (click)="openChat(p)"
                      >
                        <span class="material-symbols-rounded" aria-hidden="true">chat</span>
                        {{ i18n.t('friends.message') }}
                      </button>
                      <button
                        type="button"
                        class="m3-icon-btn border border-outline-variant/60"
                        [disabled]="busy()"
                        [attr.aria-label]="i18n.t('chat.voiceCall')"
                        (click)="startCall(p, 'audio')"
                      >
                        <span class="material-symbols-rounded" aria-hidden="true">call</span>
                      </button>
                      <button
                        type="button"
                        class="m3-icon-btn border border-outline-variant/60"
                        [disabled]="busy()"
                        [attr.aria-label]="i18n.t('chat.videoCall')"
                        (click)="startCall(p, 'video')"
                      >
                        <span class="material-symbols-rounded" aria-hidden="true">videocam</span>
                      </button>
                      <button
                        type="button"
                        class="m3-btn-outlined"
                        [disabled]="busy()"
                        (click)="removeFriend(p)"
                      >
                        {{ i18n.t('common.remove') }}
                      </button>
                    }
                    @case ('incoming_request') {
                      <button
                        type="button"
                        class="m3-btn-filled"
                        [disabled]="busy() || !p.requestId"
                        (click)="acceptRequest(p)"
                      >
                        {{ i18n.t('friends.accept') }}
                      </button>
                      <button
                        type="button"
                        class="m3-btn-outlined"
                        [disabled]="busy() || !p.requestId"
                        (click)="declineRequest(p)"
                      >
                        {{ i18n.t('friends.decline') }}
                      </button>
                    }
                    @case ('outgoing_request') {
                      <button
                        type="button"
                        class="m3-btn-outlined"
                        [disabled]="busy() || !p.requestId"
                        (click)="cancelRequest(p)"
                      >
                        {{ i18n.t('friends.cancelRequest') }}
                      </button>
                    }
                    @default {
                      <button
                        type="button"
                        class="m3-btn-filled"
                        [disabled]="busy()"
                        (click)="sendRequest(p)"
                      >
                        <span class="material-symbols-rounded" aria-hidden="true">person_add</span>
                        {{ i18n.t('friends.addFriend') }}
                      </button>
                    }
                  }
                  <button
                    type="button"
                    class="m3-btn-text text-error"
                    [disabled]="busy()"
                    (click)="blockUser(p)"
                  >
                    {{ i18n.t('common.block') }}
                  </button>
                }
              </div>
            </div>

            <div class="mt-4 flex flex-col gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <h1 class="text-2xl font-bold tracking-tight">{{ p.displayName }}</h1>
                @if (p.statusText) {
                  <span
                    class="rounded-full bg-surface-container-high px-3 py-0.5 text-xs font-medium text-on-surface"
                  >
                    {{ p.statusText }}
                  </span>
                }
              </div>
              <p class="text-sm text-on-surface-variant">
                &#64;{{ p.username }}
                @if (p.self || p.relationship === 'friends') {
                  · {{ statusLabel(p.presenceStatus, p.online) }}
                }
              </p>

              @if (p.bio) {
                <div class="mt-2 rounded-2xl bg-surface-low p-3.5">
                  <p class="text-xs font-semibold tracking-wide text-on-surface-variant uppercase">
                    {{ i18n.t('profile.aboutHeading') }}
                  </p>
                  <p class="mt-1 whitespace-pre-wrap text-sm">{{ p.bio }}</p>
                </div>
              }

              <div class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-on-surface-variant">
                @if (p.createdAt) {
                  <span class="inline-flex items-center gap-1">
                    <span class="material-symbols-rounded text-base" aria-hidden="true">
                      calendar_today
                    </span>
                    {{
                      i18n.t('profile.memberSince', {
                        date: (p.createdAt | date: 'mediumDate') ?? '',
                      })
                    }}
                  </span>
                }
                @if (p.friendsSince) {
                  <span class="inline-flex items-center gap-1">
                    <span class="material-symbols-rounded text-base" aria-hidden="true">
                      handshake
                    </span>
                    {{
                      i18n.t('profile.friendsSince', {
                        date: (p.friendsSince | date: 'mediumDate') ?? '',
                      })
                    }}
                  </span>
                }
              </div>
            </div>

            @if (actionError()) {
              <p role="alert" class="m3-error-banner mt-4">{{ actionError() }}</p>
            }
          </div>
        </article>

        @if (!p.self) {
          <div class="grid gap-5 md:grid-cols-2">
            <section class="m3-card flex flex-col gap-3">
              <h2 class="text-base font-semibold">
                {{ i18n.t('profile.mutualFriends', { count: p.mutualFriendCount }) }}
              </h2>
              @for (friend of p.mutualFriends; track friend.id) {
                <a
                  [routerLink]="['/users', friend.username]"
                  class="m3-surface-card flex items-center gap-3 text-on-surface no-underline transition hover:bg-surface-high"
                >
                  <app-user-avatar
                    [userId]="friend.id"
                    [name]="friend.displayName"
                    [hasAvatar]="friend.hasAvatar"
                    size="sm"
                  />
                  <div class="min-w-0">
                    <p class="truncate text-sm font-semibold">{{ friend.displayName }}</p>
                    <p class="truncate text-xs text-on-surface-variant">&#64;{{ friend.username }}</p>
                  </div>
                </a>
              } @empty {
                <p class="text-sm text-on-surface-variant">
                  {{ i18n.t('profile.noMutualFriends') }}
                </p>
              }
            </section>

            <section class="m3-card flex flex-col gap-3">
              <h2 class="text-base font-semibold">
                {{ i18n.t('profile.mutualGroups', { count: p.mutualGroupCount }) }}
              </h2>
              @for (group of p.mutualGroups; track group.id) {
                <a
                  [routerLink]="['/groups', group.id]"
                  class="m3-surface-card flex items-center gap-3 text-on-surface no-underline transition hover:bg-surface-high"
                >
                  <div
                    class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container"
                    aria-hidden="true"
                  >
                    <span class="material-symbols-rounded text-lg">groups</span>
                  </div>
                  <div class="min-w-0">
                    <p class="truncate text-sm font-semibold">{{ group.title }}</p>
                    <p class="truncate text-xs text-on-surface-variant">
                      {{ i18n.t('chat.membersCount', { count: group.memberCount }) }}
                    </p>
                  </div>
                </a>
              } @empty {
                <p class="text-sm text-on-surface-variant">
                  {{ i18n.t('profile.noMutualGroups') }}
                </p>
              }
            </section>
          </div>
        }
      }
    </div>
  `,
})
export class UserProfilePage {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(AccountApi);
  private readonly socialApi = inject(SocialApi);
  private readonly socialStore = inject(SocialStore);
  private readonly chat = inject(ChatStore);
  private readonly call = inject(CallStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  protected readonly profile = signal<PublicProfile | null>(null);
  protected readonly bannerUrl = signal<string | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly actionError = signal('');

  constructor() {
    const sub = this.route.paramMap.subscribe((params) => {
      const username = params.get('username') ?? '';
      void this.loadProfile(username);
    });
    this.destroy.onDestroy(() => {
      sub.unsubscribe();
      this.replaceBanner(null);
    });
  }

  protected statusLabel(status?: string, online?: boolean): string {
    if (status === 'away') return this.i18n.t('nav.away');
    if (status === 'online' || online) return this.i18n.t('nav.online');
    return this.i18n.t('nav.offline');
  }

  protected async openChat(p: PublicProfile) {
    await this.runAction(async () => {
      const conv = await this.chat.openDirectConversation(p.id);
      await this.router.navigate(['/chats', conv.id]);
    });
  }

  protected async startCall(p: PublicProfile, mediaType: 'audio' | 'video') {
    await this.runAction(async () => {
      const conv = await this.chat.openDirectConversation(p.id);
      await this.call.startCall(conv, mediaType);
    });
  }

  protected async sendRequest(p: PublicProfile) {
    await this.runAction(async () => {
      await this.socialApi.sendRequest(p.id);
      await this.socialStore.refreshSocialLists();
      await this.loadProfile(p.username);
    });
  }

  protected async acceptRequest(p: PublicProfile) {
    if (!p.requestId) return;
    await this.runAction(async () => {
      await this.socialApi.acceptRequest(p.requestId!);
      await this.socialStore.refreshSocialLists();
      await this.loadProfile(p.username);
    });
  }

  protected async declineRequest(p: PublicProfile) {
    if (!p.requestId) return;
    await this.runAction(async () => {
      await this.socialApi.rejectRequest(p.requestId!);
      await this.socialStore.refreshSocialLists();
      await this.loadProfile(p.username);
    });
  }

  protected async cancelRequest(p: PublicProfile) {
    if (!p.requestId) return;
    await this.runAction(async () => {
      await this.socialApi.cancelRequest(p.requestId!);
      await this.socialStore.refreshSocialLists();
      await this.loadProfile(p.username);
    });
  }

  protected async removeFriend(p: PublicProfile) {
    await this.runAction(async () => {
      await this.socialApi.removeFriend(p.id);
      await this.socialStore.refreshSocialLists();
      await this.loadProfile(p.username);
    });
  }

  protected async blockUser(p: PublicProfile) {
    await this.runAction(async () => {
      await this.socialApi.blockUser(p.id);
      await this.socialStore.refreshSocialLists();
      await this.router.navigate(['/friends']);
    });
  }

  private async loadProfile(username: string) {
    if (!username) {
      this.error.set(this.i18n.t('profile.notFound'));
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.actionError.set('');
    this.replaceBanner(null);
    try {
      const data = await this.api.userProfileByUsername(username);
      this.profile.set(data);
      if (data.hasBanner) {
        try {
          const blob = await this.api.userBanner(data.id);
          if (!this.destroy.destroyed && this.profile()?.id === data.id) {
            this.replaceBanner(URL.createObjectURL(blob));
          }
        } catch {
          // Leave gradient fallback when banner fails to load.
        }
      }
    } catch (err: unknown) {
      this.profile.set(null);
      this.error.set(accountError(err, this.i18n.t('profile.notFound')));
    } finally {
      this.loading.set(false);
    }
  }

  private async runAction(operation: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.actionError.set('');
    try {
      await operation();
    } catch (err: unknown) {
      this.actionError.set(accountError(err, 'Could not complete your request.'));
    } finally {
      this.busy.set(false);
    }
  }

  private replaceBanner(url: string | null) {
    const previous = this.bannerUrl();
    if (previous) URL.revokeObjectURL(previous);
    this.bannerUrl.set(url);
  }
}
