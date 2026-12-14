# REST API Reference

This document provides a complete specification for all HTTP Route Handlers available in the **Do Not Disturb** Next.js application.

---

## 1. Authentication & Conventions

### 1.1 Base URL
All API endpoints are hosted under `/api` on the application domain:
- Local development: `http://localhost:3000/api`
- Production: `https://www.donotdistrb.com/api`

### 1.2 Session Handling
`getCurrentUser()` in `lib/auth.ts` accepts either of two HTTP-only cookies:
- **Auth.js session** (`authjs.session-token`): issued by the Auth.js Credentials and Google providers (`/api/auth/[...nextauth]`). This is the primary sign-in path.
- **`dnd_session_token`**: issued by `/api/auth/register` and the Google popup sign-in (`POST /api/auth/google`). Format `<base64urlPayload>.<hmacSignature>`, payload `{ "userId", "sid", "issuedAt", "expiresAt" }`, valid for 30 days.

Every sign-in creates a row in `auth_sessions`, and both cookies carry its id (`sid`). Each request checks that the session exists, belongs to the user, is not revoked and has not expired, so sessions can be revoked server-side (logout, "sign out on all devices", or a Google sign-in taking over an unverified password account). Tokens without a `sid` are rejected. Bearer authorization headers are not used.

### 1.3 Response Standards
- Successful responses return standard JSON bodies with HTTP `200` or `201`.
- Error responses return JSON formatted as `{ "error": "<Human readable description>" }` with standard HTTP error codes (`400`, `401`, `404`, `409`, `500`).

---

## 2. Authentication Endpoints

### 2.1 Register New Account
Creates a password account, signs it in and emails a verification link. Only `initialPayload.settings` is read (as the initial timer settings); the client then pushes the rest of its guest data through `POST /api/sync`. The account works immediately, but superadmin access requires a verified email. Rate-limited to 5 per hour per IP.

- **Method**: `POST`
- **Path**: `/api/auth/register`
- **Content-Type**: `application/json`

#### Request Body
```json
{
  "email": "user@example.com",
  "password": "strongPassword123",
  "name": "Alex Mercer",
  "initialPayload": {
    "blocklist": [],
    "shortcuts": [],
    "settings": {},
    "presets": [],
    "deflectionLogs": [],
    "primaryAnchor": "Write presentation slides",
    "sessionIntent": "Outline introduction",
    "visualMode": "garden",
    "shortcutsEnabled": true
  }
}
```

#### Response (201 Created)
```json
{
  "success": true,
  "user": {
    "id": "cm4abc1230000xyz",
    "email": "user@example.com",
    "name": "Alex Mercer",
    "avatarUrl": null,
    "emailVerified": false
  },
  "verificationSent": true
}
```

#### Error Codes
- `400 Bad Request`: Email missing/invalid or password not 8–128 characters.
- `429 Too Many Requests`: Rate limit reached.
- `409 Conflict`: An account with the specified email already exists.

---

### 2.2 Login User
Email/password sign-in goes through the Auth.js Credentials provider (`signIn("credentials")` from `next-auth/react`, handled by `/api/auth/[...nextauth]`). It is rate-limited per IP and per email. There is no separate `/api/auth/login` route.

---

### 2.3 Logout User
Revokes the current server session and clears the session cookies. With `{ "all": true }`, revokes every session of the signed-in user ("sign out on all devices").

- **Method**: `POST`
- **Path**: `/api/auth/logout`
- **Body (optional)**: `{ "all": true }`

#### Response (200 OK)
```json
{
  "success": true
}
```

---

### 2.4 Get Current User Session
Returns the authenticated user details for the active session.

- **Method**: `GET`
- **Path**: `/api/auth/me`

#### Response (200 OK — Authenticated)
```json
{
  "authenticated": true,
  "user": {
    "id": "cm4abc1230000xyz",
    "email": "user@example.com",
    "name": "Alex Mercer",
    "avatarUrl": null,
    "emailVerified": true
  }
}
```

#### Response (200 OK — Unauthenticated / Guest)
```json
{
  "authenticated": false,
  "user": null
}
```

---

