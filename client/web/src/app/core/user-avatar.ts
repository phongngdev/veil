import { Component, computed, inject, input } from '@angular/core';
import { AvatarCache } from './avatar-cache';

@Component({
  selector: 'app-user-avatar',
  template: `
    <span class="relative inline-flex shrink-0">
      @if (url(); as src) {
        <img
          [src]="src"
          [alt]="alt() || name()"
          [class]="sizeClass() + ' rounded-full object-cover bg-surface-high'"
        />
      } @else {
        <span
          aria-hidden="true"
          [class]="
            sizeClass() +
            ' inline-flex items-center justify-center rounded-full bg-primary-container font-semibold text-on-primary-container select-none'
          "
        >
          {{ initials() }}
        </span>
      }
      @if (showPresence()) {
        <span
          [title]="online() ? 'Online' : 'Offline'"
          [attr.aria-label]="online() ? 'Online' : 'Offline'"
          [class]="
            'absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-surface-lowest ' +
            (online() ? 'bg-success' : 'bg-outline-variant')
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
  readonly alt = input('');

  protected readonly url = computed(() => this.cache.avatarUrl(this.userId(), this.hasAvatar())());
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
