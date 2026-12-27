import { Component, inject, signal } from '@angular/core';
import { AiApi, AiStatusView } from '../core/ai-api';
import { TranslationKey } from '../core/i18n/en';
import { I18nService, Locale } from '../core/i18n/i18n';
import { NotificationPreferences } from '../core/notification-api';
import { NotificationService } from '../core/notification-service';
import { THEME_PALETTES, ThemeMode, ThemePalette, ThemeService } from '../core/theme';
import { AvatarVisibility, ContactPermission } from '../social/social-api';
import { SocialStore } from '../social/social-store';
import { AccountApi, accountError } from './account-api';
import { EmailSecurityPanel } from './email-security-panel';
import { ProfilePage } from './profile-page';
import { SessionsPage } from './sessions-page';

type SettingsTab = 'profile' | 'privacy' | 'notifications' | 'appearance' | 'sessions';

@Component({
  imports: [ProfilePage, SessionsPage, EmailSecurityPanel],
  template: `
    <div class="mx-auto flex h-full w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6">
      <header>
        <h1 class="text-2xl font-bold tracking-tight">{{ i18n.t('settings.title') }}</h1>
        <p class="text-sm text-on-surface-variant">{{ i18n.t('settings.subtitle') }}</p>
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
          {{ i18n.t('settings.tabProfile') }}
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'privacy'"
          [class]="tabClass('privacy')"
          (click)="tab.set('privacy')"
        >
          {{ i18n.t('settings.tabPrivacy') }}
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'notifications'"
          [class]="tabClass('notifications')"
          (click)="tab.set('notifications')"
        >
          {{ i18n.t('settings.tabNotifications') }}
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'appearance'"
          [class]="tabClass('appearance')"
          (click)="tab.set('appearance')"
        >
          {{ i18n.t('settings.tabAppearance') }}
        </button>
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === 'sessions'"
          [class]="tabClass('sessions')"
          (click)="tab.set('sessions')"
        >
          {{ i18n.t('settings.tabSessions') }}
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
              <h2 class="text-lg font-semibold">{{ i18n.t('settings.privacyTitle') }}</h2>
              <p class="mt-1 text-sm text-on-surface-variant">
                {{ i18n.t('settings.privacySubtitle') }}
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
                    <span class="block font-medium">{{ i18n.t('settings.discoverable') }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.discoverableHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.discoverable"
                    (change)="togglePref('discoverable', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{
                      i18n.t('settings.allowFriendRequests')
                    }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.allowFriendRequestsHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.allowFriendRequests"
                    (change)="togglePref('allowFriendRequests', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{ i18n.t('settings.showOnlineStatus') }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.showOnlineStatusHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.showOnlineStatus"
                    (change)="togglePref('showOnlineStatus', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{ i18n.t('settings.readReceipts') }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.readReceiptsHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.showReadReceipts"
                    (change)="togglePref('showReadReceipts', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{
                      i18n.t('settings.showTypingIndicators')
                    }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.showTypingIndicatorsHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.showTypingIndicators"
                    (change)="togglePref('showTypingIndicators', $any($event.target).checked)"
                  />
                </label>

                <label class="m3-surface-card flex flex-wrap items-center justify-between gap-4">
                  <span>
                    <span class="block font-medium">{{ i18n.t('settings.avatarVisibility') }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.avatarVisibilityHint') }}
                    </span>
                  </span>
                  <select
                    class="m3-input w-auto min-w-36"
                    [value]="prefs.avatarVisibility"
                    (change)="
                      setAvatarVisibility($any($event.target).value)
                    "
                  >
                    <option value="everyone">{{ i18n.t('settings.optionEveryone') }}</option>
                    <option value="friends">{{ i18n.t('settings.optionFriends') }}</option>
                    <option value="nobody">{{ i18n.t('settings.optionNobody') }}</option>
                  </select>
                </label>

                <label class="m3-surface-card flex flex-wrap items-center justify-between gap-4">
                  <span>
                    <span class="block font-medium">{{ i18n.t('settings.callPermission') }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.callPermissionHint') }}
                    </span>
                  </span>
                  <select
                    class="m3-input w-auto min-w-36"
                    [value]="prefs.callPermission"
                    (change)="setContactPermission('callPermission', $any($event.target).value)"
                  >
                    <option value="friends">{{ i18n.t('settings.optionFriends') }}</option>
                    <option value="nobody">{{ i18n.t('settings.optionNobody') }}</option>
                  </select>
                </label>

                <label class="m3-surface-card flex flex-wrap items-center justify-between gap-4">
                  <span>
                    <span class="block font-medium">{{
                      i18n.t('settings.groupInvitePermission')
                    }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.groupInvitePermissionHint') }}
                    </span>
                  </span>
                  <select
                    class="m3-input w-auto min-w-36"
                    [value]="prefs.groupInvitePermission"
                    (change)="
                      setContactPermission('groupInvitePermission', $any($event.target).value)
                    "
                  >
                    <option value="friends">{{ i18n.t('settings.optionFriends') }}</option>
                    <option value="nobody">{{ i18n.t('settings.optionNobody') }}</option>
                  </select>
                </label>
              </div>

              <div class="border-t border-outline-variant/60 pt-5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 class="text-base font-semibold">{{ i18n.t('ai.settingsTitle') }}</h3>
                    <p class="mt-0.5 text-xs text-on-surface-variant">
                      {{ i18n.t('ai.settingsSubtitle') }}
                    </p>
                  </div>
                  @if (aiStatus(); as st) {
                    @if (st.available) {
                      <span
                        class="inline-flex items-center gap-1 rounded-full bg-secondary-container px-2.5 py-1 text-[11px] font-medium text-on-secondary-container"
                      >
                        <span
                          class="material-symbols-rounded"
                          style="font-size: 14px"
                          aria-hidden="true"
                        >
                          {{ st.providerMode === 'local' ? 'memory' : 'cloud' }}
                        </span>
                        {{
                          st.providerMode === 'local'
                            ? i18n.t('ai.providerLocal', { model: st.model })
                            : i18n.t('ai.providerExternal', { model: st.model })
                        }}
                      </span>
                    } @else {
                      <span
                        class="rounded-full bg-surface-container px-2.5 py-1 text-[11px] text-on-surface-variant"
                      >
                        {{ i18n.t('ai.serverDisabled') }}
                      </span>
                    }
                  }
                </div>

                <div class="mt-3 flex flex-col gap-3">
                  <label
                    class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                  >
                    <span>
                      <span class="block font-medium">{{ i18n.t('ai.consentMaster') }}</span>
                      <span class="block text-xs text-on-surface-variant">
                        {{ i18n.t('ai.consentMasterHint') }}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      class="size-5 accent-primary"
                      [checked]="prefs.aiEnabled"
                      (change)="toggleAiPref('aiEnabled', $any($event.target).checked)"
                    />
                  </label>

                  <label
                    class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                    [class.opacity-60]="!prefs.aiEnabled"
                  >
                    <span>
                      <span class="block font-medium">{{ i18n.t('ai.consentTranslation') }}</span>
                      <span class="block text-xs text-on-surface-variant">
                        {{ i18n.t('ai.consentTranslationHint') }}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      class="size-5 accent-primary"
                      [disabled]="!prefs.aiEnabled"
                      [checked]="prefs.aiTranslationEnabled"
                      (change)="
                        toggleAiPref('aiTranslationEnabled', $any($event.target).checked)
                      "
                    />
                  </label>

                  <label
                    class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                    [class.opacity-60]="!prefs.aiEnabled"
                  >
                    <span>
                      <span class="block font-medium">{{
                        i18n.t('ai.consentSummarization')
                      }}</span>
                      <span class="block text-xs text-on-surface-variant">
                        {{ i18n.t('ai.consentSummarizationHint') }}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      class="size-5 accent-primary"
                      [disabled]="!prefs.aiEnabled"
                      [checked]="prefs.aiSummarizationEnabled"
                      (change)="
                        toggleAiPref('aiSummarizationEnabled', $any($event.target).checked)
                      "
                    />
                  </label>

                  <label
                    class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                    [class.opacity-60]="!prefs.aiEnabled"
                  >
                    <span>
                      <span class="block font-medium">{{ i18n.t('ai.consentAssistant') }}</span>
                      <span class="block text-xs text-on-surface-variant">
                        {{ i18n.t('ai.consentAssistantHint') }}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      class="size-5 accent-primary"
                      [disabled]="!prefs.aiEnabled"
                      [checked]="prefs.aiAssistantEnabled"
                      (change)="toggleAiPref('aiAssistantEnabled', $any($event.target).checked)"
                    />
                  </label>

                  <p class="px-1 text-xs text-on-surface-variant">
                    {{ i18n.t('ai.e2eeNote') }}
                  </p>
                </div>
              </div>
            } @else {
              <p class="text-sm text-on-surface-variant">{{ i18n.t('settings.loadingPrivacy') }}</p>
            }
          </section>
        }
        @case ('notifications') {
          <section class="m3-card veil-enter flex flex-col gap-6">
            <div>
              <h2 class="text-lg font-semibold">{{ i18n.t('settings.notificationsTitle') }}</h2>
              <p class="mt-1 text-sm text-on-surface-variant">
                {{ i18n.t('settings.notificationsSubtitle') }}
              </p>
            </div>

            <div class="m3-surface-card flex flex-wrap items-center justify-between gap-4">
              <span>
                <span class="block font-medium">{{
                  i18n.t('settings.browserNotificationsTitle')
                }}</span>
                <span class="block text-xs text-on-surface-variant">
                  {{ browserPermissionHint() }}
                </span>
              </span>
              @if (notifications.permission() === 'default') {
                <button
                  type="button"
                  class="m3-btn-tonal"
                  (click)="enableBrowserNotifications()"
                >
                  {{ i18n.t('settings.enableBrowserNotifications') }}
                </button>
              }
            </div>

            @if (notifError()) {
              <p role="alert" class="m3-error-banner">{{ notifError() }}</p>
            }

            @if (notifications.preferences(); as prefs) {
              <div class="flex flex-col gap-3">
                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{ i18n.t('settings.notifMessages') }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.notifMessagesHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.messagesEnabled"
                    (change)="toggleNotifPref('messagesEnabled', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{
                      i18n.t('settings.notifFriendRequests')
                    }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.notifFriendRequestsHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.friendRequestsEnabled"
                    (change)="
                      toggleNotifPref('friendRequestsEnabled', $any($event.target).checked)
                    "
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{ i18n.t('settings.notifCalls') }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.notifCallsHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.callsEnabled"
                    (change)="toggleNotifPref('callsEnabled', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{ i18n.t('settings.notifSound') }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.notifSoundHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.soundEnabled"
                    (change)="toggleNotifPref('soundEnabled', $any($event.target).checked)"
                  />
                </label>

                <label
                  class="m3-surface-card flex cursor-pointer items-center justify-between gap-4"
                >
                  <span>
                    <span class="block font-medium">{{
                      i18n.t('settings.notifShowPreview')
                    }}</span>
                    <span class="block text-xs text-on-surface-variant">
                      {{ i18n.t('settings.notifShowPreviewHint') }}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    class="size-5 accent-primary"
                    [checked]="prefs.showPreview"
                    (change)="toggleNotifPref('showPreview', $any($event.target).checked)"
                  />
                </label>
              </div>
            } @else {
              <p class="text-sm text-on-surface-variant">
                {{ i18n.t('settings.loadingNotifications') }}
              </p>
            }
          </section>
        }
        @case ('appearance') {
          <section class="m3-card veil-enter flex flex-col gap-6">
            <div>
              <h2 class="text-lg font-semibold">{{ i18n.t('settings.paletteTitle') }}</h2>
              <p class="mt-1 text-sm text-on-surface-variant">
                {{ i18n.t('settings.paletteSubtitle') }}
              </p>
              <div
                class="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3"
                role="radiogroup"
                [attr.aria-label]="i18n.t('settings.paletteTitle')"
              >
                @for (option of palettes; track option.id) {
                  <button
                    type="button"
                    role="radio"
                    [attr.aria-checked]="theme.palette() === option.id"
                    [class]="
                      'flex cursor-pointer items-center gap-3 rounded-2xl border p-3 text-left text-sm font-medium transition duration-150 motion-safe:active:scale-[0.98] ' +
                      (theme.palette() === option.id
                        ? 'border-primary bg-secondary-container text-on-secondary-container'
                        : 'border-outline-variant/60 bg-surface-low text-on-surface hover:border-outline')
                    "
                    (click)="theme.setPalette(option.id)"
                  >
                    <span
                      class="size-6 shrink-0 rounded-full border border-outline-variant/60"
                      [style.background-color]="
                        theme.resolved() === 'dark' ? option.swatchDark : option.swatchLight
                      "
                      aria-hidden="true"
                    ></span>
                    <span class="truncate">{{ paletteLabel(option.id) }}</span>
                  </button>
                }
              </div>
            </div>

            <div class="border-t border-outline-variant/60 pt-5">
              <h2 class="text-lg font-semibold">{{ i18n.t('settings.appearanceTitle') }}</h2>
              <p class="mt-1 text-sm text-on-surface-variant">
                {{ i18n.t('settings.appearanceSubtitle') }}
              </p>
              <div class="mt-3 inline-flex flex-wrap gap-2" role="group" aria-label="Color theme">
                @for (option of themeOptions; track option.value) {
                  <button
                    type="button"
                    [class]="theme.mode() === option.value ? 'm3-btn-filled' : 'm3-btn-outlined'"
                    (click)="theme.setMode(option.value)"
                  >
                    {{ themeLabel(option.value) }}
                  </button>
                }
              </div>
            </div>

            <div class="border-t border-outline-variant/60 pt-5">
              <h2 class="text-lg font-semibold">{{ i18n.t('settings.languageTitle') }}</h2>
              <p class="mt-1 text-sm text-on-surface-variant">
                {{ i18n.t('settings.languageSubtitle') }}
              </p>
              <div
                class="mt-3 inline-flex flex-wrap gap-2"
                role="group"
                [attr.aria-label]="i18n.t('nav.language')"
              >
                @for (option of languageOptions; track option.value) {
                  <button
                    type="button"
                    [class]="i18n.locale() === option.value ? 'm3-btn-filled' : 'm3-btn-outlined'"
                    (click)="i18n.setLocale(option.value)"
                  >
                    {{ option.label }}
                  </button>
                }
              </div>
            </div>
          </section>
        }
        @case ('sessions') {
          <div class="veil-enter flex flex-col gap-5">
            <app-email-security-panel />
            <section class="m3-card flex flex-col gap-4">
              <div>
                <h2 class="text-lg font-semibold">{{ i18n.t('settings.passwordTitle') }}</h2>
                <p class="mt-1 text-sm text-on-surface-variant">
                  {{ i18n.t('settings.passwordSubtitle') }}
                </p>
              </div>
              @if (passwordError()) {
                <p role="alert" class="m3-error-banner">{{ passwordError() }}</p>
              }
              @if (passwordStatus()) {
                <p role="status" class="m3-status-banner">{{ passwordStatus() }}</p>
              }
              <form class="flex flex-col gap-3" (submit)="submitPassword($event)">
                <label class="flex flex-col gap-1">
                  <span class="text-sm font-medium">{{ i18n.t('settings.currentPassword') }}</span>
                  <input
                    type="password"
                    name="currentPassword"
                    autocomplete="current-password"
                    class="m3-input"
                    [value]="currentPassword()"
                    (input)="currentPassword.set($any($event.target).value)"
                    required
                  />
                </label>
                <label class="flex flex-col gap-1">
                  <span class="text-sm font-medium">{{ i18n.t('settings.newPassword') }}</span>
                  <input
                    type="password"
                    name="newPassword"
                    autocomplete="new-password"
                    class="m3-input"
                    minlength="15"
                    maxlength="128"
                    [value]="newPassword()"
                    (input)="newPassword.set($any($event.target).value)"
                    required
                  />
                  <span class="text-xs text-on-surface-variant">
                    {{ i18n.t('settings.newPasswordHint') }}
                  </span>
                </label>
                <button
                  type="submit"
                  class="m3-btn-filled self-start"
                  [disabled]="passwordBusy() || !currentPassword() || newPassword().length < 15"
                >
                  {{ i18n.t('settings.updatePassword') }}
                </button>
              </form>
            </section>
            <app-sessions-panel />
          </div>
        }
      }
    </div>
  `,
})
export class SettingsPage {
  protected readonly social = inject(SocialStore);
  protected readonly notifications = inject(NotificationService);
  protected readonly theme = inject(ThemeService);
  protected readonly i18n = inject(I18nService);
  private readonly accountApi = inject(AccountApi);
  private readonly aiApi = inject(AiApi);