### 2.5 Google Sign-In
- **`GET /api/auth/google`**: returns `{ "configured": boolean, "clientId": string | null }` for the browser popup.
- **`POST /api/auth/google`**: body `{ "accessToken": "<GIS access token>" }`. The token must be issued to this app's client ID and belong to a verified Google email. Responds like register. Guest data is merged afterwards by the client's `POST /api/sync`.
- If the popup is blocked, the client falls back to the Auth.js Google provider redirect (`/api/auth/signin/google`).
- Both Google paths mark the account's email as verified. If the email belonged to an **unverified** password account, its password is removed and its sessions are revoked, since that account may have been registered by someone who doesn't own the address.

---

### 2.6 Password Reset
- **`POST /api/auth/password-reset`**: body `{ "email" }`. Emails a reset link valid for 1 hour if the account exists. The response is the same whether or not it does, so it can't be used to find registered emails. Limited to 10 per hour per IP and 3 emails per hour per address.
- **`POST /api/auth/password-reset/confirm`**: body `{ "token", "password" }` (8–128 characters). Sets the new password, marks the email verified (the link proves ownership), and **signs out every existing session**. Returns `{ "success": true, "email" }`; the reset page then signs in with the new password. Tokens are single-use and stored only as SHA-256 hashes.
- The link opens `/reset-password?token=…`.

### 2.7 Delete Account
- **`DELETE /api/account`**: signed-in only. Body `{ "confirmEmail": "<the account email>" }`. Permanently deletes the user and all cloud data (sessions, XP, achievements, blocklist, shortcuts, settings, preferences, challenges sent, login sessions); the user's name is removed from challenges they accepted. Clears the session cookies. Limited to 5 attempts per hour.

### 2.8 Email Verification
- **`GET /api/auth/verify-email?token=…`**: the link from the verification email. Tokens are single-use, stored only as SHA-256 hashes, and expire after 24 hours. Redirects to `/?verified=1` on success or `/?verified=0` if the link is invalid or expired; the app shows the result in the sync modal.
- **`POST /api/auth/verify-email`**: signed-in only. Sends a new link (replacing older ones). Limited to 3 per hour per user. Returns `{ "success": true }`, `{ "success": true, "alreadyVerified": true }`, or `429` / `502` errors.

Emails are sent through Resend (`RESEND_API_KEY`, `EMAIL_FROM`). Without a key in development, the message is printed to the server console.

---

## 3. Synchronization Endpoints

### 3.1 Fetch Cloud State
Fetches all user data from PostgreSQL, including blocklists, shortcuts, settings, presets, streak metrics, and recent sessions.

- **Method**: `GET`
- **Path**: `/api/sync`

#### Response (200 OK)
```json
{
  "blocklist": [
    {
      "id": "cm4def456",
      "url": "youtube.com",
      "domain": "youtube.com",
      "active": true,
      "deflections": 14,
      "icon": "video"
    }
  ],
  "shortcuts": [
    {
      "actionType": "toggleTimer",
      "keys": ["Space"]
    }
  ],
  "settings": {
    "deepFocusMinutes": 25,
    "shortBreakMinutes": 5,
    "longBreakMinutes": 15,
    "longBreakCadence": 4,
    "autoStartBreaks": true,
    "autoStartFocus": false,
    "strictBlocking": "STRICT",
    "acousticPreset": "rain",
    "bgAmbienceVolume": 65,
    "completionChime": true,
    "autoPlayAudio": true,
    "theme": "SYSTEM"
  },
  "presets": [
    {
      "name": "Deep Focus",
      "focusMinutes": 50,
      "shortBreak": 10,
      "longBreak": 20,
      "cycles": 4
    }
  ],
  "streak": {
    "currentStreak": 5,
    "longestStreak": 12,
    "totalFocusHours": 42.5,
    "lastActiveDate": "2026-10-27"
  },
  "spotifyPrefs": {
    "selectedPlaylistUri": "spotify:playlist:37i9dQZF1DWZeKCadgRdKQ",
    "selectedPlaylistName": "Deep Focus",
    "selectedPlaylistOwner": "Spotify Focus",
    "audioSource": "spotify",
    "autoPlayOnFocus": true,
    "pauseOnBreak": true,
    "lastPlayedTrackUri": null
  },
  "primaryAnchor": "Finish presentation slides",
  "sessionIntent": "Draft executive summary",
  "milestones": [
    {
      "id": "ms_1730000000000",
      "text": "Draft executive summary",
      "completed": false,
      "createdAt": 1730000000000
    }
  ],
  "visualMode": "classic",
  "shortcutsEnabled": true,
  "sessions": []
}
```

