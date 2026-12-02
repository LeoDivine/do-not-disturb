# Community Leaderboard Guide

The **Community Leaderboard** (`/leaderboard`) brings calm, intrinsic social motivation to Do Not Disturb. Rather than noisy global feeds or artificial filler profiles, it ranks real platform participants alongside your live local progress—even if you are using the app as an offline guest.

---

## 1. Core Philosophy

- **Real Participants Only**: `getLeaderboardData` (`lib/leaderboard/leaderboard-service.ts`) queries real PostgreSQL user records (`prisma.user`), never dummy or seeded placeholder accounts.
- **Guest Inclusion**: Unauthenticated guests can participate seamlessly. The client sends local `guestXp`, `guestHours`, `guestStreak`, `guestShields`, `guestLevel`, and `guestName` parameters to `/api/leaderboard`, placing the guest dynamically in the live ranking without requiring sign-up.
- **Relative Context Over Vanity**: Instead of forcing users to scroll through hundreds of rows, the UI highlights four key anchors:
  1. **1st Place (`firstPlace`)**: The current Flow Leader.
  2. **User Above (`userAbove`)**: The next practitioner ahead of you, with the exact score delta (`diffDisplay`) needed to overtake them.
  3. **Current User (`currentUser`)**: Your live rank, score, level title, and percentile.
  4. **User Below (`userBelow`)**: The practitioner immediately behind you and your lead margin.

---

## 2. Architecture & Data Flow

```mermaid
flowchart LR
    Page["/leaderboard (app/leaderboard/page.tsx)"] -->|"GET /api/leaderboard?metric=xp&timeframe=all_time&guestXp=..."| API["app/api/leaderboard/route.ts"]
    API --> Service["getLeaderboardData() (lib/leaderboard/leaderboard-service.ts)"]
    Service --> DB[("PostgreSQL via Prisma")]
    Service --> Merge["Merge DB Users + Guest Stats"]
    Merge --> Rank["Sort, Rank & Compute Relative Competitors"]
    Rank --> Page
    Page --> Hero["LeaderboardHero (components/leaderboard/leaderboard-hero.tsx)"]
    Page --> Table["LeaderboardTable (components/leaderboard/leaderboard-table.tsx)"]
```

### Key Files
- **`app/leaderboard/page.tsx`**: Client page that reads local gamification, session stats, and deflection totals, listens to `GAMIFICATION_UPDATED_EVENT` and `SESSIONS_UPDATED_EVENT` for reactive refreshes, and renders `LeaderboardHero` and `LeaderboardTable`.
- **`app/api/leaderboard/route.ts`**: Exposes `GET` (query parameters) and `POST` (JSON body) handlers for fetching ranked leaderboard data.
- **`lib/leaderboard/leaderboard-service.ts`**: Computes timeframe cutoffs (`all_time`, `this_week` starting Monday 00:00, `this_month` starting the 1st at 00:00), aggregates completed sessions and gamification stats, and calculates `firstPlace`, `currentUser`, `userAbove`, `userBelow`, and `topEntries`.
- **`lib/leaderboard/types.ts`**: TypeScript interfaces (`LeaderboardMetric`, `LeaderboardTimeframe`, `LeaderboardUser`, `LeaderboardEntry`, `RelativeCompetitorInfo`, `LeaderboardResponse`).
- **`components/leaderboard/leaderboard-hero.tsx`**: Displays summary cards for your rank, 1st place, and relative competitors, plus a quick-jump button (`#current-user-row`).
- **`components/leaderboard/leaderboard-table.tsx`**: Renders the ranked participant table with level badges, focus hours, streaks, and shields repelled.

---

## 3. Ranking Metrics & Timeframes

The leaderboard service supports three metrics (`LeaderboardMetric`) and three timeframes (`LeaderboardTimeframe`):

| Dimension | Values | Description |
| :--- | :--- | :--- |
| **Metric** | `xp` (default), `hours`, `streak` | Ranks participants by total Flow XP, cumulative focus hours, or active habit streak days. |
| **Timeframe** | `all_time` (default), `this_week`, `this_month` | Filters completed `FocusSession` records (`startedAt >= startDate`) for weekly or monthly windows. |

> For full REST API request and response schemas, see the [API Reference — Leaderboard Endpoints](api-reference.md#8-leaderboard--social-flow-endpoints).
