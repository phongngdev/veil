import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { accountError } from '../account/account-api';
import { UserAvatar } from '../core/user-avatar';
import { WsClient } from '../core/ws-client';
import { SocialStore } from '../social/social-store';
import { ChatMessageItem, ChatStore } from './chat-store';

@Component({
  imports: [DatePipe, RouterLink, UserAvatar],
  host: {
    '(window:click)': 'closeContextMenu()',
    '(window:keydown.escape)': 'closeContextMenu()',
    '(window:resize)': 'closeContextMenu()',
  },
  template: `
    <div class="flex h-full min-h-0 flex-1 overflow-hidden">
      <aside
        aria-label="Conversations"
        [class]="
          'flex w-full shrink-0 flex-col border-r border-outline-variant/60 bg-surface-low md:w-80 lg:w-96 ' +
          (activeConv() ? 'hidden md:flex' : 'flex')
        "
      >
        <div
          class="flex items-center justify-between gap-2 border-b border-outline-variant/50 px-4 py-3.5"
        >
          <h1 class="text-xl font-bold tracking-tight">Chats</h1>
          <a
            routerLink="/friends"
            class="m3-btn-tonal no-underline"
            aria-label="Start a chat from friends"
          >
            <span class="material-symbols-rounded" aria-hidden="true">person_add</span>
            Friends
          </a>
        </div>

        <div class="px-3 py-2.5">
          <label for="chat-filter" class="sr-only">Filter conversations</label>
          <input
            id="chat-filter"
            type="search"
            class="m3-input bg-surface-container"
            placeholder="Filter conversations…"
            [value]="filter()"
            (input)="filter.set($any($event.target).value)"
          />
        </div>

        <div class="flex-1 overflow-y-auto px-2 pb-4">
          @for (conv of filteredConversations(); track conv.id) {
            <a
              [routerLink]="['/chats', conv.id]"
              (contextmenu)="
                openContextMenu($event, conv.peer.id, conv.peer.displayName, conv.canSend)
              "
              [class]="
                'mb-1 flex items-center gap-3 rounded-2xl px-3 py-2.5 no-underline transition ' +
                (conv.id === chat.activeConversationId()
                  ? 'bg-secondary-container text-on-secondary-container'
                  : 'text-on-surface hover:bg-on-surface/5')
              "
            >
              <app-user-avatar
                [userId]="conv.peer.id"
                [name]="conv.peer.displayName"
                [hasAvatar]="conv.peer.hasAvatar"
                [showPresence]="conv.canSend"
                [online]="conv.peer.online"
                [presenceStatus]="conv.peer.presenceStatus ?? null"
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline justify-between gap-2">
                  <span class="truncate text-sm font-semibold">{{ conv.peer.displayName }}</span>
                  @if (conv.lastMessage; as last) {
                    <span class="shrink-0 text-[11px] text-on-surface-variant">
                      {{ last.createdAt | date: 'shortTime' }}
                    </span>
                  }
                </div>
                <div class="mt-0.5 flex items-center justify-between gap-2">
                  <span class="truncate text-xs text-on-surface-variant">
                    @if (conv.lastMessage; as last) {
                      {{ last.senderId === chat.myUserId() ? 'You: ' : '' }}{{ last.body }}
                    } @else {
                      No messages yet
                    }
                  </span>
                  @if (conv.unreadCount > 0) {
                    <span
                      class="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-on-primary"
                    >
                      {{ conv.unreadCount }}
                    </span>
                  }
                </div>
              </div>
            </a>
          } @empty {
            <div class="px-4 py-10 text-center text-sm text-on-surface-variant">
              @if (chat.loadingConversations()) {
                Loading conversations…
              } @else {
                No conversations yet. Pick a friend to start messaging.
              }
            </div>
          }
        </div>
      </aside>

      <section
        aria-label="Active conversation"
        [class]="
          'flex min-w-0 flex-1 flex-col bg-surface ' + (activeConv() ? 'flex' : 'hidden md:flex')
        "
      >
        @if (activeConv(); as conv) {
          <header
            class="flex items-center justify-between gap-3 border-b border-outline-variant/60 bg-surface-lowest px-4 py-3"
            (contextmenu)="
              openContextMenu($event, conv.peer.id, conv.peer.displayName, conv.canSend)
            "
          >
            <div class="flex min-w-0 items-center gap-3">
              <a
                routerLink="/chats"
                class="m3-icon-btn no-underline md:hidden"
                aria-label="Back to conversations"
              >
                <span class="material-symbols-rounded" aria-hidden="true">arrow_back</span>
              </a>
              <app-user-avatar
                [userId]="conv.peer.id"
                [name]="conv.peer.displayName"
                [hasAvatar]="conv.peer.hasAvatar"
                [showPresence]="conv.canSend"
                [online]="conv.peer.online"
                [presenceStatus]="conv.peer.presenceStatus ?? null"
              />
              <div class="min-w-0">
                <h2 class="truncate text-base font-semibold">{{ conv.peer.displayName }}</h2>
                <p class="truncate text-xs text-on-surface-variant">
                  &#64;{{ conv.peer.username }} ·
                  @if (!conv.canSend) {
                    Read-only
                  } @else if (chat.activePeerTyping()) {
                    Typing…
                  } @else {
                    {{ peerStatusLabel(conv.peer.presenceStatus, conv.peer.online) }}
                  }
                </p>
              </div>
            </div>
          </header>

          @if (ws.state() === 'reconnecting' || ws.state() === 'connecting') {
            <p
              role="status"
              class="bg-secondary-container px-4 py-1.5 text-center text-xs text-on-secondary-container"
            >
              {{
                ws.state() === 'reconnecting'
                  ? 'Reconnecting to Veil… messages will sync automatically.'
                  : 'Connecting…'
              }}
            </p>
          }

          @if (chat.error() || actionError()) {
            <p role="alert" class="m3-error-banner mx-4 mt-3">
              {{ actionError() || chat.error() }}
            </p>
          }

          <div #scroller class="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-4">
            @if (chat.activeHasMore()) {
              <button
                type="button"
                class="m3-btn-text self-center"
                [disabled]="chat.loadingMessages()"
                (click)="chat.loadOlderMessages(conv.id)"
              >
                Load older messages
              </button>
            }

            @for (msg of chat.activeMessages(); track msg.clientMessageId) {
              @let mine = isMine(msg);
              <div [class]="'flex flex-col ' + (mine ? 'items-end' : 'items-start')">
                <div
                  [class]="
                    'max-w-[min(34rem,82%)] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words ' +
                    (mine
                      ? 'rounded-br-sm bg-primary text-on-primary'
                      : 'rounded-bl-sm bg-surface-container text-on-surface')
                  "
                >
                  {{ msg.body }}
                </div>
                <div class="mt-1 flex items-center gap-2 px-1 text-[11px] text-on-surface-variant">
                  <span>{{ msg.createdAt | date: 'shortTime' }}</span>
                  @if (mine) {
                    @switch (msg.status) {
                      @case ('sending') {
                        <span>Sending…</span>
                      }
                      @case ('failed') {
                        <span class="text-error">Failed</span>
                        <button
                          type="button"
                          class="cursor-pointer bg-transparent p-0 text-[11px] font-semibold text-primary underline"
                          (click)="chat.retryMessage(conv.id, msg.clientMessageId)"
                        >
                          Retry
                        </button>
                      }
                      @default {
                        <span>{{
                          receiptLabel(msg, conv.peerLastDeliveredSeq, conv.peerLastReadSeq)
                        }}</span>
                      }
                    }
                  }
                </div>
              </div>
            } @empty {
              <p class="m-auto text-sm text-on-surface-variant">
                @if (chat.loadingMessages()) {
                  Loading messages…
                } @else {
                  Say hello to {{ conv.peer.displayName }}.
                }
              </p>
            }
          </div>

          <footer class="border-t border-outline-variant/60 bg-surface-lowest px-4 py-3">
            @if (conv.canSend) {
              <form class="flex items-end gap-2" (submit)="send($event, conv.id)">
                <label for="message-composer" class="sr-only">Message</label>
                <textarea
                  id="message-composer"
                  rows="1"
                  maxlength="4000"
                  class="m3-input max-h-36 min-h-11 flex-1 resize-none"
                  placeholder="Write a message…"
                  [value]="draft()"
                  (input)="onDraftInput($event, conv.id)"
                  (keydown)="onKeydown($event, conv.id)"
                ></textarea>
                <button
                  type="submit"
                  class="m3-btn-filled shrink-0"
                  [disabled]="!draft().trim()"
                  aria-label="Send message"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">send</span>
                  Send
                </button>
              </form>
            } @else {
              <p
                role="status"
                class="rounded-xl bg-surface-container px-4 py-3 text-center text-sm text-on-surface-variant"
              >
                This conversation is read-only because you are not currently friends.
              </p>
            }
          </footer>
        } @else {
          <div class="m-auto flex max-w-sm flex-col items-center gap-3 px-6 text-center">
            <span
              class="material-symbols-rounded text-4xl text-primary"
              style="font-size: 48px"
              aria-hidden="true"
              >forum</span
            >
            <h2 class="text-lg font-semibold">Select a conversation</h2>
            <p class="text-sm text-on-surface-variant">
              Choose an existing thread on the left or open Friends to start a new direct chat.
            </p>
            <a routerLink="/friends" class="m3-btn-tonal no-underline">Go to Friends</a>
          </div>
        }
      </section>

      @if (contextMenu(); as menu) {
        <div
          role="menu"
          [attr.aria-label]="'Actions for ' + menu.name"
          class="fixed z-50 flex min-w-44 flex-col gap-0.5 rounded-2xl border border-outline-variant/60 bg-surface-high p-1.5 shadow-lg"
          [style.left.px]="menu.x"
          [style.top.px]="menu.y"
          (click)="$event.stopPropagation()"
        >
          @if (menu.canSend) {
            <button
              type="button"
              role="menuitem"
              class="flex w-full cursor-pointer items-center gap-2.5 rounded-xl bg-transparent px-3 py-2 text-left text-sm font-medium text-on-surface transition hover:bg-on-surface/10"
              [disabled]="busy()"
              (click)="triggerContextAction('remove', menu, actionDialog)"
            >
              <span class="material-symbols-rounded" aria-hidden="true">person_remove</span>
              Unfriend
            </button>
          }
          <button
            type="button"
            role="menuitem"
            class="flex w-full cursor-pointer items-center gap-2.5 rounded-xl bg-transparent px-3 py-2 text-left text-sm font-medium text-error transition hover:bg-error/10"
            [disabled]="busy()"
            (click)="triggerContextAction('block', menu, actionDialog)"
          >
            <span class="material-symbols-rounded" aria-hidden="true">block</span>
            Block
          </button>
        </div>
      }

      <dialog
        #actionDialog
        closedby="any"
        aria-labelledby="chat-action-title"
        aria-describedby="chat-action-desc"
        class="m3-dialog"
        (click)="onDialogBackdropClick($event, actionDialog)"
      >
        <h2 id="chat-action-title" class="text-lg font-semibold">
          {{ pendingAction()?.kind === 'block' ? 'Block user?' : 'Remove friend?' }}
        </h2>
        <p id="chat-action-desc" class="my-3 text-sm text-on-surface-variant">
          @if (pendingAction()?.kind === 'block') {
            Blocking {{ pendingAction()?.name }} removes your friendship and locks this chat to
            read-only history.
          } @else {
            Removing {{ pendingAction()?.name }} disables sending new messages in this chat.
          }
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="m3-btn-text" (click)="actionDialog.close()">Cancel</button>
          <button
            type="button"
            class="m3-btn-danger"
            [disabled]="busy()"
            (click)="confirmAction(actionDialog)"
          >
            {{ pendingAction()?.kind === 'block' ? 'Block' : 'Remove' }}
          </button>
        </div>
      </dialog>
    </div>
  `,
})
export class ChatsPage {
  protected readonly chat = inject(ChatStore);
  protected readonly ws = inject(WsClient);
  private readonly social = inject(SocialStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly scroller = viewChild<ElementRef<HTMLDivElement>>('scroller');

  protected readonly filter = signal('');
  protected readonly draft = signal('');
  protected readonly busy = signal(false);
  protected readonly actionError = signal('');
  protected readonly contextMenu = signal<{
    x: number;
    y: number;
    userId: string;
    name: string;
    canSend: boolean;
  } | null>(null);
  protected readonly pendingAction = signal<{
    kind: 'remove' | 'block';
    userId: string;
    name: string;
  } | null>(null);

  protected readonly activeConv = this.chat.activeConversation;
  protected readonly filteredConversations = computed(() => {
    const q = this.filter().trim().toLowerCase();
    const list = this.chat.conversations();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.peer.displayName.toLowerCase().includes(q) || c.peer.username.toLowerCase().includes(q),
    );
  });

