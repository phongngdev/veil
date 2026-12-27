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
import { CallStore } from '../call/call-store';
import { AiApi, AiStatusView, SummaryView, TranslationView } from '../core/ai-api';
import { AttachmentCache } from '../core/attachment-cache';
import { I18nService } from '../core/i18n/i18n';
import { UserAvatar } from '../core/user-avatar';
import { WsClient } from '../core/ws-client';
import { SocialStore } from '../social/social-store';
import { AiAssistantDialog } from './ai-assistant-dialog';
import { AttachmentView, ChatApi, ConversationView, ReplyPreviewView } from './chat-api';
import { ChatMessageItem, ChatStore } from './chat-store';
import { CreateGroupDialog } from './create-group-dialog';
import { EmojiPicker } from './emoji-picker';
import { GroupDetailsDialog } from './group-details-dialog';
import { JoinGroupDialog } from './join-group-dialog';
import { formatStickerToken, parseStickerToken, StickerItem } from './sticker-data';

@Component({
  imports: [
    DatePipe,
    RouterLink,
    UserAvatar,
    CreateGroupDialog,
    EmojiPicker,
    GroupDetailsDialog,
    JoinGroupDialog,
    AiAssistantDialog,
  ],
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
          <h1 class="text-xl font-bold tracking-tight">
            {{ mode() === 'group' ? i18n.t('chat.groupsTitle') : i18n.t('chat.chatsTitle') }}
          </h1>
          @if (mode() === 'group') {
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="m3-btn-tonal"
                [attr.aria-label]="i18n.t('chat.joinGroupButton')"
                (click)="joinGroupDialog()?.open()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">link</span>
                {{ i18n.t('chat.join') }}
              </button>
              <button
                type="button"
                class="m3-btn-filled"
                [attr.aria-label]="i18n.t('chat.newGroupButton')"
                (click)="createGroupDialog()?.open()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">group_add</span>
                {{ i18n.t('chat.newGroup') }}
              </button>
            </div>
          } @else {
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="m3-icon-btn"
                [attr.aria-label]="i18n.t('ai.assistantOpen')"
                [title]="i18n.t('ai.assistantOpen')"
                (click)="aiAssistantDialog()?.open()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">auto_awesome</span>
              </button>
              <a
                routerLink="/friends"
                class="m3-btn-tonal no-underline"
                [attr.aria-label]="i18n.t('chat.goToFriends')"
              >
                <span class="material-symbols-rounded" aria-hidden="true">person_add</span>
                {{ i18n.t('nav.friends') }}
              </a>
            </div>
          }
        </div>

        <div class="px-3 py-2.5">
          <label for="chat-filter" class="sr-only">
            {{ mode() === 'group' ? i18n.t('chat.filterGroups') : i18n.t('chat.filterChats') }}
          </label>
          <input
            id="chat-filter"
            type="search"
            class="m3-input bg-surface-container"
            [placeholder]="
              mode() === 'group' ? i18n.t('chat.filterGroups') : i18n.t('chat.filterChats')
            "
            [value]="filter()"
            (input)="filter.set($any($event.target).value)"
          />
        </div>

        <div class="flex-1 overflow-y-auto px-2 pb-4">
          @for (conv of filteredConversations(); track conv.id) {
            <a
              [routerLink]="[basePath(), conv.id]"
              (contextmenu)="onConversationContextMenu($event, conv)"
              [class]="
                'mb-1 flex items-center gap-3 rounded-2xl px-3 py-2.5 no-underline transition ' +
                (conv.id === chat.activeConversationId()
                  ? 'bg-secondary-container text-on-secondary-container'
                  : 'text-on-surface hover:bg-on-surface/5')
              "
            >
              @if (conv.kind === 'direct' && conv.peer) {
                <app-user-avatar
                  [userId]="conv.peer.id"
                  [name]="conv.peer.displayName"
                  [hasAvatar]="conv.peer.hasAvatar"
                  [showPresence]="conv.canSend"
                  [online]="conv.peer.online"
                  [presenceStatus]="conv.peer.presenceStatus ?? null"
                />
              } @else {
                <div
                  class="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container"
                  aria-hidden="true"
                >
                  <span class="material-symbols-rounded">groups</span>
                </div>
              }
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline justify-between gap-2">
                  <span class="flex min-w-0 items-center gap-1">
                    <span class="truncate text-sm font-semibold">{{
                      conversationTitle(conv)
                    }}</span>
                    @if (conv.muted) {
                      <span
                        class="material-symbols-rounded shrink-0 text-on-surface-variant"
                        style="font-size: 14px"
                        [attr.aria-label]="i18n.t('chat.mutedBadge')"
                      >
                        notifications_off
                      </span>
                    }
                  </span>
                  @if (conv.lastMessage; as last) {
                    <span class="shrink-0 text-[11px] text-on-surface-variant">
                      {{ last.createdAt | date: 'shortTime' }}
                    </span>
                  }
                </div>
                <div class="mt-0.5 flex items-center justify-between gap-2">
                  <span class="truncate text-xs text-on-surface-variant">
                    {{ lastMessagePreview(conv) }}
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
                {{ i18n.t('chat.loading') }}
              } @else if (mode() === 'group') {
                {{ i18n.t('chat.noGroups') }}
              } @else {
                {{ i18n.t('chat.noChats') }}
              }
            </div>
          }
        </div>
      </aside>

      <section
        aria-label="Active conversation"
        [class]="
          'relative flex min-w-0 flex-1 flex-col bg-surface ' +
          (activeConv() ? 'flex' : 'hidden md:flex')
        "
        (dragover)="onDragOver($event)"
        (dragleave)="onDragLeave($event)"
        (drop)="onDrop($event)"
      >
        @if (activeConv(); as conv) {
          <header
            class="flex items-center justify-between gap-3 border-b border-outline-variant/60 bg-surface-lowest px-4 py-3"
            (contextmenu)="onConversationContextMenu($event, conv)"
          >
            <div class="flex min-w-0 items-center gap-3">
              <a
                [routerLink]="basePath()"
                class="m3-icon-btn no-underline md:hidden"
                aria-label="Back to list"
              >
                <span class="material-symbols-rounded" aria-hidden="true">arrow_back</span>
              </a>
              @if (conv.kind === 'direct' && conv.peer) {
                <a
                  [routerLink]="['/users', conv.peer.username]"
                  class="flex min-w-0 items-center gap-3 text-on-surface no-underline hover:opacity-85"
                >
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
                        {{ i18n.t('chat.readOnly') }}
                      } @else if (chat.activePeerTyping()) {
                        <span class="inline-flex items-center gap-1.5 text-primary">
                          <span>{{ i18n.t('chat.typing') }}</span>
                          <span class="veil-typing-dots" aria-hidden="true">
                            <span></span>
                            <span></span>
                            <span></span>
                          </span>
                        </span>
                      } @else {
                        {{ peerStatusLabel(conv.peer.presenceStatus, conv.peer.online) }}
                      }
                    </p>
                  </div>
                </a>
              } @else {
                <div
                  class="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container"
                  aria-hidden="true"
                >
                  <span class="material-symbols-rounded">groups</span>
                </div>
                <div class="min-w-0">
                  <h2 class="truncate text-base font-semibold">{{ conv.title || 'Group' }}</h2>
                  <p class="truncate text-xs text-on-surface-variant">
                    {{
                      i18n.t('chat.membersCount', {
                        count: conv.memberCount ?? chat.activeGroupMembers().length,
                      })
                    }}
                    ·
                    @if (conv.dissolvedAt) {
                      {{ i18n.t('chat.dissolvedBadge') }}
                    } @else if (groupTypingLabel(); as typingText) {
                      {{ typingText }}
                    } @else {
                      {{ roleLabel(conv.myRole) }}
                    }
                  </p>
                </div>
              }
            </div>

            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                class="m3-icon-btn"
                [attr.aria-label]="i18n.t('ai.summarize')"
                [title]="summarizeTooltip(conv)"
                [disabled]="!canSummarize(conv) || summaryBusy()"
                (click)="summarizeConversation(conv)"
              >
                <span class="material-symbols-rounded" aria-hidden="true">summarize</span>
              </button>
              <button
                type="button"
                class="m3-icon-btn"
                [attr.aria-label]="
                  conv.muted ? i18n.t('chat.unmuteConversation') : i18n.t('chat.muteConversation')
                "
                [attr.aria-pressed]="conv.muted"
                (click)="chat.toggleConversationMute(conv.id)"
              >
                <span class="material-symbols-rounded" aria-hidden="true">
                  {{ conv.muted ? 'notifications_off' : 'notifications' }}
                </span>
              </button>
              @if (conv.kind === 'group') {
                <button
                  type="button"
                  class="m3-btn-tonal shrink-0"
                  (click)="groupDetailsDialog()?.open()"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">info</span>
                  {{ i18n.t('chat.groupInfo') }}
                </button>
              } @else if (conv.kind === 'direct' && conv.canSend) {
                <button
                  type="button"
                  class="m3-icon-btn"
                  [class.text-primary]="conv.e2eeEnabled"
                  [attr.aria-label]="i18n.t('chat.e2eeTitle')"
                  [attr.aria-pressed]="!!conv.e2eeEnabled"
                  (click)="openE2eeDialog(conv, e2eeDialog)"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">
                    {{ conv.e2eeEnabled ? 'lock' : 'lock_open' }}
                  </span>
                </button>
                <button
                  type="button"
                  class="m3-icon-btn"
                  [attr.aria-label]="i18n.t('chat.voiceCall')"
                  [disabled]="callStore.inCall()"
                  (click)="callStore.startCall(conv, 'audio')"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">call</span>
                </button>
                <button
                  type="button"
                  class="m3-icon-btn"
                  [attr.aria-label]="i18n.t('chat.videoCall')"
                  [disabled]="callStore.inCall()"
                  (click)="callStore.startCall(conv, 'video')"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">videocam</span>
                </button>
              }
            </div>
          </header>

          @if (ws.state() === 'reconnecting' || ws.state() === 'connecting') {
            <p
              role="status"
              class="bg-secondary-container px-4 py-1.5 text-center text-xs text-on-secondary-container"
            >
              {{
                ws.state() === 'reconnecting'
                  ? i18n.t('chat.reconnecting')
                  : i18n.t('chat.connecting')
              }}
            </p>
          }

          @if (chat.error() || actionError()) {
            <p role="alert" class="m3-error-banner mx-4 mt-3">
              {{ actionError() || chat.error() }}
            </p>
          }

          @if (summaryBusy()) {
            <div
              role="status"
              class="mx-4 mt-3 flex items-center gap-2 rounded-2xl border border-outline-variant/60 bg-surface-container px-4 py-2.5 text-xs text-on-surface-variant"
            >
              <span class="material-symbols-rounded text-primary" style="font-size: 16px" aria-hidden="true">
                auto_awesome
              </span>
              <span>{{ i18n.t('ai.summarizing') }}</span>
            </div>
          } @else if (activeSummary(); as sum) {
            <section
              aria-label="Conversation summary"
              class="mx-4 mt-3 rounded-2xl border border-primary/30 bg-secondary-container/60 px-4 py-3 text-sm text-on-surface"
            >
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h2 class="flex items-center gap-1.5 text-xs font-semibold text-primary">
                    <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true">
                      auto_awesome
                    </span>
                    {{ i18n.t('ai.summaryTitle') }}
                  </h2>
                  <p class="mt-0.5 text-[11px] text-on-surface-variant">
                    {{ i18n.t('ai.summaryMeta', { count: sum.messageCount, model: sum.model }) }}
                  </p>
                </div>
                <button
                  type="button"
                  class="m3-icon-btn size-7"
                  [attr.aria-label]="i18n.t('common.close')"
                  (click)="activeSummary.set(null)"
                >
                  <span class="material-symbols-rounded" style="font-size: 16px" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
              <p class="mt-2 whitespace-pre-wrap text-xs leading-relaxed">{{ sum.summary }}</p>
            </section>
          }

          @if (dragActive() && conv.canSend) {
            <div
              class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-primary/10 backdrop-blur-[1px]"
            >
              <div
                class="rounded-3xl border-2 border-dashed border-primary bg-surface-lowest px-8 py-6 text-center shadow-lg"
              >
                <span
                  class="material-symbols-rounded text-primary"
                  style="font-size: 36px"
                  aria-hidden="true"
                >
                  upload_file
                </span>
                <p class="mt-2 text-sm font-semibold">{{ i18n.t('chat.dropFiles') }}</p>
              </div>
            </div>
          }

          <div class="relative flex min-h-0 flex-1 flex-col">
            <div
              #scroller
              class="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-4"
              (scroll)="onScroll()"
            >
              @if (chat.activeHasMore()) {
                <button
                  type="button"
                  class="m3-btn-text self-center"
                  [disabled]="chat.loadingMessages()"
                  (click)="chat.loadOlderMessages(conv.id)"
                >
                  {{ i18n.t('chat.loadOlder') }}
                </button>
              }

              @let messages = chat.activeMessages();
              @for (msg of messages; track msg.clientMessageId; let idx = $index) {
                @if (msg.kind === 'call') {
                  <div class="my-1 flex justify-center">
                    <div
                      class="inline-flex items-center gap-2.5 rounded-2xl border border-outline-variant/60 bg-surface-container px-3.5 py-2 text-xs text-on-surface"
                    >
                      <span
                        [class]="
                          'material-symbols-rounded ' +
                          (msg.call?.status === 'missed' || msg.call?.status === 'failed'
                            ? 'text-error'
                            : 'text-primary')
                        "
                        style="font-size: 18px"
                        aria-hidden="true"
                      >
                        {{ callEventIcon(msg) }}
                      </span>
                      <div>
                        <span class="font-medium">{{ callEventLabel(msg) }}</span>
                        <span class="ml-2 text-on-surface-variant">
                          {{ msg.createdAt | date: 'shortTime' }}
                        </span>
                      </div>
                      @if (conv.canSend && conv.kind === 'direct') {
                        <button
                          type="button"
                          class="m3-icon-btn size-7"
                          [disabled]="callStore.inCall()"
                          [attr.aria-label]="
                            msg.call?.mediaType === 'video' ? 'Call back with video' : 'Call back'
                          "
                          (click)="callStore.startCall(conv, msg.call?.mediaType ?? 'audio')"
                        >
                          <span
                            class="material-symbols-rounded"
                            style="font-size: 16px"
                            aria-hidden="true"
                          >
                            {{ msg.call?.mediaType === 'video' ? 'videocam' : 'call' }}
                          </span>
                        </button>
                      }
                    </div>
                  </div>
                } @else {
                  @let mine = isMine(msg);
                  @let deleted = !!msg.deletedAt;
                  @let grouped = isGroupedWithPrevious(messages, idx);
                  <div
                    [attr.id]="'msg-' + msg.id"
                    [class]="
                      'veil-msg-in group flex rounded-2xl transition duration-300 ' +
                      (highlightedMessageId() === msg.id ? 'bg-primary/10 px-2 py-1 -mx-2 ' : '') +
                      (mine
                        ? 'flex-col items-end'
                        : conv.kind === 'group'
                          ? 'items-end gap-2'
                          : 'flex-col items-start')
                    "
                  >
                    @if (conv.kind === 'group' && !mine) {
                      @if (!grouped) {
                        <app-user-avatar
                          [userId]="msg.senderId"
                          [name]="msg.senderDisplayName || msg.senderUsername || 'Member'"
                          [hasAvatar]="senderHasAvatar(msg.senderId)"
                          size="sm"
                        />
                      } @else {
                        <div class="w-9 shrink-0" aria-hidden="true"></div>
                      }
                    }

                    <div
                      [class]="
                        'flex min-w-0 flex-1 flex-col ' + (mine ? 'items-end' : 'items-start')
                      "
                    >
                      @if (conv.kind === 'group' && !mine && !grouped) {
                        <span class="mb-0.5 px-1 text-[11px] font-medium text-on-surface-variant">
                          {{ msg.senderDisplayName || msg.senderUsername || 'Member' }}
                        </span>
                      }

                      <div
                        [class]="
                          'flex max-w-[min(34rem,85%)] items-end gap-1.5 ' +
                          (mine ? 'flex-row-reverse' : 'flex-row')
                        "
                      >
                        @if (editingMessageId() === msg.id) {
                          <form
                            class="flex min-w-60 flex-col gap-2 rounded-2xl border border-outline bg-surface-lowest p-3"
                            (submit)="saveEdit($event, conv.id, msg.id)"
                          >
                            <label [for]="'edit-msg-' + msg.id" class="sr-only">Edit message</label>
                            <textarea
                              [id]="'edit-msg-' + msg.id"
                              rows="2"
                              maxlength="4000"
                              class="m3-input resize-none"
                              [value]="editDraft()"
                              (input)="editDraft.set($any($event.target).value)"
                              (keydown.escape)="cancelEdit()"
                            ></textarea>
                            <div class="flex justify-end gap-1.5">
                              <button type="button" class="m3-btn-text" (click)="cancelEdit()">
                                Cancel
                              </button>
                              <button
                                type="submit"
                                class="m3-btn-filled"
                                [disabled]="busy() || !editDraft().trim()"
                              >
                                Save
                              </button>
                            </div>
                          </form>
                        } @else {
                          @let sticker =
                            !deleted && !msg.decryptionFailed && !msg.attachments?.length
                              ? stickerFor(msg.body)
                              : null;
                          <div
                            [class]="
                              sticker && !msg.replyTo
                                ? 'text-sm'
                                : 'rounded-2xl px-4 py-2.5 text-sm break-words ' +
                                  (deleted
                                    ? 'border border-outline-variant/60 bg-surface-low italic text-on-surface-variant'
                                    : mine
                                      ? 'rounded-br-sm bg-primary text-on-primary'
                                      : 'rounded-bl-sm bg-surface-container text-on-surface')
                            "
                          >
                            @if (deleted) {
                              <span>{{ i18n.t('chat.messageDeleted') }}</span>
                            } @else {
                              @if (msg.replyTo; as reply) {
                                <button
                                  type="button"
                                  [class]="
                                    'mb-1.5 flex w-full cursor-pointer flex-col rounded-lg border-l-2 px-2.5 py-1.5 text-left text-xs transition ' +
                                    (mine
                                      ? 'border-on-primary/60 bg-on-primary/12 text-on-primary hover:bg-on-primary/20'
                                      : 'border-primary/60 bg-surface-lowest/70 text-on-surface hover:bg-surface-lowest')
                                  "
                                  (click)="jumpToMessage(reply.id)"
                                >
                                  <span class="truncate font-semibold">
                                    {{
                                      reply.senderDisplayName || reply.senderUsername || 'Message'
                                    }}
                                  </span>
                                  <span class="truncate opacity-80">
                                    {{ replyPreviewText(reply) }}
                                  </span>
                                </button>
                              }
                              @if (msg.attachments && msg.attachments.length > 0) {
                                <div class="mb-1.5 flex flex-col gap-2">
                                  @for (att of msg.attachments; track att.id) {
                                    @if (att.image) {
                                      @let imgSrc = attachmentCache.imageUrl(att.id)();
                                      @if (imgSrc) {
                                        <button
                                          type="button"
                                          class="block cursor-pointer overflow-hidden rounded-xl border-0 bg-transparent p-0"
                                          [attr.aria-label]="'Preview image ' + att.filename"
                                          (click)="openLightbox(att, imgSrc, lightboxDialog)"
                                        >
                                          <img
                                            [src]="imgSrc"
                                            [alt]="att.filename"
                                            class="max-h-64 max-w-full rounded-xl object-contain"
                                          />
                                        </button>
                                      } @else {
                                        <div class="rounded-xl bg-on-surface/10 px-3 py-2 text-xs">
                                          Loading {{ att.filename }}…
                                        </div>
                                      }
                                    } @else {
                                      <div
                                        [class]="
                                          'flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs ' +
                                          (mine
                                            ? 'bg-on-primary/15 text-on-primary'
                                            : 'bg-surface-lowest text-on-surface')
                                        "
                                      >
                                        <div class="flex min-w-0 items-center gap-2">
                                          <span
                                            class="material-symbols-rounded shrink-0"
                                            aria-hidden="true"
                                          >
                                            description
                                          </span>
                                          <div class="min-w-0">
                                            <div class="truncate font-medium">
                                              {{ att.filename }}
                                            </div>
                                            <div class="opacity-80">
                                              {{ formatSize(att.sizeBytes) }}
                                            </div>
                                          </div>
                                        </div>
                                        <button
                                          type="button"
                                          class="m3-icon-btn shrink-0"
                                          [attr.aria-label]="'Download ' + att.filename"
                                          (click)="downloadAttachment(att)"
                                        >
                                          <span class="material-symbols-rounded" aria-hidden="true"
                                            >download</span
                                          >
                                        </button>
                                      </div>
                                    }
                                  }
                                </div>
                              }
                              @if (msg.decryptionFailed) {
                                <div class="flex items-center gap-1.5 italic opacity-75">
                                  <span
                                    class="material-symbols-rounded text-base"
                                    aria-hidden="true"
                                    >lock</span
                                  >
                                  <span>{{ i18n.t('chat.decryptionFailed') }}</span>
                                </div>
                              } @else if (sticker) {
                                <img
                                  [src]="sticker.assetPath"
                                  [alt]="sticker.label"
                                  [title]="sticker.label"
                                  class="size-36 select-none object-contain"
                                  loading="lazy"
                                />
                              } @else if (msg.body) {
                                <div class="whitespace-pre-wrap">{{ msg.body }}</div>
                              }
                            }
                          </div>

                          @if (!deleted && msg.status === 'sent') {
                            <div
                              class="relative flex items-center gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100"
                            >
                              @if (conv.canSend) {
                                <div class="relative">
                                  @if (reactingMessageId() === msg.id) {
                                    <div
                                      role="toolbar"
                                      [attr.aria-label]="i18n.t('chat.react')"
                                      [class]="
                                        'veil-pop absolute bottom-9 z-30 flex items-center gap-0.5 rounded-full border border-outline-variant/60 bg-surface-high px-1.5 py-1 shadow-lg ' +
                                        (mine ? 'right-0' : 'left-0')
                                      "
                                      (click)="$event.stopPropagation()"
                                    >
                                      @for (emoji of quickReactions; track emoji) {
                                        <button
                                          type="button"
                                          [class]="
                                            'flex size-8 cursor-pointer items-center justify-center rounded-full text-base transition hover:scale-110 hover:bg-on-surface/10 ' +
                                            (hasMyReaction(msg, emoji)
                                              ? 'bg-primary-container'
                                              : '')
                                          "
                                          (click)="reactToMessage(conv.id, msg.id, emoji)"
                                        >
                                          {{ emoji }}
                                        </button>
                                      }
                                    </div>
                                  }
                                  <button
                                    type="button"
                                    class="m3-icon-btn size-8"
                                    [attr.aria-label]="i18n.t('chat.react')"
                                    (click)="toggleReactionBar($event, msg.id)"
                                  >
                                    <span
                                      class="material-symbols-rounded"
                                      style="font-size: 18px"
                                      aria-hidden="true"
                                    >
                                      add_reaction
                                    </span>
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  class="m3-icon-btn size-8"
                                  [attr.aria-label]="i18n.t('chat.reply')"
                                  (click)="startReply(msg)"
                                >
                                  <span
                                    class="material-symbols-rounded"
                                    style="font-size: 18px"
                                    aria-hidden="true"
                                  >
                                    reply
                                  </span>
                                </button>
                              }
                              @if (canTranslateMessage(msg, conv)) {
                                <button
                                  type="button"
                                  class="m3-icon-btn size-8"
                                  [attr.aria-label]="i18n.t('ai.translate')"
                                  [title]="i18n.t('ai.translate')"
                                  [disabled]="translatingIds().has(msg.id)"
                                  (click)="translateMessage(conv.id, msg)"
                                >
                                  <span
                                    class="material-symbols-rounded"
                                    style="font-size: 18px"
                                    aria-hidden="true"
                                  >
                                    translate
                                  </span>
                                </button>
                              }
                              @if (canEditMessage(msg, conv)) {
                                <button
                                  type="button"
                                  class="m3-icon-btn size-8"
                                  [attr.aria-label]="i18n.t('chat.editMessage')"
                                  (click)="startEdit(msg)"
                                >
                                  <span
                                    class="material-symbols-rounded"
                                    style="font-size: 18px"
                                    aria-hidden="true"
                                  >
                                    edit
                                  </span>
                                </button>
                              }
                              @if (canDeleteMessage(msg, conv)) {
                                <button
                                  type="button"
                                  class="m3-icon-btn size-8 text-error"
                                  [attr.aria-label]="i18n.t('chat.deleteMessage')"
                                  (click)="askDeleteMessage(msg, deleteMsgDialog)"
                                >
                                  <span
                                    class="material-symbols-rounded"
                                    style="font-size: 18px"
                                    aria-hidden="true"
                                  >
                                    delete
                                  </span>
                                </button>
                              }
                            </div>
                          }
                        }
                      </div>

                      @if (translatingIds().has(msg.id)) {
                        <p class="mt-1 px-1 text-[11px] text-on-surface-variant">
                          {{ i18n.t('ai.translating') }}
                        </p>
                      } @else if (translations()[msg.id]; as tr) {
                        <div
                          class="mt-1 max-w-prose rounded-xl border border-primary/25 bg-surface-container px-3 py-2 text-xs text-on-surface"
                        >
                          <div class="mb-0.5 flex items-center justify-between gap-2 text-[10px] text-on-surface-variant">
                            <span>{{ i18n.t('ai.translatedTo', { lang: tr.targetLanguage }) }}</span>
                            <button
                              type="button"
                              class="cursor-pointer bg-transparent p-0 font-medium text-primary underline"
                              (click)="hideTranslation(msg.id)"
                            >
                              {{ i18n.t('ai.hideTranslation') }}
                            </button>
                          </div>
                          <p class="whitespace-pre-wrap break-words">{{ tr.translatedText }}</p>
                        </div>
                      }

                      @if (!deleted && msg.reactions && msg.reactions.length > 0) {
                        <div
                          [class]="
                            'mt-1 flex flex-wrap gap-1 ' + (mine ? 'justify-end' : 'justify-start')
                          "
                        >
                          @for (reaction of msg.reactions; track reaction.emoji) {
                            @let active = hasMyReaction(msg, reaction.emoji);
                            <button
                              type="button"
                              [disabled]="!conv.canSend"
                              [attr.aria-pressed]="active"
                              [class]="
                                'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition disabled:cursor-default ' +
                                (active
                                  ? 'border-primary/50 bg-primary-container text-on-primary-container'
                                  : 'border-outline-variant/70 bg-surface-low text-on-surface hover:bg-surface-container')
                              "
                              (click)="chat.toggleReaction(conv.id, msg.id, reaction.emoji)"
                            >
                              <span>{{ reaction.emoji }}</span>
                              <span>{{ reaction.userIds.length }}</span>
                            </button>
                          }
                        </div>
                      }

                      <div
                        class="mt-1 flex items-center gap-2 px-1 text-[11px] text-on-surface-variant"
                      >
                        <span>{{ msg.createdAt | date: 'shortTime' }}</span>
                        @if (msg.editedAt && !deleted) {
                          <span>{{ i18n.t('chat.edited') }}</span>
                        }
                        @if (mine) {
                          @switch (msg.status) {
                            @case ('sending') {
                              <span>{{ i18n.t('chat.sending') }}</span>
                            }
                            @case ('failed') {
                              <span class="text-error">{{ i18n.t('chat.failed') }}</span>
                              <button
                                type="button"
                                class="cursor-pointer bg-transparent p-0 text-[11px] font-semibold text-primary underline"
                                (click)="chat.retryMessage(conv.id, msg.clientMessageId)"
                              >
                                {{ i18n.t('common.retry') }}
                              </button>
                            }
                            @default {
                              @if (conv.kind === 'direct') {
                                <span>{{
                                  receiptLabel(msg, conv.peerLastDeliveredSeq, conv.peerLastReadSeq)
                                }}</span>
                              } @else if (groupSeenLabel(msg); as seenText) {
                                <span>{{ seenText }}</span>
                              }
                            }
                          }
                        }
                      </div>
                    </div>
                  </div>
                }
              } @empty {
                <p class="m-auto text-sm text-on-surface-variant">
                  @if (chat.loadingMessages()) {
                    {{ i18n.t('chat.loadingMessages') }}
                  } @else if (conv.kind === 'group') {
                    {{
                      i18n.t('chat.sayHello', {
                        name: conv.title || i18n.t('chat.theGroup'),
                      })
                    }}
                  } @else {
                    {{ i18n.t('chat.sayHello', { name: conv.peer?.displayName ?? '' }) }}
                  }
                </p>
              }
            </div>

            @if (unseenBelowCount() > 0) {
              <button
                type="button"
                class="m3-btn-filled veil-pop absolute bottom-4 left-1/2 z-10 -translate-x-1/2 shadow-lg"
                (click)="jumpToBottom()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">arrow_downward</span>
                {{
                  unseenBelowCount() === 1
                    ? i18n.t('chat.newMessagesOne')
                    : i18n.t('chat.newMessagesMany', { count: unseenBelowCount() })
                }}
              </button>
            }
          </div>

          <footer class="border-t border-outline-variant/60 bg-surface-lowest px-4 py-3">
            @if (conv.canSend) {
              @if (replyingTo(); as target) {
                <div
                  class="mb-2 flex items-center justify-between gap-3 rounded-xl border-l-2 border-primary bg-surface-container px-3 py-2 text-xs"
                >
                  <div class="min-w-0 flex-1">
                    <div class="truncate font-semibold text-primary">
                      {{
                        i18n.t('chat.replyingTo', {
                          name: target.senderDisplayName || target.senderUsername || 'Message',
                        })
                      }}
                    </div>
                    <div class="truncate text-on-surface-variant">
                      {{
                        stickerFor(target.body)
                          ? i18n.t('chat.sentSticker')
                          : target.body.trim() || i18n.t('chat.attachmentLabel')
                      }}
                    </div>
                  </div>
                  <button
                    type="button"
                    class="m3-icon-btn size-7 shrink-0"
                    [attr.aria-label]="i18n.t('chat.cancelReply')"
                    (click)="cancelReply()"
                  >
                    <span
                      class="material-symbols-rounded"
                      style="font-size: 16px"
                      aria-hidden="true"
                      >close</span
                    >
                  </button>
                </div>
              }
              @if (stagedAttachments().length > 0 || uploadingCount() > 0) {
                <div class="mb-2 flex flex-wrap items-center gap-2">
                  @for (att of stagedAttachments(); track att.id) {
                    <div
                      class="flex items-center gap-2 rounded-xl border border-outline-variant bg-surface-container px-2.5 py-1.5 text-xs"
                    >
                      <span
                        class="material-symbols-rounded text-primary"
                        style="font-size: 16px"
                        aria-hidden="true"
                      >
                        {{ att.image ? 'image' : 'description' }}
                      </span>
                      <span class="max-w-44 truncate font-medium">{{ att.filename }}</span>
                      <span class="text-on-surface-variant">{{ formatSize(att.sizeBytes) }}</span>
                      <button
                        type="button"
                        class="m3-icon-btn size-6"
                        [attr.aria-label]="'Remove ' + att.filename"
                        (click)="removeStagedAttachment(att.id)"
                      >
                        <span
                          class="material-symbols-rounded"
                          style="font-size: 16px"
                          aria-hidden="true"
                        >
                          close
                        </span>
                      </button>
                    </div>
                  }
                  @if (uploadingCount() > 0) {
                    <span class="text-xs text-on-surface-variant">
                      {{ i18n.t('chat.uploading', { count: uploadingCount() }) }}
                    </span>
                  }
                </div>
              }

              <form class="flex items-end gap-2" (submit)="send($event, conv.id)">
                <input
                  #fileInput
                  type="file"
                  multiple
                  class="hidden"
                  aria-label="Choose attachments"
                  (change)="onFilesSelected($event, conv.id)"
                />
                <button
                  type="button"
                  class="m3-icon-btn shrink-0"
                  [attr.aria-label]="i18n.t('chat.attachFiles')"
                  [disabled]="stagedAttachments().length >= 5"
                  (click)="fileInput.click()"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">attach_file</span>
                </button>
                <div class="relative shrink-0">
                  @if (emojiPickerOpen()) {
                    <div class="absolute bottom-12 left-0 z-40">
                      <app-emoji-picker
                        (emojiSelect)="insertEmoji($event, conv.id)"
                        (stickerSelect)="sendSticker($event, conv.id)"
                        (closed)="emojiPickerOpen.set(false)"
                      />
                    </div>
                  }
                  <button
                    type="button"
                    class="m3-icon-btn"
                    [attr.aria-label]="i18n.t('chat.insertEmoji')"
                    aria-haspopup="dialog"
                    [attr.aria-expanded]="emojiPickerOpen()"
                    (click)="toggleEmojiPicker($event)"
                  >
                    <span class="material-symbols-rounded" aria-hidden="true">mood</span>
                  </button>
                </div>
                <label for="message-composer" class="sr-only">Message</label>
                <textarea
                  #composer
                  id="message-composer"
                  rows="1"
                  maxlength="4000"
                  class="m3-input max-h-36 min-h-11 flex-1 resize-none"
                  [placeholder]="i18n.t('chat.writeMessage')"
                  [value]="draft()"
                  (input)="onDraftInput($event, conv.id)"
                  (keydown)="onKeydown($event, conv.id)"
                  (paste)="onPaste($event, conv.id)"
                ></textarea>
                <button
                  type="submit"
                  class="m3-btn-filled shrink-0"
                  [disabled]="
                    uploadingCount() > 0 || (!draft().trim() && stagedAttachments().length === 0)
                  "
                  [attr.aria-label]="i18n.t('chat.sendMessage')"
                >
                  <span class="material-symbols-rounded" aria-hidden="true">send</span>
                  {{ i18n.t('common.send') }}
                </button>
              </form>
            } @else {
              <p
                role="status"
                class="rounded-xl bg-surface-container px-4 py-3 text-center text-sm text-on-surface-variant"
              >
                @if (conv.kind === 'group' && conv.dissolvedAt) {
                  {{ i18n.t('chat.dissolvedReadOnly') }}
                } @else {
                  {{ i18n.t('chat.notFriendsReadOnly') }}
                }
              </p>
            }
          </footer>
        } @else {
          <div class="veil-enter m-auto flex max-w-sm flex-col items-center gap-3 px-6 text-center">
            <div
              class="flex size-14 items-center justify-center rounded-2xl bg-primary-container text-on-primary-container"
              aria-hidden="true"
            >
              <span class="material-symbols-rounded" style="font-size: 28px">forum</span>
            </div>
            @if (mode() === 'group') {
              <h2 class="text-lg font-semibold">{{ i18n.t('chat.selectGroup') }}</h2>
              <p class="text-sm text-on-surface-variant">
                {{ i18n.t('chat.selectGroupHint') }}
              </p>
              <div class="flex gap-2">
                <button type="button" class="m3-btn-filled" (click)="createGroupDialog()?.open()">
                  {{ i18n.t('chat.newGroupButton') }}
                </button>
                <button type="button" class="m3-btn-tonal" (click)="joinGroupDialog()?.open()">
                  {{ i18n.t('chat.joinGroupButton') }}
                </button>
              </div>
            } @else {
              <h2 class="text-lg font-semibold">{{ i18n.t('chat.selectChat') }}</h2>
              <p class="text-sm text-on-surface-variant">
                {{ i18n.t('chat.selectChatHint') }}
              </p>
              <a routerLink="/friends" class="m3-btn-tonal no-underline">{{
                i18n.t('chat.goToFriends')
              }}</a>
            }
          </div>
        }
      </section>

      @if (contextMenu(); as menu) {
        <div
          role="menu"
          [attr.aria-label]="'Actions for ' + menu.name"
          class="veil-pop fixed z-50 flex min-w-44 flex-col gap-0.5 rounded-2xl border border-outline-variant/60 bg-surface-high p-1.5 shadow-lg"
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
              {{ i18n.t('chat.removeFriend') }}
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
            {{ i18n.t('chat.blockUser') }}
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
          <button type="button" class="m3-btn-text" autofocus (click)="actionDialog.close()">
            Cancel
          </button>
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

      <dialog
        #e2eeDialog
        closedby="any"
        aria-labelledby="e2ee-title"
        class="m3-dialog"
        (click)="onDialogBackdropClick($event, e2eeDialog)"
      >
        <h2 id="e2ee-title" class="flex items-center gap-2 text-lg font-semibold">
          <span class="material-symbols-rounded text-primary" aria-hidden="true">
            {{ activeConv()?.e2eeEnabled ? 'lock' : 'lock_open' }}
          </span>
          {{ i18n.t('chat.e2eeTitle') }}
        </h2>
        <p class="mt-2 text-sm">
          {{ activeConv()?.e2eeEnabled ? i18n.t('chat.e2eeEnabled') : i18n.t('chat.e2eeDisabled') }}
        </p>
        <p class="mt-1 text-xs text-on-surface-variant">{{ i18n.t('chat.e2eeHint') }}</p>
        @if (e2eeError()) {
          <p role="alert" class="m3-error-banner mt-3">{{ e2eeError() }}</p>
        }
        <div class="m3-surface-card mt-4 space-y-1">
          <div class="text-xs font-medium text-on-surface-variant">
            {{ i18n.t('chat.e2eeSafetyNumber') }}
          </div>
          @if (safetyNumber()) {
            <p class="font-mono text-sm tracking-wider select-all">{{ safetyNumber() }}</p>
          } @else {
            <p class="text-xs text-on-surface-variant">
              {{ i18n.t('chat.e2eeSafetyUnavailable') }}
            </p>
          }
        </div>
        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" class="m3-btn-text" autofocus (click)="e2eeDialog.close()">
            {{ i18n.t('common.close') }}
          </button>
          <button
            type="button"
            class="m3-btn-filled"
            [disabled]="e2eeBusy()"
            (click)="toggleE2ee(e2eeDialog)"
          >
            {{ activeConv()?.e2eeEnabled ? i18n.t('chat.e2eeDisable') : i18n.t('chat.e2eeEnable') }}
          </button>
        </div>
      </dialog>

      <dialog
        #deleteMsgDialog
        closedby="any"
        aria-labelledby="delete-msg-title"
        aria-describedby="delete-msg-desc"
        class="m3-dialog"
        (click)="onDialogBackdropClick($event, deleteMsgDialog)"
      >
        <h2 id="delete-msg-title" class="text-lg font-semibold">
          {{ i18n.t('chat.deleteConfirmTitle') }}
        </h2>
        <p id="delete-msg-desc" class="my-3 text-sm text-on-surface-variant">
          {{ i18n.t('chat.deleteConfirmBody') }}
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="m3-btn-text" autofocus (click)="deleteMsgDialog.close()">
            {{ i18n.t('common.cancel') }}
          </button>
          <button
            type="button"
            class="m3-btn-danger"
            [disabled]="busy()"
            (click)="confirmDeleteMessage(deleteMsgDialog)"
          >
            {{ i18n.t('common.delete') }}
          </button>
        </div>
      </dialog>

      <dialog
        #lightboxDialog
        closedby="any"
        aria-labelledby="lightbox-title"
        class="m3-dialog w-[min(56rem,calc(100%-2rem))] p-4"
        (click)="onDialogBackdropClick($event, lightboxDialog)"
      >
        @if (lightboxImage(); as item) {
          <div class="flex items-center justify-between gap-2 pb-3">
            <h2 id="lightbox-title" class="truncate text-sm font-semibold">
              {{ item.attachment.filename }}
            </h2>
            <div class="flex items-center gap-1">
              <button
                type="button"
                class="m3-icon-btn"
                aria-label="Download image"
                (click)="downloadAttachment(item.attachment)"
              >
                <span class="material-symbols-rounded" aria-hidden="true">download</span>
              </button>
              <button
                type="button"
                class="m3-icon-btn"
                aria-label="Close image preview"
                (click)="lightboxDialog.close()"
              >
                <span class="material-symbols-rounded" aria-hidden="true">close</span>
              </button>
            </div>
          </div>
          <img
            [src]="item.src"
            [alt]="item.attachment.filename"
            class="mx-auto max-h-[75vh] max-w-full rounded-2xl object-contain"
          />
        }
      </dialog>

      <app-create-group-dialog #createGroupModal (created)="onGroupCreated($event)" />
      <app-join-group-dialog #joinGroupModal (joined)="onGroupJoined($event)" />
      @if (activeConv(); as conv) {
        @if (conv.kind === 'group') {
          <app-group-details-dialog
            #groupDetailsModal
            [conversation]="conv"
            (left)="onGroupLeft()"
          />
        }
      }
      <app-ai-assistant-dialog />
    </div>
  `,
})
export class ChatsPage {
  protected readonly chat = inject(ChatStore);
  protected readonly callStore = inject(CallStore);
  protected readonly ws = inject(WsClient);
  protected readonly attachmentCache = inject(AttachmentCache);
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(ChatApi);
  private readonly aiApi = inject(AiApi);
  private readonly social = inject(SocialStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly scroller = viewChild<ElementRef<HTMLDivElement>>('scroller');
  private readonly composerEl = viewChild<ElementRef<HTMLTextAreaElement>>('composer');
  protected readonly createGroupDialog = viewChild(CreateGroupDialog);
  protected readonly joinGroupDialog = viewChild(JoinGroupDialog);
  protected readonly groupDetailsDialog = viewChild(GroupDetailsDialog);
  protected readonly aiAssistantDialog = viewChild(AiAssistantDialog);

  protected readonly aiStatus = signal<AiStatusView | null>(null);
  protected readonly translations = signal<Record<string, TranslationView>>({});
  protected readonly translatingIds = signal<Set<string>>(new Set());
  protected readonly activeSummary = signal<SummaryView | null>(null);
  protected readonly summaryBusy = signal(false);

  protected readonly mode = signal<'direct' | 'group'>('direct');
  protected readonly basePath = computed(() => (this.mode() === 'group' ? '/groups' : '/chats'));
  protected readonly filter = signal('');
  protected readonly draft = signal('');
  protected readonly busy = signal(false);
  protected readonly actionError = signal('');
  protected readonly stagedAttachments = signal<AttachmentView[]>([]);
  protected readonly uploadingCount = signal(0);
  protected readonly dragActive = signal(false);
  protected readonly editingMessageId = signal<string | null>(null);
  protected readonly editDraft = signal('');
  protected readonly replyingTo = signal<ChatMessageItem | null>(null);
  protected readonly reactingMessageId = signal<string | null>(null);
  protected readonly highlightedMessageId = signal<string | null>(null);
  protected readonly quickReactions = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
  private highlightTimer?: ReturnType<typeof setTimeout>;
  protected readonly pendingDeleteMsg = signal<ChatMessageItem | null>(null);
  protected readonly lightboxImage = signal<{ attachment: AttachmentView; src: string } | null>(
    null,
  );
  protected readonly isNearBottom = signal(true);
  protected readonly unseenBelowCount = signal(0);
  protected readonly emojiPickerOpen = signal(false);
  protected readonly safetyNumber = signal<string | null>(null);
  protected readonly e2eeBusy = signal(false);
  protected readonly e2eeError = signal('');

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

  protected readonly activeConv = computed(() => {
    const conv = this.chat.activeConversation();
    return conv && conv.kind === this.mode() ? conv : null;
  });
  protected readonly filteredConversations = computed(() => {
    const q = this.filter().trim().toLowerCase();
    const list = this.chat.conversations().filter((c) => c.kind === this.mode());
    if (!q) return list;
    return list.filter((c) => {
      if (c.kind === 'group') {
        return (c.title ?? '').toLowerCase().includes(q);
      }
      return (
        (c.peer?.displayName.toLowerCase().includes(q) ?? false) ||
        (c.peer?.username.toLowerCase().includes(q) ?? false)
      );
    });
  });

  protected readonly groupTypingLabel = computed(() => {
    const ids = this.chat.activeTypingUserIds();
    if (ids.length === 0) return '';
    const members = this.chat.activeGroupMembers();
    const names = ids.map((id) => members.find((m) => m.userId === id)?.displayName ?? 'Someone');
    if (names.length === 1) return this.i18n.t('chat.typingOne', { name: names[0] });
    if (names.length === 2) {
      return this.i18n.t('chat.typingTwo', { first: names[0], second: names[1] });
    }
    return this.i18n.t('chat.typingMany', { count: names.length });
  });

  private lastRenderedCount = 0;
  private lastTrackedConvId: string | null = null;
  private lastMaxSeq = 0;

  constructor() {
    const dataSub = this.route.data.subscribe((data) => {
      this.mode.set(data['mode'] === 'group' ? 'group' : 'direct');
    });
    void this.loadAiStatus();
    const sub = this.route.paramMap.subscribe((params) => {
      const id = params.get('conversationId');
      this.stagedAttachments.set([]);
      this.editingMessageId.set(null);
      this.replyingTo.set(null);
      this.reactingMessageId.set(null);
      this.emojiPickerOpen.set(false);
      this.activeSummary.set(null);
      this.translations.set({});
      this.translatingIds.set(new Set());
      this.isNearBottom.set(true);
      this.unseenBelowCount.set(0);
      this.lastRenderedCount = 0;
      this.lastMaxSeq = 0;
      this.lastTrackedConvId = id;
      void this.chat.selectConversation(id);
    });
    inject(DestroyRef).onDestroy(() => {
      dataSub.unsubscribe();
      sub.unsubscribe();
      if (this.highlightTimer !== undefined) {
        clearTimeout(this.highlightTimer);
      }
      void this.chat.selectConversation(null);
    });

    effect(() => {
      const convId = this.chat.activeConversationId();
      const messages = this.chat.activeMessages();
      const count = messages.length;
      const maxSeq = messages.reduce((max, m) => Math.max(max, m.seq ?? 0), 0);

      if (convId !== this.lastTrackedConvId) {
        this.lastTrackedConvId = convId;
        this.lastRenderedCount = count;
        this.lastMaxSeq = maxSeq;
        this.isNearBottom.set(true);
        this.unseenBelowCount.set(0);
        queueMicrotask(() => this.scrollToBottom(true));
        return;
      }

      if (count !== this.lastRenderedCount) {
        const addedFromOthers =
          this.lastMaxSeq > 0
            ? messages.filter((m) => m.seq !== null && m.seq > this.lastMaxSeq && !this.isMine(m))
                .length
            : 0;
        const shouldShowPill = !this.isNearBottom() && addedFromOthers > 0;
        this.lastRenderedCount = count;
        this.lastMaxSeq = Math.max(this.lastMaxSeq, maxSeq);
        if (shouldShowPill) {
          this.unseenBelowCount.update((n) => n + addedFromOthers);
        } else {
          queueMicrotask(() => this.scrollToBottom());
        }
      }
    });
  }

  protected conversationTitle(conv: ConversationView): string {
    return conv.kind === 'group' ? conv.title || 'Group' : conv.peer?.displayName || 'Direct chat';
  }

  protected roleLabel(role: string | null | undefined): string {
    if (role === 'owner') return this.i18n.t('group.roleOwner');
    if (role === 'admin') return this.i18n.t('group.roleAdmin');
    return this.i18n.t('group.roleMember');
  }

  protected lastMessagePreview(conv: ConversationView): string {
    const last = conv.lastMessage;
    if (!last) return this.i18n.t('chat.noMessagesYet');
    if (last.deletedAt) return this.i18n.t('chat.messageDeleted');
    if (last.kind === 'call') {
      return this.callSummaryText(last.call ?? null, last.senderId === this.chat.myUserId());
    }
    const prefix =
      last.senderId === this.chat.myUserId()
        ? `${this.i18n.t('chat.youPrefix')}: `
        : conv.kind === 'group' && last.senderDisplayName
          ? `${last.senderDisplayName}: `
          : '';
    if (last.decryptionFailed || (last.encryptionVersion === 1 && !last.body)) {
      return prefix + this.i18n.t('chat.encryptedMessage');
    }
    if (last.body) {
      return prefix + (this.stickerFor(last.body) ? this.i18n.t('chat.sentSticker') : last.body);
    }
    const count = last.attachments?.length ?? 0;
    return (
      prefix +
      (count > 1
        ? this.i18n.t('chat.attachmentsCount', { count })
        : this.i18n.t('chat.attachmentLabel'))
    );
  }

  protected callEventIcon(msg: ChatMessageItem): string {
    const call = msg.call;
    if (!call) return 'call';
    if (call.status === 'missed') {
      return call.callerId === this.chat.myUserId() ? 'call_made' : 'call_missed';
    }
    return call.mediaType === 'video' ? 'videocam' : 'call';
  }

  protected callEventLabel(msg: ChatMessageItem): string {
    return this.callSummaryText(msg.call ?? null, msg.senderId === this.chat.myUserId());
  }

  private callSummaryText(call: ChatMessageItem['call'] | null, initiatedByMe: boolean): string {
    if (!call) return 'Call';
    const typeLabel = call.mediaType === 'video' ? 'video call' : 'voice call';
    const capitalized = call.mediaType === 'video' ? 'Video call' : 'Voice call';
    switch (call.status) {
      case 'ended':
        return `${capitalized} · ${this.formatCallDuration(call.durationSeconds ?? 0)}`;
      case 'missed':
        return initiatedByMe ? `Unanswered ${typeLabel}` : `Missed ${typeLabel}`;
      case 'rejected':
        return initiatedByMe ? `${capitalized} declined` : `Declined ${typeLabel}`;
      case 'cancelled':
        return `Cancelled ${typeLabel}`;
      case 'failed':
        return call.durationSeconds
          ? `${capitalized} dropped · ${this.formatCallDuration(call.durationSeconds)}`
          : `Failed ${typeLabel}`;
      default:
        return capitalized;
    }
  }

  private formatCallDuration(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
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

  protected isGroupedWithPrevious(messages: ChatMessageItem[], index: number): boolean {
    return (
      index > 0 &&
      messages[index - 1].kind !== 'call' &&
      messages[index - 1].senderId === messages[index].senderId
    );
  }

  protected senderHasAvatar(senderId: string): boolean {
    return this.chat.activeGroupMembers().find((m) => m.userId === senderId)?.hasAvatar ?? false;
  }

  protected onScroll(): void {
    const el = this.scroller()?.nativeElement;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    this.isNearBottom.set(nearBottom);
    if (nearBottom && this.unseenBelowCount() > 0) {
      this.unseenBelowCount.set(0);
    }
  }

  protected jumpToBottom(): void {
    this.unseenBelowCount.set(0);
    this.isNearBottom.set(true);
    this.scrollToBottom(true);
  }

  protected receiptLabel(msg: ChatMessageItem, deliveredSeq: number, readSeq: number): string {
    if (msg.seq === null) return this.i18n.t('chat.sent');
    if (readSeq > 0 && msg.seq <= readSeq) return this.i18n.t('chat.read');
    if (deliveredSeq > 0 && msg.seq <= deliveredSeq) return this.i18n.t('chat.delivered');
    return this.i18n.t('chat.sent');
  }

  protected groupSeenLabel(msg: ChatMessageItem): string {
    if (msg.seq === null) return '';
    const me = this.chat.myUserId();
    const seen = this.chat
      .activeGroupMembers()
      .filter((m) => m.userId !== me && m.lastReadSeq >= msg.seq!);
    if (seen.length === 0) return '';
    return this.i18n.t('chat.seenBy', { count: seen.length });
  }

  protected canEditMessage(msg: ChatMessageItem, conv: ConversationView): boolean {
    return (
      msg.kind !== 'call' &&
      conv.canSend &&
      this.isMine(msg) &&
      !(this.stickerFor(msg.body) && !(msg.attachments?.length ?? 0))
    );
  }

  protected canDeleteMessage(msg: ChatMessageItem, conv: ConversationView): boolean {
    if (msg.kind === 'call') return false;
    if (this.isMine(msg)) return true;
    if (conv.kind !== 'group') return false;
    if (conv.myRole === 'owner') return true;
    if (conv.myRole === 'admin') {
      const sender = this.chat.activeGroupMembers().find((m) => m.userId === msg.senderId);
      return !sender || sender.role === 'member';
    }
    return false;
  }

  protected formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  protected startReply(msg: ChatMessageItem): void {
    this.reactingMessageId.set(null);
    this.replyingTo.set(msg);
    queueMicrotask(() => this.composerEl()?.nativeElement.focus());
  }

  protected cancelReply(): void {
    this.replyingTo.set(null);
  }

  protected toggleReactionBar(event: MouseEvent, messageId: string): void {
    event.stopPropagation();
    this.contextMenu.set(null);
    this.emojiPickerOpen.set(false);
    this.reactingMessageId.update((current) => (current === messageId ? null : messageId));
  }

  protected reactToMessage(conversationId: string, messageId: string, emoji: string): void {
    this.reactingMessageId.set(null);
    this.chat.toggleReaction(conversationId, messageId, emoji);
  }

  protected hasMyReaction(msg: ChatMessageItem, emoji: string): boolean {
    const me = this.chat.myUserId();
    if (!me) return false;
    return (msg.reactions ?? []).some((r) => r.emoji === emoji && r.userIds.includes(me));
  }

  protected async openE2eeDialog(conv: ConversationView, dialog: HTMLDialogElement): Promise<void> {
    this.e2eeError.set('');
    this.safetyNumber.set(null);
    dialog.showModal();
    if (conv.peer) {
      this.safetyNumber.set(await this.chat.safetyNumberFor(conv.peer.id));
    }
  }

  protected async toggleE2ee(dialog: HTMLDialogElement): Promise<void> {
    const conv = this.activeConv();
    if (!conv || this.e2eeBusy()) return;
    this.e2eeBusy.set(true);
    this.e2eeError.set('');
    try {
      await this.chat.toggleConversationE2ee(conv.id);
      if (conv.peer) {
        this.safetyNumber.set(await this.chat.safetyNumberFor(conv.peer.id));
      }
      dialog.close();
    } catch (err: unknown) {
      this.e2eeError.set(
        err instanceof Error ? err.message : 'Could not update encryption setting.',
      );
    } finally {
      this.e2eeBusy.set(false);
    }
  }

  protected stickerFor(body: string): StickerItem | null {
    return parseStickerToken(body);
  }

  protected replyPreviewText(reply: ReplyPreviewView): string {
    if (reply.deletedAt) return this.i18n.t('chat.messageDeleted');
    if (reply.encryptionVersion === 1 && !reply.body.trim()) {
      return this.i18n.t('chat.encryptedMessage');
    }
    if (reply.body.trim()) {
      return this.stickerFor(reply.body) ? this.i18n.t('chat.sentSticker') : reply.body;
    }
    return this.i18n.t('chat.attachmentLabel');
  }

  protected jumpToMessage(messageId: string): void {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(`msg-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    this.highlightedMessageId.set(messageId);
    if (this.highlightTimer !== undefined) {
      clearTimeout(this.highlightTimer);
    }
    this.highlightTimer = setTimeout(() => {
      this.highlightedMessageId.set(null);
      this.highlightTimer = undefined;
    }, 1500);
  }

  protected startEdit(msg: ChatMessageItem): void {
    this.editingMessageId.set(msg.id);
    this.editDraft.set(msg.body);
  }

  protected cancelEdit(): void {
    this.editingMessageId.set(null);
    this.editDraft.set('');
  }

  protected saveEdit(event: SubmitEvent, conversationId: string, messageId: string): void {
    event.preventDefault();
    const body = this.editDraft().trim();
    if (!body || this.busy()) return;
    this.busy.set(true);
    this.actionError.set('');
    void (async () => {
      try {
        await this.chat.editMessage(conversationId, messageId, body);
        this.cancelEdit();
      } catch (err: unknown) {
        this.actionError.set(accountError(err, 'Could not edit message.'));
      } finally {
        this.busy.set(false);
      }
    })();
  }

  protected askDeleteMessage(msg: ChatMessageItem, dialog: HTMLDialogElement): void {
    this.pendingDeleteMsg.set(msg);
    dialog.showModal();
  }

  protected confirmDeleteMessage(dialog: HTMLDialogElement): void {
    const msg = this.pendingDeleteMsg();
    dialog.close();
    if (!msg || this.busy()) return;
    this.busy.set(true);
    this.actionError.set('');
    void (async () => {
      try {
        await this.chat.deleteMessage(msg.conversationId, msg.id);
      } catch (err: unknown) {
        this.actionError.set(accountError(err, 'Could not delete message.'));
      } finally {
        this.busy.set(false);
      }
    })();
  }

  protected onFilesSelected(event: Event, conversationId: string): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      void this.uploadFiles([...input.files], conversationId);
      input.value = '';
    }
  }

  protected onDragOver(event: DragEvent): void {
    if (!this.activeConv()?.canSend) return;
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      this.dragActive.set(true);
    }
  }

  protected onDragLeave(event: DragEvent): void {
    if (event.currentTarget === event.target) {
      this.dragActive.set(false);
    }
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(false);
    const conv = this.activeConv();
    if (!conv?.canSend) return;
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      void this.uploadFiles([...files], conv.id);
    }
  }

  protected onPaste(event: ClipboardEvent, conversationId: string): void {
    const items = event.clipboardData?.files;
    if (items && items.length > 0) {
      event.preventDefault();
      void this.uploadFiles([...items], conversationId);
    }
  }

  protected removeStagedAttachment(attachmentId: string): void {
    this.stagedAttachments.update((list) => list.filter((a) => a.id !== attachmentId));
  }

  protected openLightbox(attachment: AttachmentView, src: string, dialog: HTMLDialogElement): void {
    this.lightboxImage.set({ attachment, src });
    dialog.showModal();
  }

  protected downloadAttachment(attachment: AttachmentView): void {
    this.actionError.set('');
    void this.attachmentCache
      .downloadFile(attachment.id, attachment.filename)
      .catch((err: unknown) => {
        this.actionError.set(accountError(err, 'Could not download attachment.'));
      });
  }

  protected onGroupCreated(conv: ConversationView): void {
    void this.router.navigate(['/groups', conv.id]);
  }

  protected onGroupJoined(conv: ConversationView): void {
    void this.router.navigate(['/groups', conv.id]);
  }

  protected onGroupLeft(): void {
    void this.router.navigate(['/groups']);
  }

  private async uploadFiles(files: File[], conversationId: string): Promise<void> {
    const remainingSlots = Math.max(0, 5 - this.stagedAttachments().length);
    const batch = files.slice(0, remainingSlots);
    if (batch.length === 0) {
      this.actionError.set('You can attach up to 5 files per message.');
      return;
    }
    this.actionError.set('');
    this.uploadingCount.update((c) => c + batch.length);
    try {
      for (const file of batch) {
        try {
          const uploaded = await this.api.uploadAttachment(conversationId, file);
          this.stagedAttachments.update((list) => [...list, uploaded]);
        } catch (err: unknown) {
          this.actionError.set(accountError(err, `Could not upload ${file.name}.`));
        } finally {
          this.uploadingCount.update((c) => Math.max(0, c - 1));
        }
      }
    } catch {
      this.uploadingCount.set(0);
    }
  }

  protected onDraftInput(event: Event, conversationId: string): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.draft.set(value);
    if (value.trim()) {
      this.chat.notifyTyping(conversationId);
    }
  }

  protected onKeydown(event: KeyboardEvent, conversationId: string): void {
    if (event.key === 'Escape' && this.replyingTo()) {
      this.cancelReply();
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.submitDraft(conversationId);
    }
  }

  protected send(event: SubmitEvent, conversationId: string): void {
    event.preventDefault();
    this.submitDraft(conversationId);
  }

  protected toggleEmojiPicker(event: MouseEvent): void {
    event.stopPropagation();
    this.contextMenu.set(null);
    this.emojiPickerOpen.update((open) => !open);
  }

  protected insertEmoji(emoji: string, conversationId: string): void {
    const textarea = this.composerEl()?.nativeElement;
    const current = this.draft();
    const start = textarea?.selectionStart ?? current.length;
    const end = textarea?.selectionEnd ?? current.length;
    const next = current.slice(0, start) + emoji + current.slice(end);
    if (next.length > 4000) return;
    this.draft.set(next);
    if (next.trim()) {
      this.chat.notifyTyping(conversationId);
    }
    const cursor = start + emoji.length;
    queueMicrotask(() => {
      const el = this.composerEl()?.nativeElement;
      if (!el) return;
      el.focus();
      el.setSelectionRange(cursor, cursor);
    });
  }

  protected sendSticker(sticker: StickerItem, conversationId: string): void {
    const reply = this.replyingTo();
    const replyPreview: ReplyPreviewView | null = reply
      ? {
          id: reply.id,
          senderId: reply.senderId,
          senderUsername: reply.senderUsername,
          senderDisplayName: reply.senderDisplayName,
          body: reply.body,
          deletedAt: reply.deletedAt ?? null,
          hasAttachments: (reply.attachments?.length ?? 0) > 0,
          kind: reply.kind ?? 'text',
        }
      : null;
    this.replyingTo.set(null);
    this.emojiPickerOpen.set(false);
    this.chat.sendMessage(conversationId, formatStickerToken(sticker.id), [], replyPreview);
    queueMicrotask(() => this.scrollToBottom(true));
  }

  private submitDraft(conversationId: string): void {
    if (this.uploadingCount() > 0) return;
    const text = this.draft();
    const attachments = this.stagedAttachments();
    if (!text.trim() && attachments.length === 0) return;
    const reply = this.replyingTo();
    const replyPreview: ReplyPreviewView | null = reply
      ? {
          id: reply.id,
          senderId: reply.senderId,
          senderUsername: reply.senderUsername,
          senderDisplayName: reply.senderDisplayName,
          body: reply.body,
          deletedAt: reply.deletedAt ?? null,
          hasAttachments: (reply.attachments?.length ?? 0) > 0,
          kind: reply.kind ?? 'text',
        }
      : null;
    this.draft.set('');
    this.stagedAttachments.set([]);
    this.replyingTo.set(null);
    this.emojiPickerOpen.set(false);
    this.chat.sendMessage(conversationId, text, attachments, replyPreview);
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

  protected onConversationContextMenu(event: MouseEvent, conv: ConversationView): void {
    if (conv.kind !== 'direct' || !conv.peer) return;
    this.openContextMenu(event, conv.peer.id, conv.peer.displayName, conv.canSend);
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
    if (this.emojiPickerOpen()) {
      this.emojiPickerOpen.set(false);
    }
    if (this.reactingMessageId() !== null) {
      this.reactingMessageId.set(null);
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

  private async loadAiStatus(): Promise<void> {
    try {
      this.aiStatus.set(await this.aiApi.status());
    } catch {
      this.aiStatus.set(null);
    }
  }

  protected canTranslateMessage(msg: ChatMessageItem, conv: ConversationView): boolean {
    if (conv.e2eeEnabled || (msg.encryptionVersion ?? 0) > 0) return false;
    if (msg.kind === 'call' || msg.deletedAt) return false;
    if (!msg.body.trim() || parseStickerToken(msg.body)) return false;
    const st = this.aiStatus();
    return !!st && st.available && st.consentEnabled && st.translationEnabled;
  }

  protected async translateMessage(conversationId: string, msg: ChatMessageItem): Promise<void> {
    if (this.translatingIds().has(msg.id)) return;
    const targetLanguage = this.i18n.locale() === 'vi' ? 'Vietnamese' : 'English';
    this.actionError.set('');
    this.translatingIds.update((set) => {
      const next = new Set(set);
      next.add(msg.id);
      return next;
    });
    try {
      const result = await this.aiApi.translate(conversationId, msg.id, targetLanguage);
      this.translations.update((map) => ({ ...map, [msg.id]: result }));
    } catch (err: unknown) {
      this.actionError.set(accountError(err, this.i18n.t('ai.errorGeneric')));
    } finally {
      this.translatingIds.update((set) => {
        const next = new Set(set);
        next.delete(msg.id);
        return next;
      });
    }
  }

  protected hideTranslation(messageId: string): void {
    this.translations.update((map) => {
      const next = { ...map };
      delete next[messageId];
      return next;
    });
  }

  protected canSummarize(conv: ConversationView): boolean {
    if (conv.e2eeEnabled) return false;
    const st = this.aiStatus();
    return !!st && st.available && st.consentEnabled && st.summarizationEnabled;
  }

  protected summarizeTooltip(conv: ConversationView): string {
    if (conv.e2eeEnabled) return this.i18n.t('ai.summaryE2eeDisabled');
    const st = this.aiStatus();
    if (!st || !st.available) return this.i18n.t('ai.serverDisabled');
    if (!st.consentEnabled || !st.summarizationEnabled) {
      return this.i18n.t('ai.summaryConsentDisabled');
    }
    return this.i18n.t('ai.summarize');
  }

  protected async summarizeConversation(conv: ConversationView): Promise<void> {
    if (!this.canSummarize(conv) || this.summaryBusy()) return;
    const language = this.i18n.locale() === 'vi' ? 'Vietnamese' : 'English';
    this.summaryBusy.set(true);
    this.actionError.set('');
    try {
      const summary = await this.aiApi.summarize(conv.id, 30, language);
      this.activeSummary.set(summary);
    } catch (err: unknown) {
      this.actionError.set(accountError(err, this.i18n.t('ai.errorGeneric')));
    } finally {
      this.summaryBusy.set(false);
    }
  }
}