#### Error Codes
- `401 Unauthorized`: User is not authenticated.

---

### 3.2 Synchronize Full State
Uploads client-side state and reconciles it with PostgreSQL.

- **Method**: `POST`
- **Path**: `/api/sync`
- **Content-Type**: `application/json`

#### Request Body
Accepts a full or partial `SyncPayload`:
```json
{
  "blocklist": [
    {
      "url": "reddit.com",
      "active": true,
      "deflections": 3,
      "icon": "chat"
    }
  ],
  "shortcuts": [
    {
      "actionType": "toggleTimer",
      "keys": ["Space"]
    }
  ],
  "settings": {
    "deepFocusMinutes": 30
  },
  "sessions": []
}
```

#### Response (200 OK)
```json
{
  "success": true,
  "syncedAt": "2026-10-27T20:50:00.000Z",
  "payload": { ... }
}
```

---

### 3.3 Synchronize Blocklist Only
Lightweight endpoint for updating only the blocked websites collection.

- **Method**: `POST`
- **Path**: `/api/sync/blocklist`
- **Content-Type**: `application/json`

#### Request Body
```json
{
  "blocklist": [
    {
      "url": "x.com",
      "active": true,
      "deflections": 8,
      "icon": "hash"
    }
  ]
}
```

#### Response (200 OK)
```json
{
  "success": true,
  "count": 1
}
```

---

### 3.4 Synchronize Shortcuts Only
Updates user keyboard shortcuts bindings.

- **Method**: `POST`
- **Path**: `/api/sync/shortcuts`
- **Content-Type**: `application/json`

#### Request Body
```json
{
  "shortcuts": [
    {
      "actionType": "toggleTimer",
      "keys": ["Space"]
    },
    {
      "actionType": "resetTimer",
      "keys": ["R"]
    }
  ]
}
```

---

## 4. Extension Assets Endpoint

### 4.1 Download Packaged Extension
Streams the compiled browser extension archive as a downloadable attachment.

- **Method**: `GET`
- **Path**: `/api/extension/download`

#### Headers Returned
- `Content-Type`: `application/zip`
- `Content-Disposition`: `attachment; filename="do-not-disturb-extension.zip"`

#### Response
Binary ZIP stream of the `extension/` directory.

---

## 5. Live Timer Telemetry Endpoint

### 5.1 Report Active Timer Status
Reports real-time timer state transitions (`start`, `pause`, `heartbeat`, `stop`) for the Superadmin live feed. Supports both authenticated Cloud Sync users and anonymous guests. A guest without a valid `guestToken` gets a new server-signed one in the response; the browser keeps it in `sessionStorage` for that tab only. Because the token is signed, nobody can overwrite another guest's row by guessing its id. Rate-limited to 60 updates per minute. Raw focus goals/intent strings are never transmitted; only a boolean `hasAnchor` indicator is sent.

- **Method**: `POST`
- **Path**: `/api/timer/status`
- **Content-Type**: `application/json`

#### Request Body
```json
{
  "action": "start",
  "mode": "focus",
  "isRunning": true,
  "plannedSeconds": 1500,
  "remainingSeconds": 1485,
  "endsAt": 1762086000000,
  "cycle": 1,
  "totalCycles": 4,
  "hasAnchor": true,
  "guestToken": "3F9A1B7C2D4E.Xb2k..."
}
```

#### Response (200 OK)
```json
{
  "ok": true,
  "synced": true,
  "active": true,
  "guestToken": "3F9A1B7C2D4E.Xb2k..."
}
```
`guestToken` is only present when a new guest token was issued.

---

## 6. Superadmin Telemetry & Maintenance Endpoints

All `/api/admin/*` endpoints require an authenticated session whose email matches `SUPERADMIN_EMAIL` or `SUPERADMIN_EMAILS` via `getSuperAdminUser()`.

