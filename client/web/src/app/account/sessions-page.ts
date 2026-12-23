import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { I18nService } from '../core/i18n/i18n';
import { AccountApi, accountError, Session } from './account-api';
import { Auth } from './auth';

@Component({
  selector: 'app-sessions-panel',
  imports: [DatePipe],
  template: `
    <section class="m3-card flex flex-col gap-5">
      <h2 class="text-xl font-bold tracking-tight">{{ i18n.t('sessions.title') }}</h2>
      @if (error()) {
        <p role="alert" class="m3-error-banner">{{ error() }}</p>
      }
      @if (status()) {
        <p role="status" class="m3-status-banner">{{ status() }}</p>
      } @else {
        <p role="status" class="sr-only"></p>
      }
      @if (sessions(); as entries) {
        <ul class="space-y-3">
          @for (session of entries; track session.id) {
            <li class="m3-surface-card space-y-2">
              <h3 class="font-semibold">
                {{
                  session.current
                    ? i18n.t('sessions.thisSession')
                    : session.clientType === 'web'
                      ? i18n.t('sessions.webSession')
                      : i18n.t('sessions.appSession')
                }}
              </h3>
              <p class="text-sm text-on-surface-variant">
                {{
                  i18n.t('sessions.signedInAt', {
                    date: (session.createdAt | date: 'medium') ?? '',
                  })
                }}
              </p>
              <p class="text-sm text-on-surface-variant">
                {{
                  i18n.t('sessions.lastRefreshedAt', {
                    date: (session.lastRefreshedAt | date: 'medium') ?? '',
                  })
                }}
              </p>
              @if (session.current) {
                <button
                  type="button"
                  class="m3-btn-outlined"
                  [disabled]="busy()"
                  (click)="logout()"
                >
                  {{ i18n.t('nav.signOut') }}
                </button>
              } @else {
                <button
                  type="button"
                  class="m3-btn-outlined"
                  [disabled]="busy()"
                  (click)="ask(session, confirmation)"
                >
                  {{ i18n.t('sessions.revokeSession') }}
                </button>
              }
            </li>
          } @empty {
            <li class="text-sm text-on-surface-variant">{{ i18n.t('sessions.noSessions') }}</li>
          }
        </ul>
      }
      <button type="button" class="m3-btn-tonal self-start" [disabled]="busy()" (click)="load()">
        {{ i18n.t('sessions.refreshSessions') }}
      </button>
      <dialog
        #confirmation
        closedby="any"
        aria-labelledby="revoke-heading"
        aria-describedby="revoke-description"
        class="m3-dialog"
        (click)="onBackdropClick($event, confirmation)"
      >
        <h3 id="revoke-heading" class="text-lg font-semibold">
          {{ i18n.t('sessions.revokeConfirmTitle') }}
        </h3>
        <p id="revoke-description" class="my-3 text-sm text-on-surface-variant">
          {{ i18n.t('sessions.revokeConfirmBody') }}
        </p>
        <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2">
          <button class="m3-btn-text" type="submit" autofocus>{{ i18n.t('common.cancel') }}</button>
          <button type="button" class="m3-btn-danger" (click)="revoke(confirmation)">
            {{ i18n.t('sessions.revokeSession') }}
          </button>
        </form>
      </dialog>
    </section>
  `,
})
export class SessionsPage {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(AccountApi);
  private readonly auth = inject(Auth);
  protected readonly sessions = signal<Session[] | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');
  private selected?: Session;

  constructor() {
    void this.load();
  }

  protected load() {
    return this.work('Could not load sessions.', async () => {
      this.sessions.set(await this.api.sessions());
    });
  }

  protected ask(session: Session, dialog: HTMLDialogElement) {
    this.selected = session;
    dialog.showModal();
  }

  protected revoke(dialog: HTMLDialogElement) {
    const session = this.selected;
    dialog.close();
    if (!session) return;
    return this.work('Could not revoke this session.', async () => {
      await this.api.revoke(session.id);
      this.sessions.update(
        (entries) => entries?.filter((entry) => entry.id !== session.id) ?? null,
      );
      this.status.set(this.i18n.t('sessions.revoked'));
    });
  }

  protected logout() {
    return this.work('Could not sign out.', () => this.auth.logout());
  }

  protected onBackdropClick(event: MouseEvent, dialog: HTMLDialogElement) {
    if ('closedBy' in HTMLDialogElement.prototype || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) dialog.close();
  }

  private async work(fallback: string, operation: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.status.set('Working…');
    try {
      await operation();
    } catch (error: unknown) {
      this.error.set(accountError(error, fallback));
    } finally {
      this.busy.set(false);
      if (this.status() === 'Working…') this.status.set('');
    }
  }
}