  private lastRenderedCount = 0;

  constructor() {
    const sub = this.route.paramMap.subscribe((params) => {
      const id = params.get('conversationId');
      void this.chat.selectConversation(id);
    });
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      void this.chat.selectConversation(null);
    });

    effect(() => {
      const messages = this.chat.activeMessages();
      const count = messages.length;
      if (count !== this.lastRenderedCount) {
        this.lastRenderedCount = count;
        queueMicrotask(() => this.scrollToBottom());
      }
    });
  }

  protected peerStatusLabel(status: string | undefined, online: boolean): string {
    const resolved = status ?? (online ? 'online' : 'offline');
    if (resolved === 'away') return 'Away';
    return resolved === 'online' ? 'Online' : 'Offline';
  }

  protected isMine(msg: ChatMessageItem): boolean {
    const me = this.chat.myUserId();
    return msg.senderId === me || msg.senderId === 'me';
  }

  protected receiptLabel(msg: ChatMessageItem, deliveredSeq: number, readSeq: number): string {
    if (msg.seq === null) return 'Sent';
    if (readSeq > 0 && msg.seq <= readSeq) return 'Read';
    if (deliveredSeq > 0 && msg.seq <= deliveredSeq) return 'Delivered';
    return 'Sent';
  }

  protected onDraftInput(event: Event, conversationId: string): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.draft.set(value);
    if (value.trim()) {
      this.chat.notifyTyping(conversationId);
    }
  }

  protected onKeydown(event: KeyboardEvent, conversationId: string): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.submitDraft(conversationId);
    }
  }

  protected send(event: SubmitEvent, conversationId: string): void {
    event.preventDefault();
    this.submitDraft(conversationId);
  }

  private submitDraft(conversationId: string): void {
    const text = this.draft();
    if (!text.trim()) return;
    this.draft.set('');
    this.chat.sendMessage(conversationId, text);
    queueMicrotask(() => this.scrollToBottom(true));
  }

  private scrollToBottom(force = false): void {
    const el = this.scroller()?.nativeElement;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
    if (force || nearBottom || el.scrollTop === 0) {
      el.scrollTop = el.scrollHeight;
    }
  }

  protected openContextMenu(
    event: MouseEvent,
    userId: string,
    name: string,
    canSend: boolean,
  ): void {
    event.preventDefault();
    const x =
      typeof window !== 'undefined'
        ? Math.min(event.clientX, Math.max(8, window.innerWidth - 196))
        : event.clientX;
    const y =
      typeof window !== 'undefined'
        ? Math.min(event.clientY, Math.max(8, window.innerHeight - 120))
        : event.clientY;
    this.contextMenu.set({ x, y, userId, name, canSend });
  }

  protected closeContextMenu(): void {
    if (this.contextMenu() !== null) {
      this.contextMenu.set(null);
    }
  }

  protected triggerContextAction(
    kind: 'remove' | 'block',
    menu: { userId: string; name: string },
    dialog: HTMLDialogElement,
  ): void {
    this.contextMenu.set(null);
    this.ask(kind, menu.userId, menu.name, dialog);
  }

  protected ask(
    kind: 'remove' | 'block',
    userId: string,
    name: string,
    dialog: HTMLDialogElement,
  ): void {
    this.pendingAction.set({ kind, userId, name });
    dialog.showModal();
  }

  protected confirmAction(dialog: HTMLDialogElement): void {
    const action = this.pendingAction();
    dialog.close();
    if (!action || this.busy()) return;
    this.busy.set(true);
    this.actionError.set('');
    void (async () => {
      try {
        if (action.kind === 'block') {
          await this.social.blockUser(action.userId);
        } else {
          await this.social.removeFriend(action.userId);
        }
        await this.chat.loadConversations();
      } catch (err: unknown) {
        this.actionError.set(accountError(err, 'Could not update relationship.'));
        if (err instanceof Error && err.message.includes('404')) {
          await this.router.navigate(['/chats']);
        }
      } finally {
        this.busy.set(false);
      }
    })();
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
}
