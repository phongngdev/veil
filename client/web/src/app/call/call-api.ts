import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export type CallMediaType = 'audio' | 'video';

export type CallStatus =
  'ringing' | 'active' | 'ended' | 'rejected' | 'missed' | 'cancelled' | 'failed';

export type CallEndReason = 'hangup' | 'rejected' | 'cancelled' | 'timeout' | 'connection_lost';

export interface CallSummaryView {
  id: string;
  mediaType: CallMediaType;
  status: CallStatus;
  endReason: string | null;
  durationSeconds: number | null;
  callerId: string;
  createdAt: string;
  endedAt: string | null;
}

export interface IceServerEntry {
  urls: string[];
  username?: string | null;
  credential?: string | null;
}

export interface IceServersResponse {
  iceServers: IceServerEntry[];
  ttlSeconds: number;
}

@Service()
export class CallApi {
  private readonly http = inject(HttpClient);

  getIceServers() {
    return firstValueFrom(this.http.get<IceServersResponse>('/api/v1/rtc/ice-servers'));
  }

  getConversationCalls(conversationId: string, limit = 20) {
    const params = new HttpParams().set('limit', String(limit));
    return firstValueFrom(
      this.http.get<CallSummaryView[]>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/calls`,
        { params },
      ),
    );
  }
}
