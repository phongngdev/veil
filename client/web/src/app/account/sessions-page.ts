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
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-semibold">
                  {{ sessionLabel(session) }}
                </h3>
                @if (session.platform && session.platform !== 'unknown') {
                  <span
                    class="rounded-full bg-secondary-container px-2.5 py-0.5 text-xs font-medium text-on-secondary-container uppercase"
                  >
                    {{ session.platform }}
                  </span>
                }
                @if (session.current) {
                  <span
                    class="rounded-full bg-primary-container px-2.5 py-0.5 text-xs font-medium text-on-primary-container"
                  >
                    {{ i18n.t('sessions.thisSession') }}
                  </span>
                }
              </div>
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
                    date: ((session.lastSeenAt ?? session.lastRefreshedAt) | date: 'medium') ?? '',
                  })
                }}
              </p>
              @if (session.ipAddress) {
                <p class="text-xs text-on-surface-variant">
                  {{ i18n.t('sessions.ipAddress', { ip: session.ipAddress }) }}
                </p>
              }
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
      <div class="flex flex-wrap gap-2">
        <button type="button" class="m3-btn-tonal" [disabled]="busy()" (click)="load()">
          {{ i18n.t('sessions.refreshSessions') }}
        </button>
        @if ((sessions()?.length ?? 0) > 1) {
          <button
            type="button"
            class="m3-btn-outlined"
            [disabled]="busy()"
            (click)="confirmOthers.showModal()"
          >
            {{ i18n.t('sessions.revokeOthers') }}
          </button>
        }
      </div>
      <dialog
        #confirmOthers
        closedby="any"
        aria-labelledby="revoke-others-heading"
        aria-describedby="revoke-others-description"
        class="m3-dialog"
        (click)="onBackdropClick($event, confirmOthers)"
      >
        <h3 id="revoke-others-heading" class="text-lg font-semibold">
          {{ i18n.t('sessions.revokeOthersConfirmTitle') }}
        </h3>
        <p id="revoke-others-description" class="my-3 text-sm text-on-surface-variant">
          {{ i18n.t('sessions.revokeOthersConfirmBody') }}
        </p>
        <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2">
          <button class="m3-btn-text" type="submit" autofocus>{{ i18n.t('common.cancel') }}</button>
          <button type="button" class="m3-btn-danger" (click)="revokeOthers(confirmOthers)">
            {{ i18n.t('sessions.revokeOthers') }}
          </button>
        </form>
      </dialog>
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

  protected sessionLabel(session: Session): string {
    if (session.deviceName) return session.deviceName;
    if (session.current) return this.i18n.t('sessions.thisSession');
    return session.clientType === 'web'
      ? this.i18n.t('sessions.webSession')
      : this.i18n.t('sessions.appSession');
  }

  protected revokeOthers(dialog: HTMLDialogElement) {
    dialog.close();
    return this.work('Could not revoke other sessions.', async () => {
      await this.api.revokeOtherSessions();
      this.sessions.update((entries) => entries?.filter((entry) => entry.current) ?? null);
      this.status.set(this.i18n.t('sessions.revokedOthers'));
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
