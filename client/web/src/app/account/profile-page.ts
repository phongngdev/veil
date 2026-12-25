import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { form, FormField, required } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { AvatarCache } from '../core/avatar-cache';
import { I18nService } from '../core/i18n/i18n';
import { AccountApi, accountError } from './account-api';

@Component({
  selector: 'app-profile-panel',
  imports: [FormField, RouterLink],
  template: `
    <section class="m3-card flex flex-col gap-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-xl font-bold tracking-tight">{{ i18n.t('profile.title') }}</h2>
        @if (loaded()) {
          <div class="flex flex-wrap items-center gap-2">
            @if (username()) {
              <a [routerLink]="['/users', username()]" class="m3-btn-outlined no-underline">
                {{ i18n.t('profile.viewProfile') }}
              </a>
            }
            <button
              type="button"
              class="m3-btn-tonal"
              [disabled]="busy()"
              (click)="openEditDialog(editDialog)"
            >
              {{ i18n.t('profile.editProfile') }}
            </button>
          </div>
        }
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
        <div class="overflow-hidden rounded-2xl border border-outline-variant/50 bg-surface-low">
          <div
            class="h-24 w-full bg-gradient-to-br from-primary-container via-secondary-container to-surface-high"
          >
            @if (banner()) {
              <img [src]="banner()" alt="" class="h-full w-full object-cover" />
            }
          </div>
          <div class="flex flex-col gap-2 px-4 pb-4">
            <div class="-mt-8 flex items-end gap-3">
              @if (avatar()) {
                <img
                  class="size-16 shrink-0 rounded-full border-4 border-surface-low object-cover"
                  [src]="avatar()"
                  alt="Your avatar"
                  width="64"
                  height="64"
                />
              } @else {
                <div
                  class="flex size-16 shrink-0 items-center justify-center rounded-full border-4 border-surface-low bg-primary-container text-xl font-bold text-on-primary-container"
                  aria-hidden="true"
                >
                  {{ initials() }}
                </div>
              }
              <div class="min-w-0 pb-1">
                <p class="truncate text-lg font-semibold">{{ displayName() }}</p>
                <p class="truncate text-sm text-on-surface-variant">&#64;{{ username() }}</p>
              </div>
            </div>
            @if (statusText()) {
              <p
                class="self-start rounded-full bg-surface-container-high px-3 py-0.5 text-xs font-medium"
              >
                {{ statusText() }}
              </p>
            }
            @if (bio()) {
              <p class="whitespace-pre-wrap text-sm text-on-surface-variant">{{ bio() }}</p>
            }
          </div>
        </div>
      } @else if (!busy()) {
        <button type="button" class="m3-btn-tonal self-start" (click)="load()">
          {{ i18n.t('common.tryAgain') }}
        </button>
      }

      <dialog
        #editDialog
        closedby="any"
        aria-labelledby="edit-profile-heading"
        class="m3-dialog w-full max-w-lg"
        (click)="onBackdropClick($event, editDialog)"
      >
        <div class="flex flex-col gap-5">
          <div class="flex items-start justify-between gap-3">
            <h3 id="edit-profile-heading" class="text-lg font-semibold">
              {{ i18n.t('profile.editProfile') }}
            </h3>
            <button
              type="button"
              class="m3-icon-btn -mt-1 -mr-2"
              [attr.aria-label]="i18n.t('common.close')"
              (click)="editDialog.close()"
            >
              <span class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>

          @if (dialogError()) {
            <p role="alert" class="m3-error-banner">{{ dialogError() }}</p>
          }

          <form
            aria-label="Profile details"
            class="flex flex-col gap-3.5"
            method="post"
            (submit)="save($event, editDialog)"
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
            <div class="flex flex-col gap-1.5">
              <label for="profile-status" class="text-sm font-medium">{{
                i18n.t('profile.statusText')
              }}</label>
              <input
                id="profile-status"
                class="m3-input"
                maxlength="80"
                [placeholder]="i18n.t('profile.statusPlaceholder')"
                [value]="statusDraft()"
                (input)="statusDraft.set($any($event.target).value)"
              />
              <p class="text-xs text-on-surface-variant">{{ i18n.t('profile.statusHint') }}</p>
            </div>
            <div class="flex flex-col gap-1.5">
              <label for="profile-bio" class="text-sm font-medium">{{
                i18n.t('profile.bio')
              }}</label>
              <textarea
                id="profile-bio"
                rows="3"
                maxlength="240"
                class="m3-input resize-y"
                [placeholder]="i18n.t('profile.bioPlaceholder')"
                [value]="bioDraft()"
                (input)="bioDraft.set($any($event.target).value)"
              ></textarea>
              <p class="text-xs text-on-surface-variant">{{ i18n.t('profile.bioHint') }}</p>
            </div>
            <div class="flex flex-wrap justify-end gap-2 pt-1">
              <button type="button" class="m3-btn-text" (click)="editDialog.close()">
                {{ i18n.t('common.cancel') }}
              </button>
              <button type="submit" class="m3-btn-filled" [disabled]="busy()">
                {{ i18n.t('profile.saveProfile') }}
              </button>
            </div>
          </form>

          <form
            aria-labelledby="avatar-heading"
            class="flex flex-col gap-3.5 border-t border-outline-variant/60 pt-5"
            method="post"
            enctype="multipart/form-data"
            (submit)="upload($event, file)"
          >
            <h4 id="avatar-heading" class="text-base font-semibold">
              {{ i18n.t('profile.avatar') }}
            </h4>
            @if (avatar()) {
              <img
                class="size-20 rounded-full object-cover"
                [src]="avatar()"
                alt="Your avatar"
                width="80"
                height="80"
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
                <button
                  type="button"
                  class="m3-btn-outlined"
                  [disabled]="busy()"
                  (click)="remove()"
                >
                  {{ i18n.t('profile.removeAvatar') }}
                </button>
              }
            </div>
          </form>

          <form
            aria-labelledby="banner-heading"
            class="flex flex-col gap-3.5 border-t border-outline-variant/60 pt-5"
            method="post"
            enctype="multipart/form-data"
            (submit)="uploadBanner($event, bannerFile)"
          >
            <h4 id="banner-heading" class="text-base font-semibold">
              {{ i18n.t('profile.banner') }}
            </h4>
            @if (banner()) {
              <img class="h-24 w-full rounded-xl object-cover" [src]="banner()" alt="" />
            }
            <label for="banner-file" class="text-sm font-medium">{{
              i18n.t('profile.chooseBanner')
            }}</label>
            <input
              #bannerFile
              id="banner-file"
              name="file"
              type="file"
              class="m3-input"
              accept="image/png,image/jpeg"
              aria-describedby="banner-hint"
              required
            />
            <p class="text-xs text-on-surface-variant" id="banner-hint">
              {{ i18n.t('profile.bannerHint') }}
            </p>
            <div class="flex flex-wrap gap-2">
              <button type="submit" class="m3-btn-filled" [disabled]="busy()">
                {{ i18n.t('profile.uploadBanner') }}
              </button>
              @if (hasBanner()) {
                <button
                  type="button"
                  class="m3-btn-outlined"
                  [disabled]="busy()"
                  (click)="removeBanner()"
                >
                  {{ i18n.t('profile.removeBanner') }}
                </button>
              }
            </div>
          </form>
        </div>
      </dialog>
    </section>
  `,
})
export class ProfilePage {
  protected readonly i18n = inject(I18nService);
  private readonly api = inject(AccountApi);
  private readonly avatars = inject(AvatarCache);
  private readonly destroy = inject(DestroyRef);
  private readonly userId = signal<string | null>(null);
  protected readonly displayName = signal('');
  protected readonly username = signal('');
  protected readonly bio = signal('');
  protected readonly statusText = signal('');
  protected readonly bioDraft = signal('');
  protected readonly statusDraft = signal('');
  private readonly model = signal({ displayName: '', username: '' });
  protected readonly fields = form(this.model, (path) => {
    required(path.displayName);
    required(path.username);
  });
  protected readonly initials = computed(() => {
    const label = (this.displayName() || this.username()).trim();
    if (!label) return '?';
    return label.slice(0, 2).toUpperCase();
  });
  protected readonly busy = signal(false);
  protected readonly loaded = signal(false);
  protected readonly hasAvatar = signal(false);
  protected readonly hasBanner = signal(false);
  protected readonly avatar = signal<string | null>(null);
  protected readonly banner = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly dialogError = signal('');
  protected readonly status = signal('');

