import { HttpClient } from '@angular/common/http';
import { DestroyRef, effect, inject, Service, Signal, signal, WritableSignal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../account/auth';

@Service()
export class AvatarCache {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly entries = new Map<string, WritableSignal<string | null>>();
  private readonly inFlight = new Set<string>();

  constructor() {
    effect(() => {
      if (this.auth.state() === 'signedOut') {
        this.clearAll();
      }
    });
    inject(DestroyRef).onDestroy(() => this.clearAll());
  }

  avatarUrl(userId: string, hasAvatar: boolean): Signal<string | null> {
    let entry = this.entries.get(userId);
    if (!entry) {
      entry = signal<string | null>(null);
      this.entries.set(userId, entry);
    }
    if (hasAvatar && entry() === null && !this.inFlight.has(userId)) {
      void this.fetch(userId, entry);
    }
    return entry.asReadonly();
  }

  invalidate(userId: string): void {
    const entry = this.entries.get(userId);
    if (entry) {
      const previous = entry();
      if (previous) URL.revokeObjectURL(previous);
      entry.set(null);
    }
  }

  private async fetch(userId: string, target: WritableSignal<string | null>): Promise<void> {
    this.inFlight.add(userId);
    try {
      const blob = await firstValueFrom(
        this.http.get(`/api/v1/users/${encodeURIComponent(userId)}/avatar`, {
          responseType: 'blob',
        }),
      );
      const previous = target();
      if (previous) URL.revokeObjectURL(previous);
      target.set(URL.createObjectURL(blob));
    } catch {
      // Leave null so UI renders initials fallback cleanly.
    } finally {
      this.inFlight.delete(userId);
    }
  }

  private clearAll(): void {
    for (const entry of this.entries.values()) {
      const url = entry();
      if (url) URL.revokeObjectURL(url);
      entry.set(null);
    }
    this.entries.clear();
    this.inFlight.clear();
  }
}
