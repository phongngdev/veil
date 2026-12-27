import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export type AiProviderMode = 'local' | 'external';

export interface AiStatusView {
  available: boolean;
  providerMode: AiProviderMode;
  model: string;
  consentEnabled: boolean;
  translationEnabled: boolean;
  summarizationEnabled: boolean;
  assistantEnabled: boolean;
}

export interface TranslationView {
  messageId: string;
  targetLanguage: string;
  translatedText: string;
  model: string;
}

export interface SummaryView {
  conversationId: string;
  messageCount: number;
  summary: string;
  model: string;
}

export interface AiAssistantTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantReplyView {
  reply: string;
  model: string;
}

@Service()
export class AiApi {
  private readonly http = inject(HttpClient);

  status() {
    return firstValueFrom(this.http.get<AiStatusView>('/api/v1/ai/status'));
  }

  translate(conversationId: string, messageId: string, targetLanguage: string) {
    return firstValueFrom(
      this.http.post<TranslationView>('/api/v1/ai/translate', {
        conversationId,
        messageId,
        targetLanguage,
      }),
    );
  }

  summarize(conversationId: string, messageLimit = 30, language?: string) {
    return firstValueFrom(
      this.http.post<SummaryView>('/api/v1/ai/summarize', {
        conversationId,
        messageLimit,
        language,
      }),
    );
  }

  assist(messages: AiAssistantTurn[]) {
    return firstValueFrom(this.http.post<AssistantReplyView>('/api/v1/ai/assistant', { messages }));
  }
}
