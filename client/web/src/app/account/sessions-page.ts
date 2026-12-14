import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { AccountApi, accountError, Session } from './account-api';
import { Auth } from './auth';

@Component({
  imports: [DatePipe],
  template: `
    <section class="account-card">
      <h1>Active sessions</h1>
      @if (error()) {
        <p role="alert" class="error">{{ error() }}</p>
      }
      <p role="status">{{ status() }}</p>
      @if (sessions(); as entries) {
        <ul class="space-y-4">
          @for (session of entries; track session.id) {
            <li class="space-y-2 rounded-xl border border-slate-300 p-4">
              <h2>
                {{
                  session.current
                    ? 'This session'
                    : session.clientType === 'web'
                      ? 'Web session'
                      : 'App session'
                }}
              </h2>
              <p>Signed in {{ session.createdAt | date: 'medium' }}</p>
              <p>Last refreshed {{ session.lastRefreshedAt | date: 'medium' }}</p>
              @if (session.current) {
                <button type="button" class="secondary" [disabled]="busy()" (click)="logout()">
                  Sign out
                </button>
              } @else {
                <button
                  type="button"
                  class="secondary"
                  [disabled]="busy()"
                  (click)="ask(session, confirmation)"
                >
                  Revoke session
                </button>
              }
            </li>
          } @empty {
            <li>No active sessions.</li>
          }
        </ul>
      }
      <button type="button" class="secondary self-start" [disabled]="busy()" (click)="load()">
        Refresh sessions
      </button>
      <dialog
        #confirmation
        aria-labelledby="revoke-heading"
        aria-describedby="revoke-description"
        class="m-auto w-[min(24rem,calc(100%-2rem))] rounded-xl p-6 backdrop:bg-slate-900/60"
      >
        <h2 id="revoke-heading">Revoke this session?</h2>
        <p id="revoke-description" class="my-4">Veil will sign out on that browser or device.</p>
        <form method="dialog" class="flex flex-row flex-wrap gap-3">
          <button class="secondary" type="submit" autofocus>Cancel</button>
          <button type="button" (click)="revoke(confirmation)">Revoke session</button>
        </form>
      </dialog>
    </section>
  `,
})
export class SessionsPage {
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
      this.status.set('Session revoked.');
    });
  }

  protected logout() {
    return this.work('Could not sign out.', () => this.auth.logout());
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
