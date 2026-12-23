import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface NotificationPreferences {
  messagesEnabled: boolean;
  friendRequestsEnabled: boolean;
  callsEnabled: boolean;
  soundEnabled: boolean;
  showPreview: boolean;
}

export interface ConversationNotificationState {
  conversationId: string;
  muted: boolean;
}

@Service()
export class NotificationApi {
  private readonly http = inject(HttpClient);

  preferences() {
    return firstValueFrom(this.http.get<NotificationPreferences>('/api/v1/users/me/notifications'));
  }

  updatePreferences(patch: Partial<NotificationPreferences>) {
    return firstValueFrom(
      this.http.patch<NotificationPreferences>('/api/v1/users/me/notifications', patch),
    );
  }

  updateConversationNotifications(conversationId: string, muted: boolean) {
    return firstValueFrom(
      this.http.patch<ConversationNotificationState>(
        `/api/v1/conversations/${encodeURIComponent(conversationId)}/notifications`,
        { muted },
      ),
    );
  }
}
