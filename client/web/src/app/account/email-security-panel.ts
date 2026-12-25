import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../core/i18n/i18n';
import { AccountApi, accountError, Profile } from './account-api';

@Component({
  selector: 'app-email-security-panel',
  imports: [FormsModule],
  template: `
    <section class="m3-card flex flex-col gap-4">
      <div>
        <h2 class="text-lg font-semibold">{{ i18n.t('profile.emailSectionTitle') }}</h2>
        <p class="mt-1 text-sm text-on-surface-variant">
          {{ i18n.t('profile.emailSectionHint') }}
        </p>
      </div>

      @if (error()) {
        <p role="alert" class="m3-error-banner">{{ error() }}</p>
      }
      @if (status()) {
        <p role="status" class="m3-status-banner">{{ status() }}</p>
      } @else {
        <p role="status" class="sr-only"></p>
      }

      @if (loaded()) {
        <div class="m3-surface-card flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex flex-col gap-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="truncate font-medium">
                {{ emailAddress() ?? i18n.t('profile.emailNotSet') }}
              </span>
              @if (emailAddress()) {
                <span
                  class="rounded-full px-2.5 py-0.5 text-xs font-medium"
                  [class]="
                    emailVerified()
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-surface-container-high text-on-surface-variant'
                  "
                >
                  {{
                    emailVerified()
                      ? i18n.t('profile.emailVerifiedBadge')
                      : i18n.t('profile.emailUnverifiedBadge')
                  }}
                </span>
              }
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            @if (emailAddress() && !emailVerified()) {
              <button
                type="button"
                class="m3-btn-filled"
                [disabled]="busy()"
                (click)="openVerifyDialog(verifyDialog)"
              >
                {{ i18n.t('profile.verifyEmail') }}
              </button>
            }
            <button
              type="button"
              class="m3-btn-outlined"
              [disabled]="busy()"
              (click)="openEmailDialog(emailDialog)"
            >
              {{ emailAddress() ? i18n.t('profile.changeEmail') : i18n.t('profile.addEmail') }}
            </button>
          </div>
        </div>

        <label class="m3-surface-card flex cursor-pointer items-center justify-between gap-4">
          <span>
            <span class="block text-sm font-medium">{{ i18n.t('profile.securityAlerts') }}</span>
            <span class="block text-xs text-on-surface-variant">
              {{ i18n.t('profile.securityAlertsHint') }}
            </span>
          </span>
          <input
            type="checkbox"
            class="size-5 accent-primary"
            [checked]="securityAlertsEnabled()"
            [disabled]="busy()"
            (change)="toggleSecurityAlerts($any($event.target).checked)"
          />
        </label>
      } @else if (!busy()) {
        <button type="button" class="m3-btn-tonal self-start" (click)="load()">
          {{ i18n.t('common.tryAgain') }}
        </button>
      }

      <dialog
        #emailDialog
        closedby="any"
        aria-labelledby="manage-email-heading"
        class="m3-dialog w-full max-w-md"
        (click)="onBackdropClick($event, emailDialog)"
      >
        <div class="flex flex-col gap-4">
          <div class="flex items-start justify-between gap-3">
            <h3 id="manage-email-heading" class="text-lg font-semibold">
              {{ i18n.t('profile.manageEmailTitle') }}
            </h3>
            <button
              type="button"
              class="m3-icon-btn -mt-1 -mr-2"
              [attr.aria-label]="i18n.t('common.close')"
              (click)="emailDialog.close()"
            >
              <span class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>

          @if (dialogError()) {
            <p role="alert" class="m3-error-banner">{{ dialogError() }}</p>
          }

          <form
            class="flex flex-col gap-4"
            method="post"
            (submit)="saveEmail($event, emailDialog, verifyDialog)"
          >
            <div class="flex flex-col gap-1.5">
              <label for="security-email" class="text-sm font-medium">{{
                i18n.t('auth.email')
              }}</label>
              <input
                id="security-email"
                name="email"
                type="email"
                class="m3-input"
                autocomplete="email"
                autocapitalize="none"
                spellcheck="false"
                [ngModel]="emailInput()"
                (ngModelChange)="emailInput.set($event)"
              />
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              @if (emailAddress()) {
                <button
                  type="button"
                  class="m3-btn-outlined"
                  [disabled]="busy()"
                  (click)="removeEmail(emailDialog)"
                >
                  {{ i18n.t('profile.removeEmail') }}
                </button>
              } @else {
                <span></span>
              }
              <div class="flex flex-wrap gap-2">
                <button type="button" class="m3-btn-text" (click)="emailDialog.close()">
                  {{ i18n.t('common.cancel') }}
                </button>
                <button type="submit" class="m3-btn-filled" [disabled]="busy()">
                  {{ i18n.t('profile.saveEmail') }}
                </button>
              </div>
            </div>
          </form>
        </div>
      </dialog>

      <dialog
        #verifyDialog
        closedby="any"
        aria-labelledby="verify-email-heading"
        class="m3-dialog w-full max-w-md"
        (click)="onBackdropClick($event, verifyDialog)"
      >
        <div class="flex flex-col gap-4">
          <div class="flex items-start justify-between gap-3">
            <h3 id="verify-email-heading" class="text-lg font-semibold">
              {{ i18n.t('profile.verifyTitle') }}
            </h3>
            <button
              type="button"
              class="m3-icon-btn -mt-1 -mr-2"
              [attr.aria-label]="i18n.t('common.close')"
              (click)="verifyDialog.close()"
            >
              <span class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>

          @if (verifyError()) {
            <p role="alert" class="m3-error-banner">{{ verifyError() }}</p>
          }
          @if (verifyStatus()) {
            <p role="status" class="m3-status-banner">{{ verifyStatus() }}</p>
          }

          <form
            class="flex flex-col gap-4"
            method="post"
            (submit)="verifyEmail($event, verifyDialog)"
          >
            <div class="flex flex-col gap-1.5">
              <label for="security-email-otp" class="text-sm font-medium">{{
                i18n.t('auth.otpCode')
              }}</label>
              <input
                id="security-email-otp"
                name="otp"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                pattern="[0-9]{6}"
                placeholder="123456"
                class="m3-input w-44 tracking-widest"
                [ngModel]="otpCode()"
                (ngModelChange)="otpCode.set($event)"
              />
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                class="m3-btn-tonal"
                [disabled]="busy()"
                (click)="resendCode()"
              >
                {{ i18n.t('auth.resendCode') }}
              </button>
              <div class="flex flex-wrap gap-2">
                <button type="button" class="m3-btn-text" (click)="verifyDialog.close()">
                  {{ i18n.t('common.cancel') }}
                </button>
                <button type="submit" class="m3-btn-filled" [disabled]="busy()">
                  {{ i18n.t('profile.verifyEmail') }}
                </button>
              </div>
            </div>
          </form>
        </div>
      </dialog>
    </section>
  `,
})
export class EmailSecurityPanel {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(AccountApi);

