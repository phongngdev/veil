import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import QRCode from 'qrcode';
import { accountError } from '../account/account-api';
import { UserAvatar } from '../core/user-avatar';
import { SocialStore } from '../social/social-store';
import { ChatApi, ConversationView, GroupInviteView, GroupMemberView } from './chat-api';
import { ChatStore } from './chat-store';

@Component({
  selector: 'app-group-details-dialog',
  imports: [DatePipe, UserAvatar],
  template: `
    <dialog
      #dialogEl
      closedby="any"
      aria-labelledby="group-details-title"
      class="m3-dialog max-h-[88vh] w-[min(34rem,calc(100%-2rem))] overflow-y-auto"
      (click)="onBackdropClick($event, dialogEl)"
    >
      @let conv = conversation();
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <h2 id="group-details-title" class="truncate text-lg font-semibold">
            {{ conv.title || 'Group details' }}
          </h2>
          <p class="text-xs text-on-surface-variant">
            {{ conv.memberCount ?? members().length }} members
            @if (conv.dissolvedAt) {
              · Dissolved (read-only)
            }
          </p>
        </div>
        <button
          type="button"
          class="m3-icon-btn"
          aria-label="Close group details"
          (click)="dialogEl.close()"
        >
          <span class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
      </div>

      <div class="mt-4 flex gap-2 border-b border-outline-variant/60 pb-2" role="tablist">
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'members'"
          [class]="tab() === 'members' ? 'm3-btn-tonal' : 'm3-btn-text'"
          (click)="tab.set('members')"
        >
          Members &amp; Settings
        </button>
        @if (canViewInvites()) {
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="tab() === 'invites'"
            [class]="tab() === 'invites' ? 'm3-btn-tonal' : 'm3-btn-text'"
            (click)="openInvitesTab()"
          >
            Invite Links &amp; QR
          </button>
        }
      </div>

      @if (error()) {
        <p role="alert" class="m3-error-banner mt-3">{{ error() }}</p>
      }
      @if (notice()) {
        <p role="status" class="m3-status-banner mt-3">{{ notice() }}</p>
      }

      @if (tab() === 'members') {
        <div class="mt-4 flex flex-col gap-4">
          @if (isAdminOrOwner() && !conv.dissolvedAt) {
            <form
              class="flex flex-col gap-3 rounded-2xl bg-surface-low p-3.5"
              (submit)="saveSettings($event)"
            >
              <label
                for="edit-group-title"
                class="text-xs font-semibold uppercase tracking-wide text-on-surface-variant"
              >
                Group settings
              </label>
              <input
                id="edit-group-title"
                type="text"
                maxlength="100"
                class="m3-input"
                [value]="editTitle()"
                (input)="editTitle.set($any($event.target).value)"
              />
              <label class="flex cursor-pointer items-center justify-between gap-3 text-sm">
                <span>Allow members to invite friends</span>
                <input
                  type="checkbox"
                  class="size-4 accent-primary"
                  [checked]="editAllowMemberInvite()"
                  (change)="editAllowMemberInvite.set($any($event.target).checked)"
                />
              </label>
              <label class="flex cursor-pointer items-center justify-between gap-3 text-sm">
                <span>Enable invite links &amp; QR code</span>
                <input
                  type="checkbox"
                  class="size-4 accent-primary"
                  [checked]="editInviteLinksEnabled()"
                  (change)="editInviteLinksEnabled.set($any($event.target).checked)"
                />
              </label>
              <div class="flex justify-end">
                <button
                  type="submit"
                  class="m3-btn-tonal"
                  [disabled]="busy() || !editTitle().trim()"
                >
                  Save settings
                </button>
              </div>
            </form>
          }

          @if (canInvite() && !conv.dissolvedAt && invitableFriends().length > 0) {
            <form class="flex items-center gap-2" (submit)="inviteFriend($event)">
              <label for="add-friend-select" class="sr-only">Invite a friend</label>
              <select
                id="add-friend-select"
                class="m3-input flex-1"
                [value]="selectedFriendId()"
                (change)="selectedFriendId.set($any($event.target).value)"
              >
                <option value="">Invite a friend to this group…</option>
                @for (friend of invitableFriends(); track friend.id) {
                  <option [value]="friend.id">
                    {{ friend.displayName }} (&#64;{{ friend.username }})
                  </option>
                }
              </select>
              <button
                type="submit"
                class="m3-btn-filled shrink-0"
                [disabled]="busy() || !selectedFriendId()"
              >
                Add
              </button>
            </form>
          }

          <div class="flex flex-col gap-1.5">
            <h3 class="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
              Members
            </h3>
            @for (member of members(); track member.userId) {
              <div
                class="flex items-center justify-between gap-2 rounded-2xl bg-surface-low px-3 py-2"
              >
                <div class="flex min-w-0 items-center gap-2.5">
                  <app-user-avatar
                    [userId]="member.userId"
                    [name]="member.displayName"
                    [hasAvatar]="member.hasAvatar"
                    [showPresence]="true"
                    [online]="member.online"
                    [presenceStatus]="member.presenceStatus"
                    size="sm"
                  />
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <span class="truncate text-sm font-medium">{{ member.displayName }}</span>
                      <span
                        class="rounded-full bg-secondary-container px-2 py-0.5 text-[10px] font-semibold uppercase text-on-secondary-container"
                      >
                        {{ member.role }}
                      </span>
                    </div>
                    <p class="truncate text-xs text-on-surface-variant">
                      &#64;{{ member.username }}
                    </p>
                  </div>
                </div>

                @if (!conv.dissolvedAt && member.userId !== chat.myUserId()) {
                  <div class="flex shrink-0 items-center gap-1">
                    @if (conv.myRole === 'owner') {
                      <button
                        type="button"
                        class="m3-btn-text text-xs"
                        [disabled]="busy()"
                        (click)="toggleRole(member)"
                      >
                        {{ member.role === 'admin' ? 'Demote' : 'Make admin' }}
                      </button>
                      <button
                        type="button"
                        class="m3-btn-text text-xs"
                        [disabled]="busy()"
                        (click)="transferOwnership(member)"
                      >
                        Make owner
                      </button>
                    }
                    @if (canRemove(member)) {
                      <button
                        type="button"
                        class="m3-icon-btn text-error"
                        [attr.aria-label]="'Remove ' + member.displayName"
                        [disabled]="busy()"
                        (click)="removeMember(member)"
                      >
                        <span class="material-symbols-rounded" aria-hidden="true"
                          >person_remove</span
                        >
                      </button>
                    }
                  </div>
                }
              </div>
            }
          </div>

          <div class="border-t border-outline-variant/60 pt-3">
            @if (conv.myRole === 'owner' && !conv.dissolvedAt && members().length > 1) {
              @if (!showOwnerLeaveWarning()) {
                <button
                  type="button"
                  class="m3-btn-outlined w-full border-error text-error hover:bg-error/10"
                  [disabled]="busy()"
                  (click)="showOwnerLeaveWarning.set(true)"
                >
                  Leave group
                </button>
              } @else {
                <div class="rounded-2xl border border-error/50 bg-error-container/40 p-3.5 text-sm">
                  <p class="font-semibold text-on-surface">You are the group owner</p>
                  <p class="mt-1 text-xs text-on-surface-variant">
                    Transfer ownership to another member above before leaving, or dissolve the group
                    for everyone (all members become read-only).
                  </p>
                  <div class="mt-3 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      class="m3-btn-text"
                      (click)="showOwnerLeaveWarning.set(false)"
                    >
                      Keep group
                    </button>
                    <button
                      type="button"
                      class="m3-btn-danger"
                      [disabled]="busy()"
                      (click)="leaveGroup(true, dialogEl)"
                    >
                      Dissolve group
                    </button>
                  </div>
                </div>
              }
            } @else {
              <button
                type="button"
                class="m3-btn-outlined w-full border-error text-error hover:bg-error/10"
                [disabled]="busy()"
                (click)="leaveGroup(conv.myRole === 'owner' && !conv.dissolvedAt, dialogEl)"
              >
                {{
                  conv.myRole === 'owner' && !conv.dissolvedAt ? 'Dissolve group' : 'Leave group'
                }}
              </button>
            }
          </div>
        </div>
      } @else {
        <div class="mt-4 flex flex-col gap-4">
          @if (!conv.inviteLinksEnabled) {
            <p class="m3-status-banner">Invite links are currently disabled in Group settings.</p>
          } @else if (!conv.dissolvedAt && canInvite()) {
            <form
              class="flex flex-col gap-3 rounded-2xl bg-surface-low p-3.5"
              (submit)="createInvite($event)"
            >
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label
                    for="invite-expiry"
                    class="mb-1 block text-xs font-medium text-on-surface-variant"
                  >
                    Expires in
                  </label>
                  <select
                    id="invite-expiry"
                    class="m3-input"
                    [value]="expiresInHours()"
                    (change)="expiresInHours.set(+$any($event.target).value)"
                  >
                    <option [value]="1">1 hour</option>
                    <option [value]="24">24 hours</option>
                    <option [value]="168">7 days</option>
                    <option [value]="720">30 days</option>
                  </select>
                </div>
                <div>
                  <label
                    for="invite-max-uses"
                    class="mb-1 block text-xs font-medium text-on-surface-variant"
                  >
                    Max uses (optional)
                  </label>
                  <input
                    id="invite-max-uses"
                    type="number"
                    min="1"
                    placeholder="Unlimited"
                    class="m3-input"
                    [value]="maxUses()"
                    (input)="maxUses.set($any($event.target).value)"
                  />
                </div>
              </div>
              <button type="submit" class="m3-btn-filled self-end" [disabled]="busy()">
                Generate invite link &amp; QR
              </button>
            </form>
          }

          <div class="flex flex-col gap-2.5">
            @for (invite of invites(); track invite.id) {
              <div class="rounded-2xl border border-outline-variant/60 bg-surface-low p-3">
                <div class="flex items-center justify-between gap-2">
                  <code class="truncate text-xs font-medium text-primary">{{
                    inviteUrl(invite.code)
                  }}</code>
                  <div class="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      class="m3-icon-btn"
                      aria-label="Copy invite link"
                      (click)="copyInvite(invite.code)"
                    >
                      <span class="material-symbols-rounded" aria-hidden="true">content_copy</span>
                    </button>
                    <button
                      type="button"
                      class="m3-icon-btn"
                      [attr.aria-label]="
                        activeQrCode() === invite.code ? 'Hide QR code' : 'Show QR code'
                      "
                      (click)="toggleQr(invite.code)"
                    >
                      <span class="material-symbols-rounded" aria-hidden="true">qr_code_2</span>
                    </button>
                    @if (canRevoke(invite)) {
                      <button
                        type="button"
                        class="m3-icon-btn text-error"
                        aria-label="Revoke invite link"
                        [disabled]="busy()"
                        (click)="revokeInvite(invite.id)"
                      >
                        <span class="material-symbols-rounded" aria-hidden="true">delete</span>
                      </button>
                    }
                  </div>
                </div>
                <p class="mt-1 text-[11px] text-on-surface-variant">
                  Expires {{ invite.expiresAt | date: 'medium' }} · {{ invite.useCount }}
                  @if (invite.maxUses) {
                    / {{ invite.maxUses }}
                  }
                  uses
                </p>

                @if (activeQrCode() === invite.code && qrDataUrl()) {
                  <div class="mt-3 flex flex-col items-center gap-2 rounded-xl bg-white p-3">
                    <img
                      [src]="qrDataUrl()"
                      [alt]="'QR code for ' + (conv.title || 'group') + ' invite'"
                      width="192"
                      height="192"
                      class="size-48"
                    />
                    <span class="text-xs text-slate-600">Scan to join {{ conv.title }}</span>
                  </div>
                }
              </div>
            } @empty {
              <p class="py-4 text-center text-sm text-on-surface-variant">
                No active invite links yet.
              </p>
            }
          </div>
        </div>
      }
    </dialog>
  `,
})
export class GroupDetailsDialog {
  protected readonly chat = inject(ChatStore);
  private readonly api = inject(ChatApi);
  private readonly social = inject(SocialStore);

  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');
  readonly conversation = input.required<ConversationView>();
  readonly left = output<string>();

