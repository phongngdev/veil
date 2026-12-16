import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { accountError } from '../account/account-api';
import { ChatApi, InvitePreviewView } from './chat-api';
import { ChatStore } from './chat-store';

@Component({
  imports: [DatePipe, RouterLink],
  template: `
    <div class="flex flex-1 items-center justify-center p-6">
      <div class="m3-card w-full max-w-md">
        @if (loading()) {
          <p class="text-center text-sm text-on-surface-variant">Checking invite link…</p>
        } @else if (error()) {
          <div class="flex flex-col items-center gap-3 text-center">
            <span
              class="material-symbols-rounded text-error"
              style="font-size: 40px"
              aria-hidden="true"
            >
              link_off
            </span>
            <h1 class="text-lg font-semibold">Invite unavailable</h1>
            <p role="alert" class="text-sm text-on-surface-variant">{{ error() }}</p>
            <a routerLink="/chats" class="m3-btn-tonal mt-2 no-underline">Back to Chats</a>
          </div>
        } @else if (preview(); as info) {
          <div class="flex flex-col items-center gap-3 text-center">
            <span
              class="material-symbols-rounded text-primary"
              style="font-size: 44px"
              aria-hidden="true"
            >
              groups
            </span>
            <h1 class="text-xl font-bold">{{ info.title }}</h1>
            <p class="text-sm text-on-surface-variant">
              {{ info.memberCount }} {{ info.memberCount === 1 ? 'member' : 'members' }} · Expires
              {{ info.expiresAt | date: 'medium' }}
            </p>
            <div class="mt-3 flex w-full flex-col gap-2">
              <button
                type="button"
                class="m3-btn-filled w-full"
                [disabled]="joining()"
                (click)="join(info.code)"
              >
                @if (joining()) {
                  Joining…
                } @else if (info.alreadyMember) {
                  Open group chat
                } @else {
                  Join group
                }
              </button>
              <a routerLink="/chats" class="m3-btn-text no-underline">Cancel</a>
            </div>
          </div>
        }
      </div>
    </div>
  `,
})
export class InviteJoinPage {
  private readonly api = inject(ChatApi);
  private readonly chat = inject(ChatStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly loading = signal(true);
  protected readonly joining = signal(false);
  protected readonly preview = signal<InvitePreviewView | null>(null);
  protected readonly error = signal('');

  constructor() {
    const sub = this.route.paramMap.subscribe((params) => {
      const code = params.get('code');
      if (code) {
        void this.load(code);
      } else {
        this.loading.set(false);
        this.error.set('Invalid invite link.');
      }
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  protected async join(code: string): Promise<void> {
    if (this.joining()) return;
    this.joining.set(true);
    try {
      const conv = await this.api.joinInvite(code);
      await this.chat.loadConversations();
      await this.router.navigate(['/groups', conv.id]);
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not join this group.'));
    } finally {
      this.joining.set(false);
    }
  }

  private async load(code: string): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    this.preview.set(null);
    try {
      const info = await this.api.previewInvite(code);
      this.preview.set(info);
    } catch (err: unknown) {
      this.error.set(accountError(err, 'This invite link is invalid or has expired.'));
    } finally {
      this.loading.set(false);
    }
  }
}
