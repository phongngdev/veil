import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AiApi } from './ai-api';

describe('AiApi', () => {
  let api: AiApi;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [AiApi, provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(AiApi);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches AI status', async () => {
    const promise = api.status();
    const req = httpMock.expectOne('/api/v1/ai/status');
    expect(req.request.method).toBe('GET');
    req.flush({
      available: true,
      providerMode: 'local',
      model: 'gemma-4-e2b',
      consentEnabled: false,
      translationEnabled: false,
      summarizationEnabled: false,
      assistantEnabled: false,
    });
    const res = await promise;
    expect(res.available).toBe(true);
    expect(res.providerMode).toBe('local');
  });

  it('posts translate request', async () => {
    const promise = api.translate('conv-1', 'msg-1', 'Vietnamese');
    const req = httpMock.expectOne('/api/v1/ai/translate');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      conversationId: 'conv-1',
      messageId: 'msg-1',
      targetLanguage: 'Vietnamese',
    });
    req.flush({
      messageId: 'msg-1',
      targetLanguage: 'Vietnamese',
      translatedText: 'Xin chào',
      model: 'gemma-4-e2b',
    });
    const res = await promise;
    expect(res.translatedText).toBe('Xin chào');
  });

  it('posts summarize request', async () => {
    const promise = api.summarize('conv-1', 20, 'English');
    const req = httpMock.expectOne('/api/v1/ai/summarize');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      conversationId: 'conv-1',
      messageLimit: 20,
      language: 'English',
    });
    req.flush({
      conversationId: 'conv-1',
      messageCount: 12,
      summary: '- Discussed launch',
      model: 'gemma-4-e2b',
    });
    const res = await promise;
    expect(res.messageCount).toBe(12);
  });

  it('posts assistant turns', async () => {
    const turns = [{ role: 'user' as const, content: 'Hi' }];
    const promise = api.assist(turns);
    const req = httpMock.expectOne('/api/v1/ai/assistant');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ messages: turns });
    req.flush({ reply: 'Hello!', model: 'gemma-4-e2b' });
    const res = await promise;
    expect(res.reply).toBe('Hello!');
  });
});