  protected readonly tab = signal<'members' | 'invites'>('members');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly showOwnerLeaveWarning = signal(false);

  protected readonly editTitle = signal('');
  protected readonly editAllowMemberInvite = signal(true);
  protected readonly editInviteLinksEnabled = signal(true);
  protected readonly selectedFriendId = signal('');

  protected readonly invites = signal<GroupInviteView[]>([]);
  protected readonly expiresInHours = signal(24);
  protected readonly maxUses = signal('');
  protected readonly activeQrCode = signal<string | null>(null);
  protected readonly qrDataUrl = signal<string | null>(null);

  protected readonly members = computed(() => {
    const conv = this.conversation();
    return this.chat.membersByConversation()[conv.id] ?? [];
  });

  protected readonly isAdminOrOwner = computed(() => {
    const role = this.conversation().myRole;
    return role === 'owner' || role === 'admin';
  });

  protected readonly canInvite = computed(() => {
    const conv = this.conversation();
    return this.isAdminOrOwner() || Boolean(conv.allowMemberInvite);
  });

  protected readonly canViewInvites = computed(() => {
    const conv = this.conversation();
    return (
      this.isAdminOrOwner() || (Boolean(conv.allowMemberInvite) && Boolean(conv.inviteLinksEnabled))
    );
  });