  constructor() {
    this.destroy.onDestroy(() => {
      this.replaceAvatar(null);
      this.replaceBanner(null);
    });
    void this.load();
  }

  protected load() {
    return this.work('Could not load your profile.', this.error, async () => {
      const profile = await this.api.profile();
      this.userId.set(profile.id);
      this.displayName.set(profile.displayName);
      this.username.set(profile.username);
      this.bio.set(profile.bio ?? '');
      this.statusText.set(profile.statusText ?? '');
      this.model.set({ username: profile.username, displayName: profile.displayName });
      this.hasAvatar.set(profile.hasAvatar);
      this.hasBanner.set(profile.hasBanner ?? false);
      this.loaded.set(true);
      if (profile.hasAvatar) await this.loadAvatar();
      if (profile.hasBanner) await this.loadBanner();
    });
  }

  protected openEditDialog(dialog: HTMLDialogElement) {
    this.model.set({ username: this.username(), displayName: this.displayName() });
    this.bioDraft.set(this.bio());
    this.statusDraft.set(this.statusText());
    this.dialogError.set('');
    this.error.set('');
    this.status.set('');
    dialog.showModal();
  }

  protected save(event: SubmitEvent, dialog: HTMLDialogElement) {
    event.preventDefault();
    return this.work('Could not save your profile.', this.dialogError, async () => {
      const profile = await this.api.update({
        ...this.model(),
        bio: this.bioDraft(),
        statusText: this.statusDraft(),
      });
      this.displayName.set(profile.displayName);
      this.username.set(profile.username);
      this.bio.set(profile.bio ?? '');
      this.statusText.set(profile.statusText ?? '');
      this.model.set({ username: profile.username, displayName: profile.displayName });
      dialog.close();
      this.status.set(this.i18n.t('profile.saved'));
    });
  }