  protected readonly aiStatus = signal<AiStatusView | null>(null);
  protected readonly tab = signal<SettingsTab>('profile');

  constructor() {
    void this.loadAiStatus();
  }
  protected readonly error = signal('');
  protected readonly notifError = signal('');
  protected readonly currentPassword = signal('');
  protected readonly newPassword = signal('');
  protected readonly passwordBusy = signal(false);
  protected readonly passwordError = signal('');
  protected readonly passwordStatus = signal('');

  protected readonly palettes = THEME_PALETTES;

  protected readonly themeOptions: { value: ThemeMode }[] = [
    { value: 'system' },
    { value: 'schedule' },
    { value: 'light' },
    { value: 'dark' },
  ];

  protected readonly languageOptions: { value: Locale; label: string }[] = [
    { value: 'en', label: 'English' },
    { value: 'vi', label: 'Tiếng Việt' },
  ];

  protected themeLabel(mode: ThemeMode): string {
    if (mode === 'light') return this.i18n.t('settings.themeLight');
    if (mode === 'dark') return this.i18n.t('settings.themeDark');
    if (mode === 'schedule') return this.i18n.t('settings.themeSchedule');
    return this.i18n.t('settings.themeSystem');
  }

  protected paletteLabel(id: ThemePalette): string {
    return this.i18n.t(`settings.palette.${id}` as TranslationKey);
  }