### 6.1 Fetch Superadmin Platform Telemetry
Returns real-time active timer sessions (Signed-In + Local Guests), user growth & retention metrics (DAU/WAU/MAU, activation rate, 14-day trend), productivity health (protocols, 24h rhythm, completion rate), `k`-anonymized global blocker leaderboard, zero-PII sensory/visualizer adoption, storage hygiene counts, and the user directory.

- **Method**: `GET`
- **Path**: `/api/admin`

#### Error Codes
- `403 Forbidden`: Caller is not authenticated as a configured Superadmin.

---

### 6.2 Prune Orphaned & Stale Records
Deletes unlinked (`userId: null`) finished session records, unlinked deflection/blocklist rows, expired `RUNNING` sessions (>2 minutes past `endsAt`), and stale `PAUSED` timers (>1 hour untouched).

- **Method**: `POST`
- **Path**: `/api/admin`
- **Content-Type**: `application/json`

#### Request Body
```json
{
  "action": "prune_orphaned"
}
```

#### Response (200 OK)
```json
{
  "success": true,
  "prunedCount": 4
}
```

---

### 6.3 Delete User Account
Permanently deletes a non-superadmin user account and all associated focus sessions, blocklists, settings, shortcuts, streaks, and gamification records. Superadmin accounts are protected and cannot be deleted through this endpoint.

- **Method**: `DELETE`
- **Path**: `/api/admin/users/[id]`

#### Response (200 OK)
```json
{
  "success": true,
  "deletedUserId": "cm4abc1230000xyz"
}
```

#### Error Codes
- `400 Bad Request`: Attempted to delete own account or a protected Superadmin account.
- `403 Forbidden`: Caller is not a Superadmin.
- `404 Not Found`: Target user ID does not exist.

---

## 7. Spotify Integration Endpoints

All Spotify endpoints operate statelessly with token sessions encrypted in the `dnd_spotify_session` HTTP-only cookie. Tokens are refreshed silently in the background when expired.

### 7.1 Initiate Spotify Authorization
Generates a cryptographically secure CSRF state token, stores it in the `dnd_spotify_oauth_state` cookie (10-minute expiry), and redirects the user to the Spotify Accounts authorization portal. When invoked with `?format=json`, returns whether Spotify client credentials are configured.

- **Method**: `GET`
- **Path**: `/api/spotify/auth`
- **Query Parameters**:
  - `format` *(optional)*: `json` — returns configuration status instead of triggering redirect.

#### Response (`format=json`, 200 OK)
```json
{
  "configured": true,
  "redirectUri": "http://127.0.0.1:3000/callback"
}
```

#### Response (Standard browser navigation)
- HTTP `302 Redirect` to `https://accounts.spotify.com/authorize?response_type=code&client_id=...&scope=...&redirect_uri=...&state=...&show_dialog=true`
- Sets cookie: `dnd_spotify_oauth_state=<24-byte-hex-state>; HttpOnly; SameSite=Lax; Max-Age=600; Path=/`

---

### 7.2 Spotify OAuth Callback (Redirect Mode)
Target endpoint when `SPOTIFY_REDIRECT_URI` points directly to `/api/spotify/callback`. Verifies CSRF state, exchanges the authorization code for access and refresh tokens, fetches user profile information, seals the session with AES-256-GCM, and redirects to `/callback`.

- **Method**: `GET`
- **Path**: `/api/spotify/callback`
- **Query Parameters**:
  - `code` *(required on success)*: Single-use Spotify authorization code.
  - `state` *(required)*: CSRF state token to verify against `dnd_spotify_oauth_state` cookie.
  - `error` *(optional)*: Error code if authentication was denied or cancelled by the user.

#### Response (302 Redirect)
- Success: Redirects to `/callback?status=success&provider=spotify&account=<displayName>` with `dnd_spotify_session` cookie set.
- Error / Cancelled: Redirects to `/callback?status=error&provider=spotify&error=<errorCode>&message=<message>`.

---

### 7.3 Spotify OAuth Callback (Client Exchange Mode)
Used by `app/callback/page.tsx` when `SPOTIFY_REDIRECT_URI` points to the frontend page `/callback`. Enables frontend-mediated single-use authorization code exchange, protecting against React Strict Mode duplicate invocations via in-memory deduplication.

- **Method**: `POST`
- **Path**: `/api/spotify/callback`
- **Content-Type**: `application/json`

