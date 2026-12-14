import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Service } from '@angular/core';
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
}

const profileUrl = '/api/v1/users/me';
const sessionsUrl = '/api/v1/auth/sessions';

@Service()
export class AccountApi {
  private readonly http = inject(HttpClient);

  register(body: Credentials & { displayName: string }) {
    return firstValueFrom(this.http.post<Profile>('/api/v1/auth/register', body));
  }

  profile() {
    return firstValueFrom(this.http.get<Profile>(profileUrl));
  }

  update(body: Pick<Profile, 'username' | 'displayName'>) {
    return firstValueFrom(this.http.patch<Profile>(profileUrl, body));
  }

  avatar() {
    return firstValueFrom(this.http.get(profileUrl + '/avatar', { responseType: 'blob' }));
  }

  upload(file: File) {
    const body = new FormData();
    body.append('file', file);
    return firstValueFrom(this.http.put<void>(profileUrl + '/avatar', body));
  }

  removeAvatar() {
    return firstValueFrom(this.http.delete<void>(profileUrl + '/avatar'));
  }

  sessions() {
    return firstValueFrom(this.http.get<Session[]>(sessionsUrl));
  }

  revoke(id: string) {
    return firstValueFrom(this.http.delete<void>(sessionsUrl + '/' + encodeURIComponent(id)));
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
