import { Component, computed, inject, signal } from '@angular/core';
import { form, FormField, required, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { I18nService } from '../core/i18n/i18n';
import { VeilLogo } from '../core/veil-logo';
import { AccountApi, accountError } from './account-api';
import { accountDestination, Auth } from './auth';

@Component({
  imports: [FormField, RouterLink, VeilLogo],
  template: `
    <div class="mx-auto flex min-h-full max-w-md flex-col justify-center px-4 py-12">
      <section class="m3-card veil-enter flex flex-col gap-5">
        <div class="flex flex-col items-start gap-3">
          <app-veil-logo size="lg" class="text-primary" />
          <div class="flex flex-col gap-1">
            <h1 class="text-2xl font-bold tracking-tight">
              {{ registration ? i18n.t('auth.registerTitle') : i18n.t('auth.signInTitle') }}
            </h1>
            <p class="text-sm text-on-surface-variant">
              {{ registration ? i18n.t('auth.registerSubtitle') : i18n.t('auth.signInSubtitle') }}
            </p>
          </div>
        </div>
        @if (!registration && auth.state() === 'unavailable') {
          <div class="m3-surface-card space-y-2">
            <p class="text-sm">{{ i18n.t('auth.sessionUnavailable') }}</p>
            <button type="button" class="m3-btn-tonal" [disabled]="busy()" (click)="restore()">
              {{ i18n.t('auth.tryRestore') }}
            </button>
          </div>
        }
        <form class="flex flex-col gap-3.5" method="post" (submit)="submit($event)">
          @if (registration) {
            <div class="flex flex-col gap-1.5">
              <label for="display-name" class="text-sm font-medium">{{
                i18n.t('auth.displayName')
              }}</label>
              <input
                id="display-name"
                class="m3-input"
                autocomplete="nickname"
                [formField]="fields.displayName"
              />
            </div>
          }
          <div class="flex flex-col gap-1.5">
            <label for="username" class="text-sm font-medium">{{ i18n.t('auth.username') }}</label>
            <input
              id="username"
              class="m3-input"
              autocomplete="username"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              [formField]="fields.username"
            />
            @if (registration) {
              <p class="text-xs text-on-surface-variant">{{ i18n.t('auth.usernameHint') }}</p>
            }
          </div>
          @if (registration) {
            <div class="flex flex-col gap-1.5">
              <label for="email" class="text-sm font-medium">{{ i18n.t('auth.emailOptional') }}</label>
              <input
                id="email"
                type="email"
                class="m3-input"
                autocomplete="email"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                aria-describedby="email-hint"
                [formField]="fields.email"
              />
              <p class="text-xs text-on-surface-variant" id="email-hint">
                {{ i18n.t('auth.emailHint') }}
              </p>
            </div>
          }
          <div class="flex flex-col gap-1.5">
            <label for="password" class="text-sm font-medium">{{ i18n.t('auth.password') }}</label>
            <div class="relative">
              <input
                id="password"
                class="m3-input pr-12"
                [type]="visible() ? 'text' : 'password'"
                [attr.autocomplete]="registration ? 'new-password' : 'current-password'"
                [attr.aria-describedby]="registration ? 'password-hint' : null"
                [formField]="fields.password"
              />
              <button
                type="button"
                class="m3-icon-btn absolute top-1/2 right-1 -translate-y-1/2"
                [attr.aria-label]="
                  visible() ? i18n.t('auth.hidePassword') : i18n.t('auth.showPassword')
                "
                [attr.aria-pressed]="visible()"
                (click)="visible.update((value) => !value)"
              >
                <span class="material-symbols-rounded" aria-hidden="true">
                  {{ visible() ? 'visibility_off' : 'visibility' }}
                </span>
              </button>
            </div>
            @if (registration) {
              <p class="text-xs text-on-surface-variant" id="password-hint">
                {{ i18n.t('auth.passwordHint') }}
              </p>
            }
          </div>
          @if (error()) {
            <p role="alert" class="m3-error-banner">{{ error() }}</p>
          }
          <button type="submit" class="m3-btn-filled w-full" [disabled]="busy()">
            {{
              busy()
                ? i18n.t('common.pleaseWait')
                : registration
                  ? i18n.t('auth.createAccount')
                  : i18n.t('auth.signIn')
            }}
          </button>
        </form>
        <div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-sm">
          <a [routerLink]="registration ? '/login' : '/register'">
            {{ registration ? i18n.t('auth.backToSignIn') : i18n.t('auth.createAnAccount') }}
          </a>
          @if (!registration) {
            <a routerLink="/forgot-password" class="text-on-surface-variant">{{
              i18n.t('auth.forgotPasswordLink')
            }}</a>
          } @else {
            <a routerLink="/" class="text-on-surface-variant">{{ i18n.t('common.backHome') }}</a>
          }
        </div>
        @if (!registration && signedIn()) {
          <div class="text-center text-sm">
            <a routerLink="/chats">{{ i18n.t('auth.continueToChats') }}</a>
          </div>
        }
      </section>
    </div>
  `,
})
export class CredentialsPage {
  protected readonly auth = inject(Auth);
  protected readonly i18n = inject(I18nService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(AccountApi);
  protected readonly registration = this.route.snapshot.data['registration'] === true;
  protected readonly busy = signal(false);
  protected readonly visible = signal(false);
  protected readonly error = signal('');
  protected readonly signedIn = computed(() => this.auth.state() === 'signedIn');
  private readonly model = signal({
    displayName: '',
    username: this.route.snapshot.queryParamMap.get('username') ?? '',
    email: '',
    password: '',
  });
  protected readonly fields = form(this.model, (path) => {
    required(path.username);
    required(path.password);
    if (this.registration) {
      validate(path.username, ({ value }) =>
        /^[a-z0-9_]{3,32}$/i.test(value().trim())
          ? null
          : { kind: 'username', message: 'Use 3–32 letters, numbers or underscores.' },
      );
      validate(path.email, ({ value }) => {
        const trimmed = value().trim();
        if (!trimmed) return null;
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
          ? null
          : { kind: 'email', message: 'Enter a valid email address.' };
      });
      validate(path.password, ({ value }) => {
        const length = Array.from(value()).length;
        return length >= 15 && length <= 128
          ? null
          : { kind: 'password', message: 'Use 15–128 characters for your password.' };
      });
      required(path.displayName);
    }
  });

  protected async restore() {
    this.busy.set(true);
    try {
      await this.auth.restore();
      if (this.signedIn()) await this.router.navigateByUrl(this.destination());
    } finally {
      this.busy.set(false);
    }
  }

  protected async submit(event: SubmitEvent) {
    event.preventDefault();
    if (this.busy()) return;
    const errors = this.fields().errorSummary();
    if (errors.length) {
      this.error.set(errors[0].message ?? 'Check the required fields.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    const { username, password, displayName, email } = this.model();
    try {
      if (this.registration) {
        const trimmedEmail = email.trim();
        const profile = await this.api.register({
          username,
          password,
          displayName,
          ...(trimmedEmail ? { email: trimmedEmail } : {}),
        });
        await this.router.navigate(['/login'], { queryParams: { username: profile.username } });
      } else {
        await this.auth.login({ username, password });
        await this.router.navigateByUrl(this.destination());
      }
    } catch (error: unknown) {
      this.error.set(accountError(error, 'Could not complete your request.'));
    } finally {
      this.model.update((model) => ({ ...model, password: '' }));
      this.busy.set(false);
    }
  }

  private destination() {
    return accountDestination(this.route.snapshot.queryParamMap.get('returnUrl'));
  }
}
