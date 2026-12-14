import { Component, DestroyRef, inject, signal } from '@angular/core';
import { form, FormField, required } from '@angular/forms/signals';
import { AccountApi, accountError } from './account-api';

@Component({
  imports: [FormField],
  template: `
    <section class="account-card">
      <h1>Profile</h1>
      @if (error()) {
        <p role="alert" class="error">{{ error() }}</p>
      }
      <p role="status">{{ status() }}</p>
      @if (loaded()) {
        <form aria-label="Profile details" method="post" (submit)="save($event)">
          <label for="profile-name">Display name</label>
          <input id="profile-name" autocomplete="nickname" [formField]="fields.displayName" />
          <label for="profile-username">Username</label>
          <input
            id="profile-username"
            autocomplete="username"
            aria-describedby="profile-username-hint"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            [formField]="fields.username"
          />
          <p class="hint" id="profile-username-hint">
            3–32 letters, numbers or underscores. Use this username to sign in.
          </p>
          <button type="submit" [disabled]="busy()">Save profile</button>
        </form>

        <form
          aria-labelledby="avatar-heading"
          method="post"
          enctype="multipart/form-data"
          (submit)="upload($event, file)"
        >
          <h2 id="avatar-heading">Avatar</h2>
          @if (avatar()) {
            <img
              class="size-24 rounded-full object-cover"
              [src]="avatar()"
              alt="Your avatar"
              width="96"
              height="96"
            />
          }
          <label for="avatar">Choose an image</label>
          <input
            #file
            id="avatar"
            name="file"
            type="file"
            accept="image/png,image/jpeg"
            aria-describedby="avatar-hint"
            required
          />
          <p class="hint" id="avatar-hint">PNG or JPEG, up to 2 MiB and 2048 × 2048 pixels.</p>
          <div class="flex flex-wrap gap-3">
            <button type="submit" [disabled]="busy()">Upload avatar</button>
            @if (hasAvatar()) {
              <button type="button" class="secondary" [disabled]="busy()" (click)="remove()">
                Remove avatar
              </button>
            }
          </div>
        </form>
      } @else if (!busy()) {
        <button type="button" (click)="load()">Try again</button>
      }
    </section>
  `,
})
export class ProfilePage {
  private readonly api = inject(AccountApi);
  private readonly destroy = inject(DestroyRef);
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
      this.status.set('Profile saved.');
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
      await this.loadAvatar();
      this.status.set('Avatar updated.');
    });
  }

  protected remove() {
    return this.work('Could not remove your avatar.', async () => {
      await this.api.removeAvatar();
      this.hasAvatar.set(false);
      this.replaceAvatar(null);
      this.status.set('Avatar removed.');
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
