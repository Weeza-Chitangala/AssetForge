# AssetForge — Phase 3 Stage A: Backend Personal Profile API

## Scope & Migration Status

- **Authoritative workspace:** `C:\Users\HP\AssetForge\assetforge-api`
- **Branch:** `feature/phase3-personal-profile`
- **Migration added:** `database/migrations/2026_11_29_000001_add_profile_fields_to_users_table.php`
  - **NOT EXECUTED:** This migration has intentionally **not** been run against the local PostgreSQL `assetforge` database or any deployed database during Stage A.
  - Adds nullable, reversible columns to `users`:
    - `phone` (`string(30)`, nullable)
    - `avatar_path` (`string(255)`, nullable)
    - `theme_preference` (`string(16)`, nullable; supported values: `light`, `dark`, `system`, fallback default: `system`)

---

## Endpoints (`api/v1`)

All self-service endpoints under `/api/v1/profile` except signed avatar delivery require `auth:sanctum` and `active.session` middleware and operate exclusively on `$request->user()` (no arbitrary `{user}` ID accepted for mutations).

| Method | Path | Middleware | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/profile` | `auth:sanctum`, `active.session` | Retrieve authenticated user's profile (`UserResource`) |
| `PUT` / `PATCH` | `/api/v1/profile` | `auth:sanctum`, `active.session` | Update allowlisted fields (`name`, `job_title`, `phone`) |
| `PUT` | `/api/v1/profile/password` | `auth:sanctum`, `active.session`, `throttle:profile-password` | Verify current password, update hash, revoke all Sanctum tokens |
| `POST` | `/api/v1/profile/avatar` | `auth:sanctum`, `active.session`, `throttle:profile-avatar` | Upload/replace avatar (`512x512` normalised on private storage) |
| `DELETE` | `/api/v1/profile/avatar` | `auth:sanctum`, `active.session`, `throttle:profile-avatar` | Remove user's avatar and clear DB reference |
| `GET` | `/api/v1/profile/avatar/{user}` | HMAC temporary signature (`api.v1.profile.avatar.show`) | Stream private avatar bytes with security headers |
| `PATCH` | `/api/v1/profile/preferences` | `auth:sanctum`, `active.session` | Persist `theme_preference` (`light`, `dark`, `system`) |

---

## Validation & Security Rules

- **Profile Update (`UpdateProfileRequest`):**
  - Allows `name` (`sometimes|required|string|max:255`), `job_title` (`sometimes|nullable|string|max:100`), `phone` (`sometimes|nullable|string|max:30|regex:/^[0-9+\-\s().]{7,30}$/`).
  - Explicitly sets `prohibited` on `id`, `user_id`, `email`, `employee_number`, `status`, `role`, `roles`, `permissions`, `tenant_id`, `organization_id`, `company_id`, `department_id`, `team_id`, `password`, `password_confirmation`, `avatar_path`, `theme_preference`.
- **Password Change (`UpdatePasswordRequest` + `UserObserver`):**
  - Requires `current_password` verified with `Hash::check`.
  - Requires `password` (`min:8`, mixed case, numbers, `confirmed`, `different:current_password`).
  - Saving `$user->password` invokes `UserObserver::updated()`, which revokes **all** Sanctum tokens and records `auth` / `tokens_revoked` (`reason: password_changed`), requiring full re-authentication via `/api/v1/auth/login`.
  - Response returns `{ "success": true, "message": "...", "data": { "requires_relogin": true } }` (never returns passwords or hashes).
- **Preferences (`UpdatePreferencesRequest`):**
  - Requires `theme_preference` in `['light', 'dark', 'system']`. `UserResource` falls back to `system` when stored preference is `null`.
- **Rate Limits (`AppServiceProvider`):**
  - `profile-password`: 5 requests/minute keyed by `user_id | ip`.
  - `profile-avatar`: 10 requests/minute keyed by `user_id | ip`.

---

## Private Avatar Storage, Security & Production Considerations

- **Storage Disk:** Configurable via `PROFILE_AVATAR_DISK` (`config/profile.php`, default `'local'` -> `storage/app/private`). Stored as `avatars/{tenant_id}/{uuid}.{ext}` (never client filenames).
- **Image Processing:** `UploadAvatarRequest` restricts uploads to `jpg,jpeg,png,webp` (`image/jpeg`, `image/png`, `image/webp`), max `2048 KB`, `64..4096 px`. `ProfileService` decodes via Intervention Image v4 GD driver, auto-orients, center-crops to `512 × 512`, and re-encodes to strip EXIF metadata (`PngEncoder` for PNG, `JpegEncoder(quality: 85, strip: true)` for JPEG/WebP).
- **Safe Replacement:** Writes new file first; if storage fails (`500`) or DB save fails, the existing avatar and DB reference remain intact. Previous file deletion runs only after the DB reference succeeds.
- **Signed Streaming:** `UserResource` exposes `avatar_url` as a relative temporary signed route (`/api/v1/profile/avatar/{user}?v=<hash>&expires=...&signature=...`) plus `has_avatar`. Raw `avatar_path` is hidden in `User` and omitted from resources and audit logs. Streaming checks `hasValidSignature(absolute: false)`, active user/tenant status, `SAFE_AVATAR_PATH_PATTERN`, and `v` version hash match, returning `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, and `Cache-Control: private, max-age=3600`.
- **Deployment Limitations (Stage B / Production Notes):**
  - Render starter containers use ephemeral container disks: locally stored avatars on `local` disk will disappear across container restarts/deploys unless backed by a **Render Persistent Disk** mounted at `/var/www/html/storage/app/private` or an **S3-compatible bucket** (`PROFILE_AVATAR_DISK=s3` + `league/flysystem-aws-s3-v3`).
  - `assetforge-api/Dockerfile` currently configures GD with `--with-freetype --with-jpeg`; add `libwebp-dev` and `--with-webp` before accepting WebP uploads in production containers.
