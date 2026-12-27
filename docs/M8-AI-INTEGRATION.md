# AI integration in v0.9.0 (M8)

## Overview

M8 adds optional, privacy-first AI features to Veil across the Spring Boot backend, Angular/Electron client, and Flutter mobile client using a single **OpenAI-compatible** HTTP adapter (`dev.phongng.veil.ai`).

Zero new Maven dependencies are introduced: the backend calls `POST {baseUrl}/chat/completions` through Spring's `RestClient`. AI features are **disabled by default** (`VEIL_AI_ENABLED=false`) and require explicit per-user opt-in consent before any request is sent to the configured AI provider.

## 1. Provider Evaluation (Local vs. Cloud)

| Runtime / Provider | Strengths | Limitations | Fit for Veil |
| --- | --- | --- | --- |
| **Google LiteRT-LM (`litert-lm serve`) + Gemma 4 E2B / E4B (GPU)** | Runs fully locally on 8 GB RAM hardware, exposes an OpenAI-compatible HTTP server on `127.0.0.1:9379/v1`, keeps message content on the machine, zero API cost. | `E4B` can be slower than `E2B` on constrained GPUs; requires importing the `.litertlm` file into the local registry before serving. | **Default local recommendation.** Best privacy and hardware fit for Veil's 8 GB development machine. |
| **Ollama / LM Studio** | Popular local runners with OpenAI-compatible endpoints and broad model libraries. | Higher RAM/VRAM overhead; did not fit comfortably on the 8 GB development machine for the target models. | Compatible via `VEIL_AI_BASE_URL` on machines with more memory. |
| **Cloud OpenAI-compatible APIs (Gemini, OpenAI, Groq)** | Fast inference and strong multilingual quality (especially Vietnamese) without local GPU load. | Sends processed text to a third party; requires API key management and explicit external-provider disclosure. | Optional fallback via `VEIL_AI_PROVIDER_MODE=external`. |

## 2. Local Setup with LiteRT-LM

1. Import a downloaded Gemma 4 LiteRT-LM model into the local registry (one-time):

   ```bash
   litert-lm import /path/to/gemma-4-E2B-it-gpu.litertlm gemma-4-e2b
   litert-lm list
   ```

2. Optionally configure the GPU backend in `~/.litert-lm/config.json`:

   ```json
   {
     "default": {
       "backend": "gpu"
     },
     "models": {
       "gemma-4-e2b": {
         "max_num_tokens": 4096
       }
     }
   }
   ```

3. Start the OpenAI-compatible local server:

   ```bash
   litert-lm serve --host 127.0.0.1 --port 9379
   ```

4. Enable AI in `server/.env` (copy from `server/.env.example`):

   ```properties
   VEIL_AI_ENABLED=true
   VEIL_AI_PROVIDER_MODE=local
   VEIL_AI_BASE_URL=http://127.0.0.1:9379/v1
   VEIL_AI_MODEL=gemma-4-e2b
   VEIL_AI_API_KEY=
   ```

   To switch to a cloud OpenAI-compatible endpoint (such as Gemini), update only those `.env` values and set `VEIL_AI_PROVIDER_MODE=external` so clients accurately disclose that processing leaves the server host.

## 3. Privacy, Consent, and E2EE Policy

Flyway migration `V11__ai_privacy_consent.sql` extends `user_privacy_preferences` with:

- `ai_enabled boolean NOT NULL DEFAULT FALSE` (master consent switch)
- `ai_translation_enabled boolean NOT NULL DEFAULT FALSE`
- `ai_summarization_enabled boolean NOT NULL DEFAULT FALSE`
- `ai_assistant_enabled boolean NOT NULL DEFAULT FALSE`
- `ai_consent_updated_at timestamptz`

Enforcement guarantees:

- **Default off**: New and existing users start with all AI flags set to `false`. Requests without master + feature consent fail with `403 ai_consent_required`.
- **Server kill switch**: When `VEIL_AI_ENABLED=false`, AI endpoints return `503 ai_unavailable`.
- **Strict E2EE zero-knowledge**: Translation and summarization are rejected with `403 ai_e2ee_not_supported` when `conversations.e2ee_enabled = true` or `messages.encryption_version > 0`. Clients hide/disable these actions in E2EE chats and explain why.
- **No content retention or logging**: Translations and summaries are returned ephemerally (never modifying stored messages). The AI assistant holds conversation turns strictly in client memory (max 20 turns, 4,000 characters per turn). `OpenAiCompatibleAiClient`, `AiService`, and `SecurityAuditLogger` never log message bodies, prompts, or AI replies.
- **Rate limiting & audit**: All AI endpoints enforce Redis fixed-window rate limiting (`veil.rate-limit.ai-request`, default `20/min/user`). Audit logger emits `ai.consent_updated`, `ai.request_completed`, and `ai.request_blocked` with metadata only (user ID, feature, model/reason).
- **Thought-block stripping**: `OpenAiCompatibleAiClient.cleanOutput` strips optional `<thought>...</thought>` blocks emitted by reasoning-capable models before returning text to clients.

## 4. HTTP Contract

All endpoints require bearer authentication.

| Method and path | Request and result |
| --- | --- |
| `PATCH /api/v1/users/me/privacy` | Accepts optional `aiEnabled`, `aiTranslationEnabled`, `aiSummarizationEnabled`, `aiAssistantEnabled`. Returns updated privacy preferences including `aiConsentUpdatedAt`. |
| `GET /api/v1/ai/status` | Returns `{ available, providerMode, model, consentEnabled, translationEnabled, summarizationEnabled, assistantEnabled }`. |
| `POST /api/v1/ai/translate` | JSON `{ conversationId, messageId, targetLanguage }`. Validates membership (`404`), E2EE (`403 ai_e2ee_not_supported`), and non-empty text message. Returns `{ messageId, targetLanguage, translatedText, model }`. |
| `POST /api/v1/ai/summarize` | JSON `{ conversationId, messageLimit?, language? }` (`messageLimit` clamped `5..50`, default `30`, transcript capped at 12,000 chars). Returns `{ conversationId, messageCount, summary, model }`. |
| `POST /api/v1/ai/assistant` | JSON `{ messages: [{ role: "user" \| "assistant", content }] }` (1–20 turns, last turn `user`). Returns `{ reply, model }`. |

## 5. Verification Commands

```bash
cd server && ./mvnw test -Dtest=AiIntegrationTests,SecurityHardeningTests
cd client/web && pnpm test -- --watch=false && pnpm build
cd client/mobile && flutter analyze && flutter test
```