  protected readonly invitableFriends = computed(() => {
    const memberIds = new Set(this.members().map((m) => m.userId));
    return this.social.friends().filter((f) => !memberIds.has(f.id));
  });

  open(): void {
    const conv = this.conversation();
    this.tab.set('members');
    this.error.set('');
    this.notice.set('');
    this.showOwnerLeaveWarning.set(false);
    this.editTitle.set(conv.title ?? '');
    this.editAllowMemberInvite.set(Boolean(conv.allowMemberInvite));
    this.editInviteLinksEnabled.set(Boolean(conv.inviteLinksEnabled));
    this.selectedFriendId.set('');
    this.activeQrCode.set(null);
    this.qrDataUrl.set(null);
    if (this.social.friends().length === 0) {
      void this.social.loadAll();
    }
    void this.chat.loadGroupMembers(conv.id);
    this.dialogEl()?.nativeElement.showModal();
  }

  protected openInvitesTab(): void {
    this.tab.set('invites');
    void this.loadInvites();
  }

  protected canRemove(member: GroupMemberView): boolean {
    const role = this.conversation().myRole;
    if (role === 'owner') return member.role !== 'owner';
    if (role === 'admin') return member.role === 'member';
    return false;
  }

  protected canRevoke(invite: GroupInviteView): boolean {
    return this.isAdminOrOwner() || invite.createdBy === this.chat.myUserId();
  }

