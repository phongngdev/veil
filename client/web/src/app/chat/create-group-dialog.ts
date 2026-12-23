import { Component, computed, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { accountError } from '../account/account-api';
import { I18nService } from '../core/i18n/i18n';
import { UserAvatar } from '../core/user-avatar';
import { SocialStore } from '../social/social-store';
import { ConversationView } from './chat-api';
import { ChatStore } from './chat-store';

@Component({
  selector: 'app-create-group-dialog',
  imports: [UserAvatar],
  template: `
    <dialog
      #dialogEl
      closedby="any"
      aria-labelledby="create-group-title"
      class="m3-dialog w-[min(30rem,calc(100%-2rem))]"
      (click)="onBackdropClick($event, dialogEl)"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 id="create-group-title" class="text-lg font-semibold">
          {{ i18n.t('group.createTitle') }}
        </h2>
        <button
          type="button"
          class="m3-icon-btn"
          [attr.aria-label]="i18n.t('group.closeCreate')"
          (click)="dialogEl.close()"
        >
          <span class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
      </div>

      @if (error()) {
        <p role="alert" class="m3-error-banner mt-3">{{ error() }}</p>
      }

      <form class="mt-4 flex flex-col gap-4" (submit)="submit($event, dialogEl)">
        <div>
          <label for="group-name-input" class="mb-1.5 block text-sm font-medium">
            {{ i18n.t('group.nameLabel') }}
          </label>
          <input
            id="group-name-input"
            type="text"
            maxlength="100"
            required
            autofocus
            class="m3-input"
            [placeholder]="i18n.t('group.namePlaceholder')"
            [value]="title()"
            (input)="title.set($any($event.target).value)"
          />
        </div>

        <div class="flex flex-col gap-2">
          <span class="text-sm font-medium">
            {{ i18n.t('group.addFriends', { count: selectedCount() }) }}
          </span>
          <div
            class="max-h-48 overflow-y-auto rounded-2xl border border-outline-variant/60 bg-surface-low p-2"
          >
            @for (friend of social.friends(); track friend.id) {
              <label
                class="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-on-surface/5"
              >
                <input
                  type="checkbox"
                  class="size-4 accent-primary"
                  [checked]="selectedIds().has(friend.id)"
                  (change)="toggleFriend(friend.id)"
                />
                <app-user-avatar
                  [userId]="friend.id"
                  [name]="friend.displayName"
                  [hasAvatar]="friend.hasAvatar"
                  size="sm"
                />
                <div class="min-w-0 flex-1">
                  <div class="truncate text-sm font-medium">{{ friend.displayName }}</div>
                  <div class="truncate text-xs text-on-surface-variant">
                    &#64;{{ friend.username }}
                  </div>
                </div>
              </label>
            } @empty {
              <p class="px-2 py-4 text-center text-xs text-on-surface-variant">
                {{ i18n.t('group.noFriendsHint') }}
              </p>
            }
          </div>
        </div>

        <div class="flex flex-col gap-2 rounded-2xl bg-surface-low p-3 text-sm">
          <label class="flex cursor-pointer items-center justify-between gap-3">
            <span>{{ i18n.t('group.allowMemberInvite') }}</span>
            <input
              type="checkbox"
              class="size-4 accent-primary"
              [checked]="allowMemberInvite()"
              (change)="allowMemberInvite.set($any($event.target).checked)"
            />
          </label>
          <label class="flex cursor-pointer items-center justify-between gap-3">
            <span>{{ i18n.t('group.enableInviteLinks') }}</span>
            <input
              type="checkbox"
              class="size-4 accent-primary"
              [checked]="inviteLinksEnabled()"
              (change)="inviteLinksEnabled.set($any($event.target).checked)"
            />
          </label>
        </div>

        <div class="flex justify-end gap-2 pt-1">
          <button type="button" class="m3-btn-text" (click)="dialogEl.close()">
            {{ i18n.t('common.cancel') }}
          </button>
          <button type="submit" class="m3-btn-filled" [disabled]="busy() || !title().trim()">
            {{ busy() ? i18n.t('group.creating') : i18n.t('group.createButton') }}
          </button>
        </div>
      </form>
    </dialog>
  `,
})
export class CreateGroupDialog {
  protected readonly social = inject(SocialStore);
  protected readonly i18n = inject(I18nService);
  private readonly chat = inject(ChatStore);

  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');
  readonly created = output<ConversationView>();

  protected readonly title = signal('');
  protected readonly selectedIds = signal<Set<string>>(new Set());
  protected readonly allowMemberInvite = signal(true);
  protected readonly inviteLinksEnabled = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly selectedCount = computed(() => this.selectedIds().size);

  open(): void {
    this.title.set('');
    this.selectedIds.set(new Set());
    this.allowMemberInvite.set(true);
    this.inviteLinksEnabled.set(true);
    this.error.set('');
    if (this.social.friends().length === 0) {
      void this.social.loadAll();
    }
    this.dialogEl()?.nativeElement.showModal();
  }

  protected toggleFriend(userId: string): void {
    this.selectedIds.update((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  }

  protected submit(event: SubmitEvent, dialog: HTMLDialogElement): void {
    event.preventDefault();
    const title = this.title().trim();
    if (!title || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    void (async () => {
      try {
        const conv = await this.chat.createGroup({
          title,
          memberIds: [...this.selectedIds()],
          allowMemberInvite: this.allowMemberInvite(),
          inviteLinksEnabled: this.inviteLinksEnabled(),
        });
        dialog.close();
        this.created.emit(conv);
      } catch (err: unknown) {
        this.error.set(accountError(err, 'Could not create group.'));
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
