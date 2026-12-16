import { HttpClient } from '@angular/common/http';
import { DestroyRef, effect, inject, Service, Signal, signal, WritableSignal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../account/auth';

@Service()
export class AttachmentCache {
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

  imageUrl(attachmentId: string): Signal<string | null> {
    let entry = this.entries.get(attachmentId);
    if (!entry) {
      entry = signal<string | null>(null);
      this.entries.set(attachmentId, entry);
    }
    if (entry() === null && !this.inFlight.has(attachmentId)) {
      void this.fetchImage(attachmentId, entry);
    }
    return entry.asReadonly();
  }

  async downloadFile(attachmentId: string, filename: string): Promise<void> {
    const blob = await firstValueFrom(
      this.http.get(`/api/v1/attachments/${encodeURIComponent(attachmentId)}?download=true`, {
        responseType: 'blob',
      }),
    );
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || 'attachment';
      link.rel = 'noopener';
      document.body.append(link);
      link.click();
      link.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  private async fetchImage(
    attachmentId: string,
    target: WritableSignal<string | null>,
  ): Promise<void> {
    this.inFlight.add(attachmentId);
    try {
      const blob = await firstValueFrom(
        this.http.get(`/api/v1/attachments/${encodeURIComponent(attachmentId)}`, {
          responseType: 'blob',
        }),
      );
      const previous = target();
      if (previous) URL.revokeObjectURL(previous);
      target.set(URL.createObjectURL(blob));
    } catch {
      // Leave null when attachment cannot be loaded.
    } finally {
      this.inFlight.delete(attachmentId);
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