  protected tabClass(target: SettingsTab): string {
    return (
      'inline-flex min-h-9 cursor-pointer items-center rounded-full px-4 py-1.5 text-sm font-medium transition ' +
      (this.tab() === target
        ? 'bg-primary-container text-on-primary-container'
        : 'text-on-surface-variant hover:bg-on-surface/5')
    );
  }

  protected async togglePref(
    key:
      | 'discoverable'
      | 'allowFriendRequests'
      | 'showOnlineStatus'
      | 'showReadReceipts'
      | 'showTypingIndicators',
    value: boolean,
  ): Promise<void> {
    this.error.set('');
    try {
      await this.social.updatePrivacy({ [key]: value });
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not update privacy preference.'));
    }
  }

  protected async toggleAiPref(
    key: 'aiEnabled' | 'aiTranslationEnabled' | 'aiSummarizationEnabled' | 'aiAssistantEnabled',
    value: boolean,
  ): Promise<void> {
    this.error.set('');
    try {
      await this.social.updatePrivacy({ [key]: value });
      void this.loadAiStatus();
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not update AI privacy preference.'));
    }
  }

  private async loadAiStatus(): Promise<void> {
    try {
      this.aiStatus.set(await this.aiApi.status());
    } catch {
      this.aiStatus.set(null);
    }
  }

