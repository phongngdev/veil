# Authentication and user management in v0.2.0

## Local development

On x86-64 Linux, enter `nix develop` and start `vdev`. Run `vinstall` first on a fresh checkout. Use Docker with Compose for PostgreSQL and Redis. Open `http://localhost:4200`. Angular proxies relative `/api` requests to Spring Boot on port 8080. The Nix `vserver` command defaults to the `dev` Spring profile. For a custom Angular port, set `VEIL_AUTH_WEB_ORIGIN` to its full origin before starting the backend. The browser origin must match exactly, including scheme, hostname, and port.

Serve the web application and API on the same HTTPS origin in deployed environments. Set `VEIL_AUTH_WEB_ORIGIN`, keep secure cookies enabled, and supply database and Redis connection configuration through the deployment environment. Rate limiting uses the peer address returned by the servlet container. When deploying behind a proxy, configure trusted forwarding at the server and have the proxy strip incoming forwarded headers.

| Spring setting under `veil.auth` | Default |
| --- | --- |
| `web-origin` | `http://localhost:4200` |
| `secure-cookies` | `true`, disabled by the local `dev` profile |
| `access-lifetime` | `PT10M` |
| `idle-lifetime` | `P7D` |
| `absolute-lifetime` | `P30D` |
| `cleanup-delay` | `PT1M` |
| `register-limit`, `login-limit`, `refresh-limit` | 10, 60, and 120 requests per minute per IP |
| `username-limit` | 10 login attempts per minute per normalized username |

## HTTP contract

Paths use the `/api/v1` prefix. JSON examples use camelCase property names. UUIDs are strings and timestamps are ISO 8601 values with a UTC offset. Use `Authorization: Bearer <accessToken>` for profile and session resources. All successful operations return `200` unless specified below.

| Method and path | Request and result |
| --- | --- |
| `POST /auth/register` | JSON `{"username":"alice","password":"a long passphrase","displayName":"Alice"}`. Returns `201` with the profile. Sign in separately. |
| `GET /auth/web/csrf` | Returns `204` and supplies `XSRF-TOKEN` if a CSRF cookie is needed. |
| `POST /auth/web/login` | JSON with `username` and `password`. Returns `accessToken`, `expiresIn` in seconds, and `sessionId`. Sets `veil_refresh` and replaces the preceding web session if the request carries its cookie. |
| `POST /auth/web/refresh` | Uses the refresh cookie. Returns the same fields as web login and rotates the cookie. |
| `POST /auth/web/logout` | Uses the refresh cookie. Returns `204` and clears the cookie. A client can send `X-Veil-Session` with its expected UUID to detect a session change in another tab. |
| `POST /auth/native/login` | Same JSON request as web login. Returns the same fields plus `refreshToken` in JSON. |
| `POST /auth/native/refresh` | JSON `{"refreshToken":"…"}`. Returns the same fields as native login, with both tokens newly issued. |
| `POST /auth/native/logout` | JSON `{"refreshToken":"…"}`. Returns `204`. |
| `GET /auth/sessions` | Returns active sessions with `id`, `clientType` (`web` or `native`), `createdAt`, `lastRefreshedAt`, `expiresAt`, and `current`. |
| `DELETE /auth/sessions/{id}` | Revokes an owned session and returns `204`, including repeated requests for an owned session still retained in the database. Unknown IDs and other users’ sessions return `404`. |
| `GET /users/me` | Returns `id`, `username`, `displayName`, and `hasAvatar`. |
| `PATCH /users/me` | JSON with at least one of `username` and `displayName`. Returns the updated profile. A username change applies to subsequent sign-ins. |
| `GET /users/me/avatar` | Returns private `image/png` bytes or `404`. |
| `PUT /users/me/avatar` | Upload multipart field `file`. Accepts JPEG or PNG up to 2 MiB and 2048 × 2048 pixels. Stores a re-encoded PNG fitted within 256 × 256 pixels. Returns `204`. |
| `DELETE /users/me/avatar` | Removes the current avatar and returns `204`. |

The three web POSTs need an exact matching `Origin` and an `X-XSRF-TOKEN` header containing the value of the same-origin `XSRF-TOKEN` cookie. The refresh cookie is host-only, HTTP-only, SameSite Strict, and scoped to `/api/v1/auth/web`. Angular keeps bearer tokens in memory and coordinates cookie-changing requests across tabs using Web Locks and BroadcastChannel.

Native clients should keep the refresh token in OS-protected credential storage and replace it after each successful refresh. Send at most one refresh at a time. If a refresh result is ambiguous after a connection failure, do not automatically resend the old refresh token. The user may need to sign in again. Treat both token types as opaque.

Errors use `application/problem+json`. For example, a duplicate username returns `409` with `{"type":"about:blank","status":409,"code":"username_taken","detail":"This username is already in use."}` plus standard Problem Details fields. Application validation uses `validation_failed` and an `errors` object keyed by field. Handle `401` for expired or invalid credentials, `403` for rejected web requests, `413` for large uploads, `415` for unsupported media, `429` with `Retry-After` for throttling, and `503` for temporary rate-limiter unavailability.

## Storage and lifecycle

Flyway installs the PostgreSQL schema. Account UUIDs survive username changes. Password hashes use a versioned PBKDF2-HMAC-SHA256 configuration with a random salt. A change to the work factor requires a new encoder version while preserving the previous decoder for existing hashes.

Each sign-in creates a session with a rolling idle deadline and a fixed absolute deadline. PostgreSQL stores hashes of randomly generated token secrets. Refresh and revocation serialize on the session row. Using a consumed refresh token again revokes the session, including its access tokens. Access validation checks the live session on each protected request. A bounded scheduled cleanup removes expired tokens and sessions. Redis holds temporary counters for authentication rate limits. Existing authorized requests and logout continue to use PostgreSQL when Redis is unavailable.

## Release verification

1. Start `vdev` against a clean local PostgreSQL instance and confirm Flyway applies V1. Repeat with an existing M0 volume and confirm the startup succeeds.
2. Register two accounts, check invalid inputs and duplicate usernames, then sign in using two browser profiles. In a browser profile, open two tabs and reload both. Confirm both tabs remain signed in.
3. Update your display name and username, then upload, replace, and remove an avatar. Check invalid files leave the existing avatar intact. Confirm changes persist after backend restart.
4. From one browser profile, revoke the session in the other profile. Confirm its next protected request fails and that the revoking profile can still load its own data. Sign out and confirm a reload does not restore the session.
5. With PostgreSQL and Redis running, exercise the native login and refresh contract via HTTP. Reuse a consumed refresh token and confirm the same session’s new access token is rejected. Repeat with competing refresh requests and with refresh racing session revocation. Use two separate accounts to verify cross-account revocation returns `404`.
6. Check sign-in, profile and session dialogs with keyboard navigation and an accessibility audit. Check that concurrent register and username updates yield one success and one conflict for the same normalized username.
