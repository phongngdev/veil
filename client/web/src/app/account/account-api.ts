import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Credentials } from './auth';

export interface Profile {
  id: string;
  username: string;
  displayName: string;
  hasAvatar: boolean;
}

export interface Session {
  id: string;
  clientType: 'web' | 'native';
  createdAt: string;
  lastRefreshedAt: string;
  expiresAt: string;
  current: boolean;
  deviceName?: string | null;
  platform?: 'web' | 'desktop' | 'android' | 'ios' | 'unknown';
  ipAddress?: string | null;
  lastSeenAt?: string | null;
}

export interface RevokeOthersResult {
  revokedCount: number;
}

const profileUrl = '/api/v1/users/me';
const sessionsUrl = '/api/v1/auth/sessions';

@Service()
export class AccountApi {
  private readonly http = inject(HttpClient);
  private readonly profileState = signal<Profile | null>(null);

  readonly currentProfile = this.profileState.asReadonly();

  register(body: Credentials & { displayName: string }) {
    return firstValueFrom(this.http.post<Profile>('/api/v1/auth/register', body));
  }

  async profile() {
    const profile = await firstValueFrom(this.http.get<Profile>(profileUrl));
    this.profileState.set(profile);
    return profile;
  }

  async update(body: Pick<Profile, 'username' | 'displayName'>) {
    const profile = await firstValueFrom(this.http.patch<Profile>(profileUrl, body));
    this.profileState.set(profile);
    return profile;
  }

  avatar() {
    return firstValueFrom(this.http.get(profileUrl + '/avatar', { responseType: 'blob' }));
  }

  async upload(file: File) {
    await firstValueFrom(this.http.put<void>(profileUrl + '/avatar', this.avatarForm(file)));
    this.profileState.update((current) => (current ? { ...current, hasAvatar: true } : current));
  }

  async removeAvatar() {
    await firstValueFrom(this.http.delete<void>(profileUrl + '/avatar'));
    this.profileState.update((current) => (current ? { ...current, hasAvatar: false } : current));
  }

  clearCachedProfile() {
    this.profileState.set(null);
  }

  private avatarForm(file: File) {
    const body = new FormData();
    body.append('file', file);
    return body;
  }

  sessions() {
    return firstValueFrom(this.http.get<Session[]>(sessionsUrl));
  }

  revoke(id: string) {
    return firstValueFrom(this.http.delete<void>(sessionsUrl + '/' + encodeURIComponent(id)));
  }

  revokeOtherSessions() {
    return firstValueFrom(this.http.delete<RevokeOthersResult>(sessionsUrl));
  }

  changePassword(currentPassword: string, newPassword: string) {
    return firstValueFrom(
      this.http.post<void>('/api/v1/auth/password', { currentPassword, newPassword }),
    );
  }
}

export function accountError(error: unknown, fallback: string): string {
  if (!(error instanceof HttpErrorResponse)) {
    return error instanceof Error ? error.message : fallback;
  }
  if (error.status === 0 || error.status === 503)
    return 'Veil is temporarily unavailable. Try again.';
  if (error.status === 429) return 'Too many attempts. Wait a moment and try again.';
  const body: unknown = error.error;
  if (body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string') {
    return body.detail;
  }
  return fallback;
}