  protected upload(event: SubmitEvent, input: HTMLInputElement) {
    event.preventDefault();
    const file = input.files?.item(0);
    if (!file) return;
    return this.work('Could not upload your avatar.', this.dialogError, async () => {
      await this.api.upload(file);
      this.hasAvatar.set(true);
      input.value = '';
      if (this.userId()) this.avatars.invalidate(this.userId()!);
      await this.loadAvatar();
      this.status.set(this.i18n.t('profile.avatarUpdated'));
    });
  }

  protected remove() {
    return this.work('Could not remove your avatar.', this.dialogError, async () => {
      await this.api.removeAvatar();
      this.hasAvatar.set(false);
      if (this.userId()) this.avatars.invalidate(this.userId()!);
      this.replaceAvatar(null);
      this.status.set(this.i18n.t('profile.avatarRemoved'));
    });
  }

  protected uploadBanner(event: SubmitEvent, input: HTMLInputElement) {
    event.preventDefault();
    const file = input.files?.item(0);
    if (!file) return;
    return this.work('Could not upload your banner.', this.dialogError, async () => {
      await this.api.uploadBanner(file);
      this.hasBanner.set(true);
      input.value = '';
      await this.loadBanner();
      this.status.set(this.i18n.t('profile.bannerUpdated'));
    });
  }

  protected removeBanner() {
    return this.work('Could not remove your banner.', this.dialogError, async () => {
      await this.api.removeBanner();
      this.hasBanner.set(false);
      this.replaceBanner(null);
      this.status.set(this.i18n.t('profile.bannerRemoved'));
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

  private async loadAvatar() {
    const image = await this.api.avatar();
    if (!this.destroy.destroyed) this.replaceAvatar(URL.createObjectURL(image));
  }

  private async loadBanner() {
    const image = await this.api.banner();
    if (!this.destroy.destroyed) this.replaceBanner(URL.createObjectURL(image));
  }

  private replaceAvatar(url: string | null) {
    const previous = this.avatar();
    if (previous) URL.revokeObjectURL(previous);
    this.avatar.set(url);
  }

  private replaceBanner(url: string | null) {
    const previous = this.banner();
    if (previous) URL.revokeObjectURL(previous);
    this.banner.set(url);
  }

  private async work(
    fallback: string,
    targetError: ReturnType<typeof signal<string>>,
    operation: () => Promise<void>,
  ) {
    if (this.busy()) return;
    this.busy.set(true);
    targetError.set('');
    this.status.set('Working…');
    try {
      await operation();
    } catch (error: unknown) {
      targetError.set(accountError(error, fallback));
    } finally {
      this.busy.set(false);
      if (this.status() === 'Working…') this.status.set('');
    }
  }
}