  protected readonly busy = signal(false);
  protected readonly loaded = signal(false);
  protected readonly emailAddress = signal<string | null>(null);
  protected readonly emailInput = signal('');
  protected readonly emailVerified = signal(false);
  protected readonly securityAlertsEnabled = signal(true);
  protected readonly otpCode = signal('');
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly dialogError = signal('');
  protected readonly verifyError = signal('');
  protected readonly verifyStatus = signal('');

  constructor() {
    const cached = this.api.currentProfile();
    if (cached) {
      this.applyState(cached);
      this.loaded.set(true);
    } else {
      void this.load();
    }
  }

  protected load() {
    return this.work('Could not load your profile.', this.error, async () => {
      const profile = await this.api.profile();
      this.applyState(profile);
      this.loaded.set(true);
    });
  }

  protected openEmailDialog(dialog: HTMLDialogElement) {
    this.emailInput.set(this.emailAddress() ?? '');
    this.dialogError.set('');
    this.error.set('');
    this.status.set('');
    dialog.showModal();
  }

  protected openVerifyDialog(dialog: HTMLDialogElement) {
    this.otpCode.set('');
    this.verifyError.set('');
    this.verifyStatus.set('');
    this.error.set('');
    this.status.set('');
    dialog.showModal();
  }

  protected saveEmail(
    event: SubmitEvent,
    emailDialog: HTMLDialogElement,
    verifyDialog: HTMLDialogElement,
  ) {
    event.preventDefault();
    const email = this.emailInput().trim();
    if (!email) {
      this.dialogError.set(this.i18n.t('auth.emailRequired'));
      return Promise.resolve();
    }
    return this.work('Could not update your email.', this.dialogError, async () => {
      const profile = await this.api.setEmail(email);
      this.applyState(profile);
      this.otpCode.set('');
      emailDialog.close();
      this.status.set(this.i18n.t('profile.emailUpdated'));
      if (!profile.emailVerified) {
        this.verifyError.set('');
        this.verifyStatus.set(this.i18n.t('profile.emailUpdated'));
        verifyDialog.showModal();
      }
    });
  }

  protected removeEmail(emailDialog: HTMLDialogElement) {
    return this.work('Could not remove your email.', this.dialogError, async () => {
      const profile = await this.api.removeEmail();
      this.applyState(profile);
      this.otpCode.set('');
      emailDialog.close();
      this.status.set(this.i18n.t('profile.emailRemoved'));
    });
  }

  protected resendCode() {
    return this.work('Could not resend verification code.', this.verifyError, async () => {
      await this.api.resendEmailCode();
      this.verifyStatus.set(this.i18n.t('profile.codeResent'));
    });
  }

  protected verifyEmail(event: SubmitEvent, verifyDialog: HTMLDialogElement) {
    event.preventDefault();
    const code = this.otpCode().trim();
    if (!/^\d{6}$/.test(code)) {
      this.verifyError.set(this.i18n.t('auth.invalidOtpFormat'));
      return Promise.resolve();
    }
    return this.work('Could not verify your email.', this.verifyError, async () => {
      const profile = await this.api.verifyEmail(code);
      this.applyState(profile);
      this.otpCode.set('');
      verifyDialog.close();
      this.status.set(this.i18n.t('profile.emailVerified'));
    });
  }

  protected toggleSecurityAlerts(enabled: boolean) {
    return this.work('Could not update security alert preferences.', this.error, async () => {
      const profile = await this.api.setSecurityAlerts(enabled);
      this.applyState(profile);
      this.status.set(this.i18n.t('profile.alertsUpdated'));
    });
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

  private applyState(profile: Profile) {
    this.emailAddress.set(profile.email ?? null);
    this.emailInput.set(profile.email ?? '');
    this.emailVerified.set(profile.emailVerified ?? false);
    this.securityAlertsEnabled.set(profile.securityAlertsEnabled ?? true);
  }

  private async work(
    fallback: string,
    targetError: ReturnType<typeof signal<string>>,
    operation: () => Promise<void>,
  ) {
    if (this.busy()) return;
    this.busy.set(true);
    targetError.set('');
    try {
      await operation();
    } catch (error: unknown) {
      targetError.set(accountError(error, fallback));
    } finally {
      this.busy.set(false);
    }
  }
}
