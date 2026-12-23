import { Component, inject, signal } from '@angular/core';
import { ThemeMode, ThemeService } from '../core/theme';
import { SocialStore } from '../social/social-store';
import { accountError } from './account-api';
import { ProfilePage } from './profile-page';
import { SessionsPage } from './sessions-page';

type SettingsTab = 'profile' | 'privacy' | 'sessions';

@Component({
  imports: [ProfilePage, SessionsPage],
  template: `
    <div class="mx-auto flex h-full w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6">
      <header>
        <h1 class="text-2xl font-bold tracking-tight">Settings</h1>
        <p class="text-sm text-on-surface-variant">
          Profile details, privacy preferences, appearance, and active sessions.
        </p>
      </header>

      <div
        role="tablist"
        aria-label="Settings sections"
        class="inline-flex flex-wrap gap-1 rounded-full bg-surface-container p-1 self-start"
      >
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'profile'"
          [class]="tabClass('profile')"
          (click)="tab.set('profile')"
        >
          Profile
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'privacy'"
          [class]="tabClass('privacy')"
          (click)="tab.set('privacy')"
        >
          Privacy &amp; Theme
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'sessions'"
          [class]="tabClass('sessions')"
          (click)="tab.set('sessions')"
        >
          Sessions
        </button>
      </div>

      @switch (tab()) {
        @case ('profile') {
          <div class="veil-enter">
            <app-profile-panel />
          </div>
        }
        @case ('privacy') {
          <section class="m3-card veil-enter flex flex-col gap-6">
            <div>
              <h2 class="text-lg font-semibold">Privacy preferences</h2>
              <p class="mt-1 text-sm text-on-surface-variant">
                Control how others find you and what activity signals are shared.
              </p>
            </div>

            @if (error()) {
              <p role="alert" class="m3-error-banner">{{ error() }}</p>
            }

            @if (social.privacy(); as prefs) {
              <div class="flex flex-col gap-3">
                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">Discoverable in user search</span>
                    <span class="block text-xs text-on-surface-variant">
                      Allow others to find you by username or display name.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.discoverable"
                    [disabled]="busy()"
                    (change)="togglePref('discoverable', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">Allow friend requests</span>
                    <span class="block text-xs text-on-surface-variant">
                      Let other users send you new friend requests.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.allowFriendRequests"
                    [disabled]="busy()"
                    (change)="togglePref('allowFriendRequests', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">Show online status</span>
                    <span class="block text-xs text-on-surface-variant">
                      Display when you are online to friends.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.showOnlineStatus"
                    [disabled]="busy()"
                    (change)="togglePref('showOnlineStatus', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">Read receipts</span>
                    <span class="block text-xs text-on-surface-variant">
                      Symmetric: when off, you neither send nor see read receipts.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.showReadReceipts"
                    [disabled]="busy()"
                    (change)="togglePref('showReadReceipts', $any($event.target).checked)"
                  />
                </label>
              </div>
            } @else {
              <p class="text-sm text-on-surface-variant">Loading privacy preferences…</p>
            }

            <div class="border-t border-outline-variant/60 pt-5">
              <h2 class="text-lg font-semibold">Appearance</h2>
              <p class="mt-1 text-sm text-on-surface-variant">
                Choose Light, Dark, or follow your system theme.
              </p>
              <div class="mt-3 inline-flex flex-wrap gap-2" role="group" aria-label="Color theme">
                @for (option of themeOptions; track option.value) {
                  <button
                    type="button"
                    [class]="theme.mode() === option.value ? 'm3-btn-filled' : 'm3-btn-outlined'"
                    (click)="theme.setMode(option.value)"
                  >
                    {{ option.label }}
                  </button>
                }
              </div>
            </div>
          </section>
        }
        @case ('sessions') {
          <div class="veil-enter">
            <app-sessions-panel />
          </div>
        }
      }
    </div>
  `,
})
export class SettingsPage {
  protected readonly social = inject(SocialStore);
  protected readonly theme = inject(ThemeService);

  protected readonly tab = signal<SettingsTab>('profile');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly themeOptions: { value: ThemeMode; label: string }[] = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];

  protected tabClass(target: SettingsTab): string {
    return (
      'inline-flex min-h-9 cursor-pointer items-center rounded-full px-4 py-1.5 text-sm font-medium transition ' +
      (this.tab() === target
        ? 'bg-primary-container text-on-primary-container'
        : 'text-on-surface-variant hover:bg-on-surface/5')
    );
  }

  protected async togglePref(
    key: 'discoverable' | 'allowFriendRequests' | 'showOnlineStatus' | 'showReadReceipts',
    value: boolean,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.social.updatePrivacy({ [key]: value });
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not update privacy preference.'));
    } finally {
      this.busy.set(false);
    }
  }
}
