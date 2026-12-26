import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { I18nService } from '../core/i18n/i18n';
import { VeilLogo } from '../core/veil-logo';
import { AccountApi, accountError } from './account-api';

@Component({
  imports: [FormsModule, RouterLink, VeilLogo],
  template: `
    <div class="mx-auto flex min-h-full max-w-md flex-col justify-center px-4 py-12">
      <section class="m3-card veil-enter flex flex-col gap-5">
        <div class="flex flex-col items-start gap-3">
          <app-veil-logo size="lg" [badge]="true" />
          <div class="flex flex-col gap-1">
            <h1 class="text-2xl font-bold tracking-tight">
              {{ i18n.t('auth.forgotTitle') }}
            </h1>
            <p class="text-sm text-on-surface-variant">
              {{
                step() === 'request' ? i18n.t('auth.forgotSubtitle') : i18n.t('auth.resetSubtitle')
              }}
            </p>
          </div>
        </div>

        @if (status()) {
          <p role="status" class="m3-status-banner">{{ status() }}</p>
        }
        @if (error()) {
          <p role="alert" class="m3-error-banner">{{ error() }}</p>
        }

        @if (step() === 'request') {
          <form class="flex flex-col gap-3.5" method="post" (submit)="requestCode($event)">
            <div class="flex flex-col gap-1.5">
              <label for="reset-email" class="text-sm font-medium">{{
                i18n.t('auth.email')
              }}</label>
              <input
                id="reset-email"
                name="email"
                type="email"
                class="m3-input"
                autocomplete="email"
                autocapitalize="none"
                spellcheck="false"
                required
                [ngModel]="email()"
                (ngModelChange)="email.set($event)"
              />
            </div>
            <button type="submit" class="m3-btn-filled w-full" [disabled]="busy()">
              {{ busy() ? i18n.t('common.pleaseWait') : i18n.t('auth.sendResetCode') }}
            </button>
          </form>
        } @else {
          <form class="flex flex-col gap-3.5" method="post" (submit)="submitReset($event)">
            <div class="flex flex-col gap-1.5">
              <label for="reset-code" class="text-sm font-medium">{{
                i18n.t('auth.otpCode')
              }}</label>
              <input
                id="reset-code"
                name="code"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                pattern="[0-9]{6}"
                placeholder="123456"
                class="m3-input tracking-widest"
                required
                [ngModel]="code()"
                (ngModelChange)="code.set($event)"
              />
            </div>
            <div class="flex flex-col gap-1.5">
              <label for="reset-password" class="text-sm font-medium">{{
                i18n.t('settings.newPassword')
              }}</label>
              <input
                id="reset-password"
                name="newPassword"
                type="password"
                class="m3-input"
                autocomplete="new-password"
                aria-describedby="reset-password-hint"
                required
                [ngModel]="newPassword()"
                (ngModelChange)="newPassword.set($event)"
              />
              <p id="reset-password-hint" class="text-xs text-on-surface-variant">
                {{ i18n.t('auth.passwordHint') }}
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="submit" class="m3-btn-filled flex-1" [disabled]="busy()">
                {{ busy() ? i18n.t('common.pleaseWait') : i18n.t('auth.resetPasswordButton') }}
              </button>
              <button
                type="button"
                class="m3-btn-outlined"
                [disabled]="busy()"
                (click)="step.set('request')"
              >
                {{ i18n.t('auth.resendCode') }}
              </button>
            </div>
          </form>
        }

        <div class="flex items-center justify-between pt-1 text-sm">
          <a routerLink="/login">{{ i18n.t('auth.backToSignIn') }}</a>
        </div>
      </section>
    </div>
  `,
})
export class ForgotPasswordPage {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(AccountApi);
  private readonly router = inject(Router);

  protected readonly step = signal<'request' | 'reset'>('request');
  protected readonly email = signal('');
  protected readonly code = signal('');
  protected readonly newPassword = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');

  protected async requestCode(event: SubmitEvent) {
    event.preventDefault();
    if (this.busy()) return;
    const email = this.email().trim();
    if (!email) {
      this.error.set(this.i18n.t('auth.emailRequired'));
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    try {
      await this.api.forgotPassword(email);
      this.step.set('reset');
      this.status.set(this.i18n.t('auth.resetCodeSent'));
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not request a reset code.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async submitReset(event: SubmitEvent) {
    event.preventDefault();
    if (this.busy()) return;
    const code = this.code().trim();
    const newPassword = this.newPassword();
    if (!/^\d{6}$/.test(code)) {
      this.error.set(this.i18n.t('auth.invalidOtpFormat'));
      return;
    }
    const len = Array.from(newPassword).length;
    if (len < 15 || len > 128) {
      this.error.set(this.i18n.t('auth.passwordHint'));
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    try {
      await this.api.resetPassword(this.email().trim(), code, newPassword);
      await this.router.navigate(['/login'], { queryParams: { reset: '1' } });
    } catch (err: unknown) {
      this.error.set(accountError(err, 'Could not reset your password.'));
    } finally {
      this.newPassword.set('');
      this.busy.set(false);
    }
  }
}
