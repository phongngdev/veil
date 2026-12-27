import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { accountError } from '../account/account-api';
import { AiApi, AiAssistantTurn, AiStatusView } from '../core/ai-api';
import { I18nService } from '../core/i18n/i18n';

@Component({
  selector: 'app-ai-assistant-dialog',
  imports: [RouterLink],
  template: `
    <dialog
      #dialogEl
      closedby="any"
      aria-labelledby="ai-assistant-title"
      class="m3-dialog flex h-[min(36rem,calc(100%-2rem))] w-[min(34rem,calc(100%-2rem))] flex-col overflow-hidden p-0"
      (click)="onBackdropClick($event, dialogEl)"
    >
      <div
        class="flex items-center justify-between gap-2 border-b border-outline-variant/60 px-5 py-3.5"
      >
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="material-symbols-rounded text-primary" aria-hidden="true">
              auto_awesome
            </span>
            <h2 id="ai-assistant-title" class="truncate text-base font-semibold">
              {{ i18n.t('ai.assistantTitle') }}
            </h2>
          </div>
          <p class="mt-0.5 truncate text-xs text-on-surface-variant">
            {{ i18n.t('ai.assistantSubtitle') }}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          @if (turns().length > 0) {
            <button type="button" class="m3-btn-text text-xs" (click)="clear()">
              {{ i18n.t('ai.assistantClear') }}
            </button>
          }
          <button
            type="button"
            class="m3-icon-btn"
            [attr.aria-label]="i18n.t('ai.assistantClose')"
            (click)="dialogEl.close()"
          >
            <span class="material-symbols-rounded" aria-hidden="true">close</span>
          </button>
        </div>
      </div>

      @if (status(); as st) {
        @if (!st.available) {
          <div class="mx-4 mt-3 rounded-2xl bg-surface-container px-3.5 py-2.5 text-xs">
            {{ i18n.t('ai.serverDisabled') }}
          </div>
        } @else if (!canUse()) {
          <div
            class="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-secondary-container px-3.5 py-2.5 text-xs text-on-secondary-container"
          >
            <span>{{ i18n.t('ai.assistantDisabledHint') }}</span>
            <a
              routerLink="/settings"
              class="font-semibold underline"
              (click)="dialogEl.close()"
            >
              {{ i18n.t('ai.openSettings') }}
            </a>
          </div>
        } @else {
          <div
            class="flex items-center gap-2 border-b border-outline-variant/40 bg-surface-low px-5 py-1.5 text-[11px] text-on-surface-variant"
          >
            <span class="material-symbols-rounded" style="font-size: 14px" aria-hidden="true">
              {{ st.providerMode === 'local' ? 'memory' : 'cloud' }}
            </span>
            <span>
              {{
                st.providerMode === 'local'
                  ? i18n.t('ai.providerLocal', { model: st.model })
                  : i18n.t('ai.providerExternal', { model: st.model })
              }}
            </span>
          </div>
        }
      }

      <div #scroller class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        @for (turn of turns(); track $index) {
          <div
            [class]="
              'flex ' + (turn.role === 'user' ? 'justify-end' : 'justify-start')
            "
          >
            <div
              [class]="
                'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ' +
                (turn.role === 'user'
                  ? 'bg-primary text-on-primary rounded-br-sm'
                  : 'bg-surface-container text-on-surface rounded-bl-sm')
              "
            >
              {{ turn.content }}
            </div>
          </div>
        } @empty {
          <p class="m-auto max-w-xs text-center text-xs text-on-surface-variant">
            {{ i18n.t('ai.assistantEmpty') }}
          </p>
        }

        @if (busy()) {
          <p
            role="status"
            class="self-start rounded-2xl rounded-bl-sm bg-surface-container px-3.5 py-2 text-xs text-on-surface-variant"
          >
            {{ i18n.t('ai.assistantThinking') }}
          </p>
        }

        @if (error()) {
          <p role="alert" class="m3-error-banner text-xs">{{ error() }}</p>
        }
      </div>

      <form
        class="flex items-end gap-2 border-t border-outline-variant/60 bg-surface-low px-4 py-3"
        (submit)="submit($event)"
      >
        <label for="ai-assistant-input" class="sr-only">
          {{ i18n.t('ai.assistantPlaceholder') }}
        </label>
        <textarea
          #inputEl
          id="ai-assistant-input"
          rows="1"
          maxlength="4000"
          class="m3-input max-h-28 min-h-10 flex-1 resize-none py-2 text-sm"
          [placeholder]="i18n.t('ai.assistantPlaceholder')"
          [disabled]="busy() || !canUse()"
          [value]="draft()"
          (input)="draft.set($any($event.target).value)"
          (keydown)="onKeydown($event)"
        ></textarea>
        <button
          type="submit"
          class="m3-btn-filled shrink-0"
          [disabled]="busy() || !canUse() || !draft().trim()"
        >
          {{ i18n.t('ai.assistantSend') }}
        </button>
      </form>
    </dialog>
  `,
})
export class AiAssistantDialog {
  private readonly ai = inject(AiApi);
  protected readonly i18n = inject(I18nService);

  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');
  private readonly scroller = viewChild<ElementRef<HTMLDivElement>>('scroller');
  private readonly inputEl = viewChild<ElementRef<HTMLTextAreaElement>>('inputEl');

  protected readonly status = signal<AiStatusView | null>(null);
  protected readonly turns = signal<AiAssistantTurn[]>([]);
  protected readonly draft = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly canUse = computed(() => {
    const st = this.status();
    return !!st && st.available && st.consentEnabled && st.assistantEnabled;
  });

  async open(): Promise<void> {
    this.error.set('');
    this.dialogEl()?.nativeElement.showModal();
    try {
      this.status.set(await this.ai.status());
    } catch (err: unknown) {
      this.status.set(null);
      this.error.set(accountError(err, this.i18n.t('ai.errorGeneric')));
    }
    queueMicrotask(() => this.inputEl()?.nativeElement.focus());
  }

  protected clear(): void {
    this.turns.set([]);
    this.error.set('');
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

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void this.send();
    }
  }

  protected async submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    await this.send();
  }

  private async send(): Promise<void> {
    const content = this.draft().trim();
    if (!content || this.busy() || !this.canUse()) return;

    const nextTurns: AiAssistantTurn[] = [...this.turns(), { role: 'user', content }];
    if (nextTurns.length > 20) {
      nextTurns.splice(0, nextTurns.length - 20);
    }
    this.turns.set(nextTurns);
    this.draft.set('');
    this.error.set('');
    this.busy.set(true);
    this.scrollToBottom();

    try {
      const res = await this.ai.assist(nextTurns);
      this.turns.update((prev) => [...prev, { role: 'assistant', content: res.reply }]);
    } catch (err: unknown) {
      this.error.set(accountError(err, this.i18n.t('ai.errorGeneric')));
    } finally {
      this.busy.set(false);
      this.scrollToBottom();
    }
  }

  private scrollToBottom(): void {
    queueMicrotask(() => {
      const el = this.scroller()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }
}
