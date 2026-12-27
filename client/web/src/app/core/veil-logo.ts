import { Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-veil-logo',
  template: `
    @if (badge()) {
      <span data-veil-logo-badge [class]="badgeClass()" aria-hidden="true">
        <svg
          [class]="sizeClass()"
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path d="M5 7L16 26L21.5 16.5L13.5 7H5Z" fill="currentColor" fill-opacity="0.45" />
          <path d="M27 7L16 26L10.5 16.5L18.5 7H27Z" fill="currentColor" />
        </svg>
      </span>
    } @else {
      <svg
        [class]="sizeClass()"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path d="M5 7L16 26L21.5 16.5L13.5 7H5Z" fill="currentColor" fill-opacity="0.45" />
        <path d="M27 7L16 26L10.5 16.5L18.5 7H27Z" fill="currentColor" />
      </svg>
    }
  `,
})
export class VeilLogo {
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly badge = input(false);

  protected readonly sizeClass = computed(() => {
    switch (this.size()) {
      case 'sm':
        return 'size-5 shrink-0';
      case 'lg':
        return 'size-8 shrink-0';
      default:
        return 'size-6 shrink-0';
    }
  });

  protected readonly badgeClass = computed(() => {
    const base =
      'inline-flex shrink-0 items-center justify-center rounded-2xl bg-primary text-on-primary shadow-sm ring-1 ring-outline-variant/40';
    switch (this.size()) {
      case 'sm':
        return `${base} size-7`;
      case 'lg':
        return `${base} size-12`;
      default:
        return `${base} size-9`;
    }
  });
}