#### Request Body
```json
{
  "code": "AQB_1234567890_code",
  "state": "8a3d...csrf_state",
  "redirectUri": "http://127.0.0.1:3000/callback"
}
```

#### Response (200 OK)
```json
{
  "ok": true,
  "user": {
    "id": "spotify_user_id",
    "displayName": "Alex Mercer",
    "email": "alex@example.com",
    "avatarUrl": "https://i.scdn.co/image/ab6775700000ee85...",
    "product": "premium",
    "profileUrl": "https://open.spotify.com/user/spotify_user_id"
  }
}
```

#### Error Codes
- `400 Bad Request`: Code missing, invalid/expired code, or CSRF state mismatch.
- `500 Internal Server Error`: Spotify Accounts service unreachable.

---

### 7.4 Check Spotify Connection Status
Returns whether Spotify credentials are configured on the server, whether the current user has an active, authenticated Spotify session, and the associated profile details.

- **Method**: `GET`
- **Path**: `/api/spotify/status`

#### Response (Connected, 200 OK)
```json
{
  "configured": true,
  "connected": true,
  "redirectUri": "http://127.0.0.1:3000/callback",
  "user": {
    "id": "spotify_user_id",
    "displayName": "Alex Mercer",
    "email": "alex@example.com",
    "avatarUrl": "https://i.scdn.co/image/...",
    "product": "premium",
    "profileUrl": "https://open.spotify.com/user/spotify_user_id"
  }
}
```

#### Response (Disconnected, 200 OK)
```json
{
  "configured": true,
  "connected": false,
  "redirectUri": "http://127.0.0.1:3000/callback",
  "user": null
}
```

---

### 7.5 Disconnect Spotify Account
Disconnects Spotify by clearing the encrypted `dnd_spotify_session` session cookie.

- **Method**: `DELETE`
- **Path**: `/api/spotify/status`

#### Response (200 OK)
```json
{
  "success": true,
  "connected": false
}
```

---

### 7.6 Retrieve Spotify Playlists & Playlist Tracks
Fetches the authenticated user's private and public playlists from the Spotify Web API (with automatic `401` token refresh retry, `/v1/users/{id}/playlists` fallback, pagination, and structured `errorCode` diagnostics). When `?playlistId=<id>` is provided, resolves both the playlist metadata (`playlist`) and track list (`tracks`) via the Spotify Web API or Spotify's public Embed SSR + oEmbed fallback.

- **Method**: `GET`
- **Path**: `/api/spotify/playlists`
- **Query Parameters**:
  - `playlistId` *(optional)*: Spotify playlist ID (e.g. `37i9dQZF1DWZeKCadgRdKQ`) to resolve full playlist metadata and tracks.

#### Response (200 OK)
```json
{
  "connected": true,
  "user": {
    "displayName": "Alex Mercer"
  },
  "playlists": [
    {
      "id": "37i9dQZF1DWZeKCadgRdKQ",
      "uri": "spotify:playlist:37i9dQZF1DWZeKCadgRdKQ",
      "name": "Deep Focus",
      "description": "Keep calm and focus with ambient and post-rock textures.",
      "imageUrl": "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=360&q=80",
      "tracksTotal": 185,
      "ownerName": "Spotify Focus",
      "externalUrl": "https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ",
      "isCurated": false
    }
  ],
  "curated": [
    {
      "id": "37i9dQZF1DWZeKCadgRdKQ",
      "uri": "spotify:playlist:37i9dQZF1DWZeKCadgRdKQ",
      "name": "Deep Focus",
      "description": "Keep calm and focus with ambient and post-rock textures.",
      "imageUrl": "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=360&q=80",
      "tracksTotal": 185,
      "ownerName": "Spotify Focus",
      "externalUrl": "https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ",
      "isCurated": true
    }
  ]
}
```

---

### 7.7 Query Active or Specific Track Metadata
Fetches track details (name, artist, album, artwork URL) for a given Spotify track ID or URI, or queries the currently active playback session. Automatically falls back to Spotify's public oEmbed service if the user is unauthenticated or the Web API call fails.

- **Method**: `GET`
- **Path**: `/api/spotify/current-track`
- **Query Parameters**:
  - `uri` *(optional)*: Full track URI (e.g. `spotify:track:4cOdK2wGLETKBW3PvgPWqT`).
  - `id` *(optional)*: Alphanumeric Spotify track ID (e.g. `4cOdK2wGLETKBW3PvgPWqT`).

