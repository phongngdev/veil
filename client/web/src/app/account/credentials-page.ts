import { Component, computed, inject, signal } from '@angular/core';
import { form, FormField, required, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AccountApi, accountError } from './account-api';
import { accountDestination, Auth } from './auth';

@Component({
  imports: [FormField, RouterLink],
  template: `
    <section class="account-card">
      <h1>{{ registration ? 'Create your account' : 'Sign in' }}</h1>
      @if (!registration && auth.state() === 'unavailable') {
        <div class="notice">
          <p>Veil could not restore your session.</p>
          <button type="button" class="secondary" [disabled]="busy()" (click)="restore()">
            Try restoring session again
          </button>
        </div>
      }
      <form method="post" (submit)="submit($event)">
        @if (registration) {
          <label for="display-name">Display name</label>
          <input id="display-name" autocomplete="nickname" [formField]="fields.displayName" />
        }
        <label for="username">Username</label>
        <input
          id="username"
          autocomplete="username"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          [formField]="fields.username"
        />
        @if (registration) {
          <p class="hint">3–32 letters, numbers or underscores.</p>
        }
        <label for="password">Password</label>
        <input
          id="password"
          [type]="visible() ? 'text' : 'password'"
          [attr.autocomplete]="registration ? 'new-password' : 'current-password'"
          [attr.aria-describedby]="registration ? 'password-hint' : null"
          [formField]="fields.password"
        />
        @if (registration) {
          <p class="hint" id="password-hint">Use 15–128 characters.</p>
        }
        <button
          type="button"
          class="secondary self-start"
          (click)="visible.update((value) => !value)"
        >
          {{ visible() ? 'Hide password' : 'Show password' }}
        </button>
        @if (error()) {
          <p role="alert" class="error">{{ error() }}</p>
        }
        <button type="submit" [disabled]="busy()">
          {{ busy() ? 'Please wait…' : registration ? 'Create account' : 'Sign in' }}
        </button>
      </form>
      <a [routerLink]="registration ? '/login' : '/register'">
        {{ registration ? 'Back to sign in' : 'Create an account' }}
      </a>
      @if (!registration && signedIn()) {
        <a routerLink="/profile">Continue to your profile</a>
      }
    </section>
  `,
})
export class CredentialsPage {
  protected readonly auth = inject(Auth);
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
    const { username, password, displayName } = this.model();
    try {
      if (this.registration) {
        const profile = await this.api.register({ username, password, displayName });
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
