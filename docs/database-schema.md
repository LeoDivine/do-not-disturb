# Database Schema & Data Models

This document describes the PostgreSQL database architecture, Prisma ORM 7 models, entity relationships, and indexing strategies for **Do Not Disturb**.

---

## 1. Overview & Configuration

- **Database Engine**: PostgreSQL 14+
- **ORM**: Prisma ORM 7
- **Driver Adapter**: `@prisma/adapter-pg`
- **Client Output**: `lib/generated/prisma`
- **Schema File**: `prisma/schema.prisma`

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    users ||--o| user_settings : "has preferences"
    users ||--o| user_streaks : "maintains"
    users ||--o| user_gamification : "tracks flow progression"
    users ||--o{ user_achievements : "earns"
    users ||--o{ focus_sessions : "records"
    users ||--o{ blocked_websites : "configures"
    users ||--o{ deflection_events : "incurs"
    users ||--o{ tags : "creates"
    users ||--o{ daily_focus_metrics : "aggregates"
    users ||--o{ user_shortcuts : "customizes"
    users ||--o{ timer_presets : "saves"
    users ||--o{ user_preferences : "stores"
    users ||--o| live_timer_sessions : "runs"
    users ||--o{ challenges : "sends / accepts"
    users ||--o{ auth_sessions : "signs in with"
    users ||--o{ email_verification_tokens : "verifies with"
    users ||--o{ password_reset_tokens : "resets with"

    tags ||--o{ focus_sessions : "categorizes"
    focus_sessions ||--o{ deflection_events : "contains"
    blocked_websites ||--o{ deflection_events : "logs attempts on"

    users {
        string id PK
        string email UK
        string name
        string passwordHash
        string avatarUrl
        datetime createdAt
        datetime updatedAt
    }

    user_settings {
        string id PK
        string userId FK, UK
        int deepFocusMinutes
        int shortBreakMinutes
        int longBreakMinutes
        int longBreakCadence
        boolean autoStartBreaks
        boolean autoStartFocus
        enum strictBlocking
        boolean blockDuringBreaks
        string acousticPreset
        int bgAmbienceVolume
        boolean completionChime
        boolean autoPlayAudio
        enum theme
    }

    focus_sessions {
        string id PK
        string sessionCode
        string userId FK
        enum mode
        enum status
        string protocol
        string goal
        int plannedDuration
        int actualDuration
        int deflectionsCount
        datetime startedAt
        datetime completedAt
    }

    blocked_websites {
        string id PK
        string userId FK
        string url
        int deflections
        boolean active
        string icon
    }

    deflection_events {
        string id PK
        string userId FK
        string sessionId FK
        string websiteId FK
        string url
        string path
        datetime attemptedAt
    }

    user_streaks {
        string id PK
        string userId FK, UK
        int currentStreak
        int longestStreak
        date lastActiveDate
        float totalFocusHours
    }
```

---

## 3. Enums

### 3.1 `SessionMode`
Defines the timer category:
- `FOCUS`: Dedicated work interval (default: 25 minutes).
- `SHORT_BREAK`: Quick restorative pause (default: 5 minutes).
- `LONG_BREAK`: Extended rest interval after completing a cycle of focus sessions (default: 15 minutes).

### 3.2 `SessionStatus`
Represents the current lifecycle status of a session:
- `RUNNING`: Timer actively decrementing.
- `PAUSED`: Timer suspended by the user.
- `COMPLETED`: Planned duration reached successfully.
- `STOPPED`: Manually terminated before time elapsed.
- `CANCELLED`: Abandoned session.

Only finished sessions (`COMPLETED`, `STOPPED`, `CANCELLED`) are stored in `focus_sessions`; timers in progress live in `live_timer_sessions`.

### 3.5 `LiveTimerStatus`
- `RUNNING`, `PAUSED`: state of a timer currently shown on the admin live feed.

### 3.6 `ChallengeStatus`
- `PENDING` → `ACCEPTED` → `WON` or `LOST`.

### 3.3 `BlockingBehavior`
Controls extension blocking enforcement policy:
- `STRICT`: Blocking rules remain active even when the timer is paused.
- `SUSPEND`: Blocking rules are temporarily suspended while the timer is in a paused state.

### 3.4 `ThemePreference`
UI appearance preference:
- `LIGHT`: Serene bright palette.
- `DARK`: Low-light focused theme.
- `SYSTEM`: Matches the user operating system preference.

---

## 4. Model Specifications

### 4.1 `User` (`users`)
Stores core user identity and serves as the anchor for all personalized data.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK, `@default(cuid())` | Unique user identifier. |
| `email` | String | Unique, Nullable | Account email address. |
| `name` | String | Nullable | User display name. |
| `passwordHash` | String | Nullable | `scrypt` salt and hash (`salt:key`). |
| `avatarUrl` | String | Nullable | Profile image URL. |
| `emailVerified` | DateTime | Nullable | When the email was confirmed (verification link or Google sign-in). Required for superadmin access. |
| `createdAt` | DateTime | `@default(now())` | Account registration date. |
| `updatedAt` | DateTime | `@updatedAt` | Last profile update. |

---

### 4.2 `UserSettings` (`user_settings`)
One-to-one user configuration for timer intervals, audio presets, and blocking policies.

| Column | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Primary key. |
| `userId` | String | FK, Unique, Cascade | Reference to `User.id`. |
| `deepFocusMinutes`| Int | `25` | Focus session length in minutes. |
| `shortBreakMinutes`| Int | `5` | Short break duration. |
| `longBreakMinutes` | Int | `15` | Long break duration. |
| `longBreakCadence` | Int | `4` | Focus sessions before a long break. |
| `autoStartBreaks` | Boolean| `true` | Automatically starts breaks when focus ends. |
| `autoStartFocus` | Boolean| `false` | Automatically starts next focus block. |
| `strictBlocking` | Enum | `STRICT` | Strictness policy during paused states. |
| `blockDuringBreaks`| Boolean| `false` | Enforce domain blocking during breaks. |
| `acousticPreset` | String | `"rain"` | Default ambient sound ("rain", "binaural", "space"). |
| `bgAmbienceVolume`| Int | `65` | Ambience volume level (0–100%). |
| `completionChime` | Boolean| `true` | Play chime sound upon session completion. |
| `autoPlayAudio` | Boolean| `true` | Play audio automatically when timer starts. |
| `theme` | Enum | `SYSTEM` | Visual theme mode. |

---

### 4.3 `FocusSession` (`focus_sessions`)
Individual records of focused work sessions and completed breaks.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Session ID. |
| `sessionCode` | String | Nullable | Formatted code for display (e.g. `#SESS-4029`). |
| `userId` | String | FK, SetNull | Associated user. |
| `mode` | `SessionMode` | Default `FOCUS` | Mode of the session. |
| `status` | `SessionStatus`| Default `COMPLETED` | Outcome of the session. |
| `goal` | String | Nullable | Primary objective for the session. |
| `plannedDuration` | Int | Required | Target duration in seconds. |
| `actualDuration` | Int | Required | Actual focused duration in seconds. |
| `deflectionsCount`| Int | Default `0` | Number of deflected distraction attempts. |
| `stakeXp` | Int | Default `0` | XP staked on this session (0–500); won if completed, lost otherwise. |
| `cycle` / `totalCycles` | Int | Default `1` / `4` | Position in the focus cycle (used by the Ultradian Flow milestone). |
| `startedAt` | DateTime | Default `now()` | Start timestamp. |
| `completedAt` | DateTime | Nullable | Completion timestamp. |

---

### 4.4 `BlockedWebsite` (`blocked_websites`)
Target domains registered for distraction blocking.

| Column | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Unique identifier. |
| `userId` | String | FK, Cascade | Associated user ID. |
| `url` | String | Required, unique per user (`@@unique([userId, url])`) | Normalized domain name without `www.` (e.g., `youtube.com`). |
| `deflections` | Int | `0` | Cumulative deflection tally. |
| `active` | Boolean | `true` | Blocking enabled/disabled toggle. |
| `icon` | String | `"link"` | UI category icon name. |

---

### 4.5 `DeflectionEvent` (`deflection_events`)
Granular logs of each deflected navigation attempt during an active focus block.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Event ID. |
| `userId` | String | FK, Cascade | User encountering the block. |
| `sessionId` | String | FK, SetNull | Active session when event occurred. |
| `websiteId` | String | FK, SetNull | Blocked domain reference. |
| `url` | String | Required | Domain attempted. |
| `path` | String | Nullable | Subpath attempted (e.g., `/shorts`). |
| `attemptedAt` | DateTime | Default `now()` | Event timestamp. |

---

### 4.6 `DailyFocusMetric` (`daily_focus_metrics`)
Pre-aggregated rollups for analytics charts and daily productivity reports.

| Column | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Primary key. |
| `userId` | String | FK, Cascade | Associated user ID. |
| `date` | DateTime (`@db.Date`)| Required | Calendar day. |
| `totalFocusSeconds`| Int | `0` | Cumulative seconds focused on that day. |
| `completedSessions`| Int | `0` | Completed focus intervals. |
| `interruptedSessions`| Int | `0` | Abandoned or cancelled sessions. |
| `totalDeflections` | Int | `0` | Blocked distractions count on that date. |

---

### 4.7 `UserShortcut` (`user_shortcuts`)
Custom keybindings mapped to application actions (e.g. `["Space"]` for toggle timer).

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Primary key. |
| `userId` | String | FK, Cascade | Associated user ID. |
| `actionType` | String | Required | Action identifier (e.g. `toggleTimer`). |
| `keys` | String[] | Required | Key array (e.g. `["Ctrl", "Alt", "F"]`). |

Action types starting with `__` are rejected; preferences and challenges have their own tables.

---

### 4.8 `UserStreak` (`user_streaks`)
Streak tracking and aggregate focus hours.

| Column | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Primary key. |
| `userId` | String | FK, Unique, Cascade | Associated user. |
| `currentStreak` | Int | `0` | Consecutive active focus days. |
| `longestStreak` | Int | `0` | Best streak achieved. |
| `lastActiveDate` | DateTime (`@db.Date`)| Nullable | Most recent active day. |
| `totalFocusHours`| Float | `0.0` | Lifetime focus hours. |

---

### 4.9 `UserGamification` (`user_gamification`)
Tracks overall Flow XP, current level tier, Rest Day tokens, and lifetime deflection shields absorbed.

| Column | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Primary key. |
| `userId` | String | FK, Unique, Cascade | Associated user ID. |
| `level` | Int | `1` | Current flow level. |
| `currentXp` | Int | `0` | Current XP within active level. |
| `nextLevelXp` | Int | `300` | XP required to reach subsequent level. |
| `totalXp` | Int | `0` | Cumulative lifetime Flow XP earned. |
| `streakTokens` | Int | `2` | Compassionate rest day tokens available. |
| `totalShieldsRepelled` | Int | `0` | Lifetime distraction website attempts intercepted. |
| `lastActiveDate` | String | Nullable | Local date of last session activity. |

---

### 4.10 `UserAchievement` (`user_achievements`)
Relational record of unlocked focus milestones and badges for an authenticated user.

| Column | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | String | PK (`cuid`) | Unique identifier. |
| `userId` | String | FK, Cascade | Associated user ID. |
| `achievementId` | String | Required | Milestone catalog identifier (e.g. `iron_will`). |
| `unlockedAt` | DateTime | Default `now()` | Timestamp when milestone was unlocked. |

---

### 4.11 `UserPreference` (`user_preferences`)
Key/value preferences synced across devices, one row per key (`@@unique([userId, key])`). Keys are listed in `lib/preferences.ts` (`visual_mode`, `primary_anchor`, `stake_vault`, `time_zone`, …). `value` holds a string or JSON text.

### 4.12 `LiveTimerSession` (`live_timer_sessions`)
One row per running or paused timer, keyed by `userId` or, for guests, a tab-scoped `guestCode` (both unique). Holds mode, status, planned/remaining duration, `endsAt`, `pausedAt`, cycle info, `hasAnchor` and the deflection count. Rows are deleted when the timer stops and swept when stale (running 2+ minutes past `endsAt`, or paused untouched for 2+ hours).

### 4.13 `Challenge` (`challenges`)
Friend focus challenges: `id` (`ch_…`), `challengerId`/`challengerName`, `betXp`, `status` (`ChallengeStatus`), `accepterId`/`accepterName`, and `createdAt`/`acceptedAt`/`resolvedAt`. Resolved by the server from the accepter's stored sessions.

### 4.14 `AuthSession` (`auth_sessions`)
Server-side record of each sign-in: `userId`, `createdAt`, `expiresAt` (30 days), `revokedAt`, `lastSeenAt` (updated at most every 5 minutes). Session cookies carry this id; revoked or expired sessions are rejected.

### 4.15 `EmailVerificationToken` (`email_verification_tokens`)
Pending email confirmations: `userId`, `tokenHash` (SHA-256 of the emailed token, unique; the token itself is never stored), `expiresAt` (24 hours). Deleted when used or replaced.

### 4.16 `PasswordResetToken` (`password_reset_tokens`)
Pending password resets, same shape as email verification tokens but valid for 1 hour. Using one sets the new password, deletes the user's other reset and verification tokens, and revokes all of their `auth_sessions`.

---

## 5. Database Commands

```bash
# Generate Prisma Client code
pnpm prisma:generate

# Apply migrations in development (creates a new migration when the schema changed)
pnpm prisma:migrate

# Deploy migrations in production
pnpm prisma:deploy

# Open Prisma Studio web inspector
pnpm prisma:studio
```