#### Response (Track Found, 200 OK)
```json
{
  "success": true,
  "title": "Time",
  "artist": "Hans Zimmer",
  "album": "Inception (Original Motion Picture Soundtrack)",
  "artworkUrl": "https://i.scdn.co/image/ab67616d0000b273...",
  "uri": "spotify:track:4cOdK2wGLETKBW3PvgPWqT",
  "isPlaying": true
}
```

#### Response (No Active Track Playing, 200 OK)
```json
{
  "success": true,
  "isPlaying": false,
  "title": "",
  "artist": ""
}
```

---

### 7.8 Two-Way Spotify Connect & Web Playback SDK Control
Provides real-time playback synchronization with the user's Spotify desktop/mobile app and issues fresh access tokens for the browser's `window.Spotify.Player` (Web Playback SDK) instance.

- **Methods**: `GET`, `POST`, `PUT`
- **Path**: `/api/spotify/player`
- **Query Parameters (`GET`)**:
  - `token=1` *(optional)*: Returns `{ connected, accessToken, expiresAt, scope, hasPlaybackControlScope, canStream, product }` for Web Playback SDK initialization.
  - `devices=1` *(optional)*: Includes the list of available Spotify Connect devices (`/v1/me/player/devices`).

#### Response (`GET /api/spotify/player`, 200 OK)
```json
{
  "connected": true,
  "isPlaying": true,
  "progressMs": 42150,
  "contextUri": "spotify:playlist:37i9dQZF1DWZeKCadgRdKQ",
  "track": {
    "id": "4cOdK2wGLETKBW3PvgPWqT",
    "uri": "spotify:track:4cOdK2wGLETKBW3PvgPWqT",
    "title": "Time",
    "artist": "Hans Zimmer",
    "album": "Inception (OST)",
    "artworkUrl": "https://i.scdn.co/image/ab67616d0000b273...",
    "durationMs": 275000
  },
  "device": {
    "id": "4f8a9c...",
    "name": "Do Not Disturb Focus",
    "type": "Computer",
    "isActive": true,
    "volumePercent": 85
  },
  "devices": [],
  "hasPlaybackControlScope": true,
  "canStream": true
}
```

#### Request Body (`POST` / `PUT /api/spotify/player`)
```json
{
  "action": "play",
  "uri": "spotify:track:4cOdK2wGLETKBW3PvgPWqT",
  "contextUri": "spotify:playlist:37i9dQZF1DWZeKCadgRdKQ",
  "deviceId": "4f8a9c..."
}
```
Supported `action` values: `"play"`, `"resume"`, `"pause"`, `"next"`, `"prev"`, `"transfer"`.

#### Response (`POST` / `PUT`, 200 OK)
```json
{
  "ok": true,
  "status": 204
}
```

---

## 8. Leaderboard & Social Flow Endpoints

