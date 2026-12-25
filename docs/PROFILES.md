# Personal User Profiles

Flyway migration `V10__user_profiles_and_banners.sql` extends `users` with `bio` (`varchar(240)`), `status_text` (`varchar(80)`), and `created_at` (`timestamptz NOT NULL DEFAULT NOW()`), and adds `user_banners (user_id, image)`.

## HTTP Contract

| Method and path | Request and result |
| --- | --- |
| `GET /api/v1/users/me` | Also returns `bio`, `statusText`, `hasBanner`, and `createdAt`. |
| `PATCH /api/v1/users/me` | Accepts optional `username`, `displayName`, `bio` (max 240 chars; blank clears), and `statusText` (max 80 chars; blank clears). |
| `GET /api/v1/users/me/banner` | Returns private `image/png` bytes or `404`. |
| `PUT /api/v1/users/me/banner` | Multipart field `file`. Accepts PNG or JPEG up to 4 MiB and 4096 × 4096 pixels. Resized to max width 1200 px and stored as PNG. Returns `204`. |
| `DELETE /api/v1/users/me/banner` | Removes the current banner and returns `204`. |
| `GET /api/v1/users/by-username/{username}` | Returns `PublicProfile` (bio, statusText, visibility-filtered avatar/banner flags, relationship, mutual friends, mutual groups, member-since). Returns `404` if unknown or blocked either way. |
| `GET /api/v1/users/{userId}/profile` | Same as above, looked up by user UUID. |
| `GET /api/v1/users/{userId}/banner` | Returns `image/png` bytes, respecting two-way blocks and `avatarVisibility`. |

## Privacy Rules

- Blocking either way hides both the profile (`404`) and banner (`404`).
- `avatarVisibility` controls both avatar and banner visibility for other users.
- `showOnlineStatus` hides online/away presence on profiles when turned off (or when the viewer is not a friend).
- Mutual friends exclude users blocked by the viewer; mutual groups include only active (non-dissolved) groups.

## Client Entry Points

- **Web / Electron:** Route `/users/:username` opened from the account menu (**My profile**), **Settings → Profile** (**View profile**), **Friends** list / requests / search results, and 1-1 chat headers.
- **Flutter:** `UserProfileScreen` opened from **Settings**, **Friends** list / search results, and 1-1 chat headers.