  protected inviteUrl(code: string): string {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/invite/${code}`;
  }

  protected saveSettings(event: SubmitEvent): void {
    event.preventDefault();
    const conv = this.conversation();
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    void (async () => {
      try {
        await this.api.updateGroup(conv.id, {
          title: this.editTitle().trim(),
          allowMemberInvite: this.editAllowMemberInvite(),
          inviteLinksEnabled: this.editInviteLinksEnabled(),
        });
        await this.chat.loadConversations();
        this.notice.set('Group settings saved.');
      } catch (err: unknown) {
        this.error.set(accountError(err, 'Could not save group settings.'));
      } finally {
        this.busy.set(false);
      }
    })();
  }

  protected inviteFriend(event: SubmitEvent): void {
    event.preventDefault();
    const friendId = this.selectedFriendId();
    const conv = this.conversation();
    if (!friendId || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    void (async () => {
      try {
        await this.api.addGroupMember(conv.id, friendId);
        this.selectedFriendId.set('');
        await Promise.all([this.chat.loadGroupMembers(conv.id), this.chat.loadConversations()]);
      } catch (err: unknown) {
        this.error.set(accountError(err, 'Could not add member.'));
      } finally {
        this.busy.set(false);
      }
    })();
  }

  protected toggleRole(member: GroupMemberView): void {
    const conv = this.conversation();
    const nextRole = member.role === 'admin' ? 'member' : 'admin';
    this.runAction(async () => {
      await this.api.updateMemberRole(conv.id, member.userId, nextRole);
      await this.chat.loadGroupMembers(conv.id);
    }, 'Could not update member role.');
  }

  protected transferOwnership(member: GroupMemberView): void {
    const conv = this.conversation();
    this.runAction(async () => {
      await this.api.transferOwnership(conv.id, member.userId);
      this.showOwnerLeaveWarning.set(false);
      await Promise.all([this.chat.loadGroupMembers(conv.id), this.chat.loadConversations()]);
      this.notice.set(`Ownership transferred to ${member.displayName}.`);
    }, 'Could not transfer ownership.');
  }

  protected removeMember(member: GroupMemberView): void {
    const conv = this.conversation();
    this.runAction(async () => {
      await this.api.removeGroupMember(conv.id, member.userId);
      await Promise.all([this.chat.loadGroupMembers(conv.id), this.chat.loadConversations()]);
    }, 'Could not remove member.');
  }

  protected leaveGroup(dissolve: boolean, dialog: HTMLDialogElement): void {
    const conv = this.conversation();
    this.runAction(async () => {
      await this.api.leaveGroup(conv.id, dissolve);
      if (dissolve) {
        await this.chat.loadConversations();
        dialog.close();
      } else {
        this.chat.removeConversationLocally(conv.id);
        dialog.close();
        this.left.emit(conv.id);
      }
    }, 'Could not leave group.');
  }

  protected createInvite(event: SubmitEvent): void {
    event.preventDefault();
    const conv = this.conversation();
    const parsedMax = this.maxUses().trim() ? Number(this.maxUses().trim()) : null;
    this.runAction(async () => {
      const created = await this.api.createInvite(conv.id, {
        expiresInHours: this.expiresInHours(),
        maxUses: parsedMax && Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : null,
      });
      this.invites.update((list) => [created, ...list]);
      await this.toggleQr(created.code);
    }, 'Could not create invite link.');
  }

  protected revokeInvite(inviteId: string): void {
    const conv = this.conversation();
    this.runAction(async () => {
      await this.api.revokeInvite(conv.id, inviteId);
      this.invites.update((list) => list.filter((i) => i.id !== inviteId));
    }, 'Could not revoke invite link.');
  }

  protected async copyInvite(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.inviteUrl(code));
      this.notice.set('Invite link copied to clipboard.');
    } catch {
      this.error.set('Could not copy invite link.');
    }
  }

  protected async toggleQr(code: string): Promise<void> {
    if (this.activeQrCode() === code) {
      this.activeQrCode.set(null);
      this.qrDataUrl.set(null);
      return;
    }
    try {
      const url = await QRCode.toDataURL(this.inviteUrl(code), { width: 192, margin: 1 });
      this.activeQrCode.set(code);
      this.qrDataUrl.set(url);
    } catch {
      this.error.set('Could not generate QR code.');
    }
  }

  private async loadInvites(): Promise<void> {
    try {
      const list = await this.api.listInvites(this.conversation().id);
      this.invites.set(list);
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not load invite links.'));
    }
  }

  private runAction(task: () => Promise<void>, fallback: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    void (async () => {
      try {
        await task();
      } catch (err: unknown) {
        this.error.set(accountError(err, fallback));
      } finally {
        this.busy.set(false);
      }
    })();
  }

  protected onBackdropClick(event: MouseEvent, dialog: HTMLDialogElement): void {
    if ('closedBy' in HTMLDialogElement.prototype || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) dialog.close();
  }
}
