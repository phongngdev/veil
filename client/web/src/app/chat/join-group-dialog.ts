import { DatePipe } from '@angular/common';
import { Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { accountError } from '../account/account-api';
import { I18nService } from '../core/i18n/i18n';
import { ChatApi, ConversationView, InvitePreviewView } from './chat-api';
import { ChatStore } from './chat-store';

@Component({
  selector: 'app-join-group-dialog',
  imports: [DatePipe],
  template: `
    <dialog
      #dialogEl
      closedby="any"
      aria-labelledby="join-group-title"
      class="m3-dialog w-[min(28rem,calc(100%-2rem))]"
      (click)="onBackdropClick($event, dialogEl)"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 id="join-group-title" class="text-lg font-semibold">{{ i18n.t('group.joinTitle') }}</h2>
        <button
          type="button"
          class="m3-icon-btn"
          [attr.aria-label]="i18n.t('group.closeJoin')"
          (click)="dialogEl.close()"
        >
          <span class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
      </div>

      @if (error()) {
        <p role="alert" class="m3-error-banner mt-3">{{ error() }}</p>
      }

      <form class="mt-4 flex flex-col gap-3" (submit)="lookup($event)">
        <div>
          <label for="invite-code-input" class="mb-1.5 block text-sm font-medium">
            {{ i18n.t('group.inviteInputLabel') }}
          </label>
          <div class="flex gap-2">
            <input
              id="invite-code-input"
              type="text"
              autofocus
              class="m3-input flex-1"
              [placeholder]="i18n.t('group.invitePlaceholder')"
              [value]="rawInput()"
              (input)="onInput($any($event.target).value)"
            />
            <button
              type="submit"
              class="m3-btn-tonal shrink-0"
              [disabled]="busy() || !extractedCode()"
            >
              {{ busy() && !preview() ? i18n.t('group.checking') : i18n.t('group.preview') }}
            </button>
          </div>
        </div>
      </form>

      @if (preview(); as info) {
        <div class="mt-4 rounded-2xl border border-outline-variant/60 bg-surface-low p-4">
          <div class="flex items-center gap-3">
            <div
              class="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container"
              aria-hidden="true"
            >
              <span class="material-symbols-rounded">groups</span>
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-base font-semibold">{{ info.title }}</p>
              <p class="text-xs text-on-surface-variant">
                {{
                  info.memberCount === 1
                    ? i18n.t('group.memberOne')
                    : i18n.t('group.memberMany', { count: info.memberCount })
                }}
                ·
                {{ i18n.t('group.expires', { date: (info.expiresAt | date: 'mediumDate') ?? '' }) }}
              </p>
            </div>
          </div>

          <div class="mt-4 flex justify-end gap-2">
            <button type="button" class="m3-btn-text" (click)="dialogEl.close()">
              {{ i18n.t('common.cancel') }}
            </button>
            <button
              type="button"
              class="m3-btn-filled"
              [disabled]="busy()"
              (click)="join(info.code, dialogEl)"
            >
              @if (busy()) {
                {{ i18n.t('group.joining') }}
              } @else if (info.alreadyMember) {
                {{ i18n.t('group.openGroup') }}
              } @else {
                {{ i18n.t('group.joinGroup') }}
              }
            </button>
          </div>
        </div>
      } @else {
        <div class="mt-5 flex justify-end">
          <button type="button" class="m3-btn-text" (click)="dialogEl.close()">
            {{ i18n.t('common.cancel') }}
          </button>
        </div>
      }
    </dialog>
  `,
})
export class JoinGroupDialog {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(ChatApi);
  private readonly chat = inject(ChatStore);

  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');
  readonly joined = output<ConversationView>();

  protected readonly rawInput = signal('');
  protected readonly preview = signal<InvitePreviewView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  open(): void {
    this.rawInput.set('');
    this.preview.set(null);
    this.error.set('');
    this.dialogEl()?.nativeElement.showModal();
  }

  protected onInput(value: string): void {
    this.rawInput.set(value);
    this.preview.set(null);
    this.error.set('');
  }

  protected extractedCode(): string {
    const trimmed = this.rawInput().trim();
    if (!trimmed) return '';
    const match = trimmed.match(/\/invite\/([A-Za-z0-9_-]+)/);
    if (match) return match[1];
    return trimmed.replace(/^\/+|\/+$/g, '');
  }

  protected lookup(event: SubmitEvent): void {
    event.preventDefault();
    const code = this.extractedCode();
    if (!code || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.preview.set(null);
    void (async () => {
      try {
        const info = await this.api.previewInvite(code);
        this.preview.set(info);
      } catch (err: unknown) {
        this.error.set(accountError(err, 'Invite link is invalid or has expired.'));
      } finally {
        this.busy.set(false);
      }
    })();
  }

  protected join(code: string, dialog: HTMLDialogElement): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    void (async () => {
      try {
        const conv = await this.api.joinInvite(code);
        await this.chat.loadConversations();
        dialog.close();
        this.joined.emit(conv);
      } catch (err: unknown) {
        this.error.set(accountError(err, 'Could not join group.'));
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