### 8.1 Fetch Community Leaderboard
Computes real-time rankings across all participants based on focus XP, deep work hours, or daily streaks. Returns the first-place leader (#1), the current user's exact position and percentile, the competitor directly above them with the overtake margin, and surrounding standings.

- **Method**: `GET`
- **Path**: `/api/leaderboard`
- **Query Parameters**:
  - `metric` *(optional)*: `"xp"` (default), `"hours"`, or `"streak"`.
  - `timeframe` *(optional)*: `"all_time"` (default), `"this_month"`, or `"this_week"`.
  - `guestXp` *(optional)*: Local XP score for guest / unauthenticated users.
  - `guestHours` *(optional)*: Local focus hours.
  - `guestStreak` *(optional)*: Local streak count.
  - `guestLevel` *(optional)*: Local user level.
  - `guestName` *(optional)*: Display name for the local user.

#### Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "metric": "xp",
    "timeframe": "all_time",
    "totalParticipants": 25,
    "firstPlace": {
      "rank": 1,
      "id": "contender-1",
      "name": "Elena Vance",
      "level": 32,
      "levelTitle": "Zen Master",
      "score": 18450,
      "scoreDisplay": "18,450 XP",
      "focusHours": 124.5,
      "streak": 28,
      "shieldsRepelled": 412,
      "isCurrentUser": false
    },
    "currentUser": {
      "rank": 14,
      "id": "user_abc",
      "name": "Alex Mercer",
      "level": 4,
      "levelTitle": "Novice Focus",
      "score": 820,
      "scoreDisplay": "820 XP",
      "focusHours": 9.2,
      "streak": 3,
      "shieldsRepelled": 22,
      "percentile": 56,
      "isCurrentUser": true
    },
    "userAbove": {
      "entry": {
        "rank": 13,
        "name": "Zara Novak",
        "score": 950,
        "scoreDisplay": "950 XP"
      },
      "diff": 130,
      "diffDisplay": "130 XP to overtake"
    },
    "userBelow": {
      "entry": {
        "rank": 15,
        "name": "Finnian Murphy",
        "score": 750,
        "scoreDisplay": "750 XP"
      },
      "diff": 70,
      "diffDisplay": "70 XP lead"
    },
    "topEntries": [...]
  }
}
```

---

## 9. Friend Focus Challenges (`/api/challenges`)

Creates, fetches, and resolves head-to-head XP Focus Challenges, stored in the `challenges` table. Outcomes are decided by the server from the accepter's stored sessions, never from what the client claims.

### 9.1 Fetch Challenge(s)
- **Method**: `GET`
- **Path**: `/api/challenges` (or `/api/challenges?id=<challengeId>`)
- **Behavior**:
  - When `id` is provided, returns `{ success: true, challenge }` for that specific challenge link.
  - Without `id`, returns `{ success: true, challenges: [...] }` listing the signed-in user's recent challenges (sent or accepted).

### 9.2 Create Challenge (Auth Required)
- **Method**: `POST`
- **Path**: `/api/challenges`
- **Auth**: Requires an authenticated user (`401 Unauthorized` if signed out).
- **Body**: `{ "betXp": 50, "challengerName": "Alex" }` (`betXp` is clamped to 10–500). Rate-limited to 20 per hour.
- **Response**: `{ "success": true, "challenge": { "id": "ch_...", "betXp": 50, "status": "pending", ... } }`

### 9.3 Accept or Resolve Challenge
- **Method**: `PATCH`
- **Path**: `/api/challenges`
- **Body**: `{ "id": "ch_...", "action": "accept" | "won" | "lost", "accepterName": "Sam", "session": { ...optional finished session } }`
- **accept**: any signed-in user except the challenger; only while the challenge is pending (`409` if someone else accepted first).
- **won / lost**: only the accepter (`403` otherwise), only once accepted. The optional `session` is stored like a synced session; the server then resolves the challenge from the first staked FOCUS session finished after acceptance: `won` if it was completed, `lost` if it was stopped early. The `action` value itself does not decide the outcome. Challenges are also resolved on every `POST /api/sync`.

---

## 10. Sync Extensions & Defaults (`/api/sync`)

- `settings.lockSettingsDuringFocus` defaults to `true` across local settings, sync sanitization, and PostgreSQL (`user_settings`).
- Preferences are stored one row per key in `user_preferences` (keys: `visual_mode`, `shortcuts_enabled`, `primary_anchor`, `session_intent`, `session_milestones`, `adaptive_intervals`, `intent_whitelist`, `stake_vault`, `spotify_prefs`, `time_zone`). `user_shortcuts` holds only real keyboard shortcuts.
  - `settings.adaptiveIntervals` (`adaptive_intervals`): Enables **Smart Session Lengths**.
  - `intentWhitelist` (`intent_whitelist`): Array of allowed work-reason keywords for 10-minute passes on `/blocked`.
  - `stakeVault` (`stake_vault`): **Focus Challenge** win/loss totals and active XP bet.
  - `timeZone` (`time_zone`): IANA time zone, used to compute streak days on the server.
- XP, level, streaks, shield totals and **achievements** in the response are **computed by the server** by replaying stored sessions through `lib/gamification/xp-rules.ts`; client-sent totals and achievement lists are ignored. Each session's `stakeXp` (0–500) is won or lost when the session is completed or stopped.
- Pushed sessions are rejected if they end in the future (beyond 5 minutes of clock drift) or if a focus session's focused time overlaps another focus session, already stored or in the same push.
