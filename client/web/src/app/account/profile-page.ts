import { Component, DestroyRef, inject, signal } from '@angular/core';
import { form, FormField, required } from '@angular/forms/signals';
import { AvatarCache } from '../core/avatar-cache';
import { I18nService } from '../core/i18n/i18n';
import { AccountApi, accountError } from './account-api';

@Component({
  selector: 'app-profile-panel',
  imports: [FormField],
  template: `
    <section class="m3-card flex flex-col gap-5">
      <h2 class="text-xl font-bold tracking-tight">{{ i18n.t('profile.title') }}</h2>
      @if (error()) {
        <p role="alert" class="m3-error-banner">{{ error() }}</p>
      }
      @if (status()) {
        <p role="status" class="m3-status-banner">{{ status() }}</p>
      } @else {
        <p role="status" class="sr-only"></p>
      }
      @if (loaded()) {
        <form
          aria-label="Profile details"
          class="flex flex-col gap-3.5"
          method="post"
          (submit)="save($event)"
        >
          <div class="flex flex-col gap-1.5">
            <label for="profile-name" class="text-sm font-medium">{{
              i18n.t('profile.displayName')
            }}</label>
            <input
              id="profile-name"
              class="m3-input"
              autocomplete="nickname"
              [formField]="fields.displayName"
            />
          </div>
          <div class="flex flex-col gap-1.5">
            <label for="profile-username" class="text-sm font-medium">{{
              i18n.t('profile.username')
            }}</label>
            <input
              id="profile-username"
              class="m3-input"
              autocomplete="username"
              aria-describedby="profile-username-hint"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              [formField]="fields.username"
            />
            <p class="text-xs text-on-surface-variant" id="profile-username-hint">
              {{ i18n.t('profile.usernameHint') }}
            </p>
          </div>
          <button type="submit" class="m3-btn-filled self-start" [disabled]="busy()">
            {{ i18n.t('profile.saveProfile') }}
          </button>
        </form>

        <form
          aria-labelledby="avatar-heading"
          class="flex flex-col gap-3.5 border-t border-outline-variant/60 pt-5"
          method="post"
          enctype="multipart/form-data"
          (submit)="upload($event, file)"
        >
          <h3 id="avatar-heading" class="text-base font-semibold">
            {{ i18n.t('profile.avatar') }}
          </h3>
          @if (avatar()) {
            <img
              class="size-24 rounded-full object-cover"
              [src]="avatar()"
              alt="Your avatar"
              width="96"
              height="96"
            />
          }
          <label for="avatar" class="text-sm font-medium">{{
            i18n.t('profile.chooseImage')
          }}</label>
          <input
            #file
            id="avatar"
            name="file"
            type="file"
            class="m3-input"
            accept="image/png,image/jpeg"
            aria-describedby="avatar-hint"
            required
          />
          <p class="text-xs text-on-surface-variant" id="avatar-hint">
            {{ i18n.t('profile.avatarHint') }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button type="submit" class="m3-btn-filled" [disabled]="busy()">
              {{ i18n.t('profile.uploadAvatar') }}
            </button>
            @if (hasAvatar()) {
              <button type="button" class="m3-btn-outlined" [disabled]="busy()" (click)="remove()">
                {{ i18n.t('profile.removeAvatar') }}
              </button>
            }
          </div>
        </form>
      } @else if (!busy()) {
        <button type="button" class="m3-btn-tonal self-start" (click)="load()">
          {{ i18n.t('common.tryAgain') }}
        </button>
      }
    </section>
  `,
})
export class ProfilePage {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(AccountApi);
  private readonly avatars = inject(AvatarCache);
  private readonly destroy = inject(DestroyRef);
  private readonly userId = signal<string | null>(null);
  private readonly model = signal({ displayName: '', username: '' });
  protected readonly fields = form(this.model, (path) => {
    required(path.displayName);
    required(path.username);
  });
  protected readonly busy = signal(false);
  protected readonly loaded = signal(false);
  protected readonly hasAvatar = signal(false);
  protected readonly avatar = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly status = signal('');

  constructor() {
    this.destroy.onDestroy(() => this.replaceAvatar(null));
    void this.load();
  }

  protected load() {
    return this.work('Could not load your profile.', async () => {
      const profile = await this.api.profile();
      this.userId.set(profile.id);
      this.model.set({ username: profile.username, displayName: profile.displayName });
      this.hasAvatar.set(profile.hasAvatar);
      this.loaded.set(true);
      if (profile.hasAvatar) await this.loadAvatar();
    });
  }

  protected save(event: SubmitEvent) {
    event.preventDefault();
    return this.work('Could not save your profile.', async () => {
      const profile = await this.api.update(this.model());
      this.model.set({ username: profile.username, displayName: profile.displayName });
      this.status.set(this.i18n.t('profile.saved'));
    });
  }

  protected upload(event: SubmitEvent, input: HTMLInputElement) {
    event.preventDefault();
    const file = input.files?.item(0);
    if (!file) return;
    return this.work('Could not upload your avatar.', async () => {
      await this.api.upload(file);
      this.hasAvatar.set(true);
      input.value = '';
      if (this.userId()) this.avatars.invalidate(this.userId()!);
      await this.loadAvatar();
      this.status.set(this.i18n.t('profile.avatarUpdated'));
    });
  }

  protected remove() {
    return this.work('Could not remove your avatar.', async () => {
      await this.api.removeAvatar();
      this.hasAvatar.set(false);
      if (this.userId()) this.avatars.invalidate(this.userId()!);
      this.replaceAvatar(null);
      this.status.set(this.i18n.t('profile.avatarRemoved'));
    });
  }

  private async loadAvatar() {
    const image = await this.api.avatar();
    if (!this.destroy.destroyed) this.replaceAvatar(URL.createObjectURL(image));
  }

  private replaceAvatar(url: string | null) {
    const previous = this.avatar();
    if (previous) URL.revokeObjectURL(previous);
    this.avatar.set(url);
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
