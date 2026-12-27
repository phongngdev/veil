# LiteRT-LM returns `400 Invalid JSON` on streamed/chunked POST requests

## Context

Veil's backend (`dev.phongng.veil.ai.OpenAiCompatibleAiClient`) sends `POST /v1/chat/completions` requests to a local `litert-lm serve` (`0.21.0`) OpenAI-compatible server running on `http://127.0.0.1:9379`.

## Symptoms

- `GET /v1/models` succeeded with `200 OK`.
- `POST /v1/chat/completions` from the Spring Boot backend failed with `400 Bad Request` (`BadRequest`), surfaced to clients as `502 AI provider failed to respond.`.
- `litert-lm serve` logged: `code 400, message Invalid JSON`.
- Sending the same JSON payload via `curl` (which sets an explicit `Content-Length` header) succeeded with `200 OK`.

## Root cause

`RestClient` backed by `JdkClientHttpRequestFactory` streamed the serialized request body using `Transfer-Encoding: chunked` without a `Content-Length` header (and Java's `HttpClient` defaults to attempting HTTP/2 upgrade). LiteRT-LM's embedded Python `http.server` reads the request body based on `Content-Length`, so chunked requests without `Content-Length` were read as empty payloads and rejected as `Invalid JSON`.

## Resolution

Updated [OpenAiCompatibleAiClient.java](../../server/src/main/java/dev/phongng/veil/ai/OpenAiCompatibleAiClient.java) to serialize the JSON payload to a `byte[]` and send it directly with `java.net.http.HttpClient` pinned to `HTTP_1_1` using `HttpRequest.BodyPublishers.ofByteArray(bodyBytes)`. This guarantees an explicit `Content-Length` header and avoids chunked transfer encoding or `h2c` upgrade issues.

## Verification

- Verified `curl -X POST http://127.0.0.1:9379/v1/chat/completions` returns `200 OK` with Gemma 4 E2B completion JSON.
- Ran `cd server && ./mvnw test -Dtest=AiIntegrationTests`.