  protected async setAvatarVisibility(value: AvatarVisibility): Promise<void> {
    this.error.set('');
    try {
      await this.social.updatePrivacy({ avatarVisibility: value });
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not update privacy preference.'));
    }
  }

  protected async setContactPermission(
    key: 'callPermission' | 'groupInvitePermission',
    value: ContactPermission,
  ): Promise<void> {
    this.error.set('');
    try {
      await this.social.updatePrivacy({ [key]: value });
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not update privacy preference.'));
    }
  }

  protected async submitPassword(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (this.passwordBusy()) return;
    this.passwordBusy.set(true);
    this.passwordError.set('');
    this.passwordStatus.set('');
    try {
      await this.accountApi.changePassword(this.currentPassword(), this.newPassword());
      this.currentPassword.set('');
      this.newPassword.set('');
      this.passwordStatus.set(this.i18n.t('settings.passwordUpdated'));
    } catch (err: unknown) {
      this.passwordError.set(accountError(err, 'Could not update password.'));
    } finally {
      this.passwordBusy.set(false);
    }
  }

  protected browserPermissionHint(): string {
    switch (this.notifications.permission()) {
      case 'granted':
        return this.i18n.t('settings.browserPermissionGranted');
      case 'denied':
        return this.i18n.t('settings.browserPermissionDenied');
      case 'unsupported':
        return this.i18n.t('settings.browserPermissionUnsupported');
      default:
        return this.i18n.t('settings.browserPermissionDefault');
    }
  }

  protected async enableBrowserNotifications(): Promise<void> {
    await this.notifications.requestPermission();
  }

  protected async toggleNotifPref(
    key: keyof NotificationPreferences,
    value: boolean,
  ): Promise<void> {
    this.notifError.set('');
    try {
      await this.notifications.updatePreferences({ [key]: value });
    } catch (err: unknown) {
      this.notifError.set(accountError(err, 'Could not update notification preference.'));
    }
  }
}
