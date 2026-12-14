import { Component, computed, inject, input } from '@angular/core';
import { PresenceStatus } from '../social/social-api';
import { AvatarCache } from './avatar-cache';

@Component({
  selector: 'app-user-avatar',
  template: `
    <span class="relative inline-flex shrink-0">
      @if (url(); as src) {
        <img
          [src]="src"
          [alt]="alt() || name()"
          [class]="sizeClass() + bezelClass() + ' rounded-full object-cover bg-surface-high'"
        />
      } @else {
        <span
          aria-hidden="true"
          [class]="
            sizeClass() +
            bezelClass() +
            ' inline-flex items-center justify-center rounded-full bg-primary-container font-semibold text-on-primary-container select-none'
          "
        >
          {{ initials() }}
        </span>
      }
      @if (showPresence() && variant() === 'dot') {
        <span
          [title]="statusTitle()"
          [attr.aria-label]="statusTitle()"
          [class]="
            'absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-surface-lowest ' +
            dotClass()
          "
        ></span>
      }
    </span>
  `,
})
export class UserAvatar {
  private readonly cache = inject(AvatarCache);

  readonly userId = input.required<string>();
  readonly name = input.required<string>();
  readonly hasAvatar = input(false);
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly showPresence = input(false);
  readonly online = input(false);
  readonly presenceStatus = input<PresenceStatus | null>(null);
  readonly variant = input<'dot' | 'bezel'>('dot');
  readonly alt = input('');

  protected readonly url = computed(() => this.cache.avatarUrl(this.userId(), this.hasAvatar())());
  protected readonly resolvedStatus = computed<PresenceStatus>(
    () => this.presenceStatus() ?? (this.online() ? 'online' : 'offline'),
  );
  protected readonly statusTitle = computed(() => {
    switch (this.resolvedStatus()) {
      case 'online':
        return 'Online';
      case 'away':
        return 'Away';
      default:
        return 'Offline';
    }
  });
  protected readonly bezelClass = computed(() => {
    if (!this.showPresence() || this.variant() !== 'bezel') return '';
    switch (this.resolvedStatus()) {
      case 'online':
        return ' ring-2 ring-success ring-offset-2 ring-offset-surface-container';
      case 'away':
        return ' ring-2 ring-away ring-offset-2 ring-offset-surface-container';
      default:
        return ' ring-2 ring-outline-variant ring-offset-2 ring-offset-surface-container';
    }
  });
  protected readonly dotClass = computed(() => {
    switch (this.resolvedStatus()) {
      case 'online':
        return 'bg-success';
      case 'away':
        return 'bg-away';
      default:
        return 'bg-outline-variant';
    }
  });
  protected readonly initials = computed(() => {
    const clean = this.name().trim();
    if (!clean) return '?';
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  });
  protected readonly sizeClass = computed(() => {
    switch (this.size()) {
      case 'sm':
        return 'size-9 text-xs';
      case 'lg':
        return 'size-16 text-lg';
      default:
        return 'size-11 text-sm';
    }
  });
}
