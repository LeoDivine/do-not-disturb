# Gamification, Flow Progression & Zen Sanctuary

This document details the architectural design, behavioral mechanics, data models, and user experience of the **Gamification and Flow Progression System** in **Do Not Disturb**.

---

## 1. Core Philosophy: Intrinsic, Calm Gamification

Most productivity tools implement aggressive gamification characterized by:
- Intrusive notifications and popups that disrupt deep work.
- Rigid streak systems that induce guilt and anxiety (the "Duolingo effect"), causing users to abandon the app if a single day is missed due to illness or travel.
- Cluttered interfaces overloaded with flashing arcade badges, coins, and pill tags.

**Do Not Disturb** takes the opposite approach: **Calm, Intrinsic Gamification**.
1. **Focus First**: The gamification never interrupts an active focus session. Rewards, celebrations, and level updates occur strictly *after* a session is completed.
2. **Positive Empowerment from Distractions**: Instead of shaming users for opening blocked websites, the companion extension intercepts each attempt as a **"Zen Shield"** or deflection pulse, rewarding users with resilience XP for staying in flow.
3. **Compassionate Habit Streaks**: Users earn **Mindful Rest Tokens** that automatically safeguard streaks during intentional rest days, promoting sustainable long-term habits without burnout.
4. **Organic Visual Growth**: Progress is visualized through a blossoming **Zen Bonsai Garden** and serene procedural ambient audio stems that unlock as users progress.
5. **Clean & Human-Friendly UI**: Avoids loud pill badges or noisy game tags in favor of clear, readable, and serene typography.

---

## 2. System Architecture & Flow

```mermaid
flowchart TD
    subgraph ActiveSession ["Focus Interval"]
        Timer["Timer Engine (timer-context.tsx)"]
        Extension["Focus Guard Extension (DNR Deflection)"]
        Bonsai["Zen Bonsai Garden (0% -> 100% Bloom)"]
    end

    subgraph Completion ["Session Concluded"]
        SessionStore["session-store.ts (recordCompletedSession)"]
        GamificationEngine["gamification-store.ts (processSessionRewards)"]
        RewardModal["session-reward-modal.tsx (Serene Celebration)"]
    end

    subgraph Persistence ["Storage & Sync"]
        LocalStore["LocalStorage (dnd_gamification_v1)"]
        SyncEngine["sync-service.ts (gatherLocalState / applyStateToDevice)"]
        CloudDB[("PostgreSQL: user_gamification & user_achievements")]
    end

    subgraph Unlocks ["Progression Rewards"]
        LevelRanks["Flow Levels & Titles (Lv. 1 - 50+)"]
        Soundscapes["Procedural Audio: Ocean Tides (Lv. 3), Zen Wind (Lv. 5)"]
        Milestones["33 Focus Milestones (Statistics Page)"]
        RestTokens["Compassionate Rest Tokens"]
    end

    Timer -- "Timer hits 0:00" --> SessionStore
    Extension -- "Logs Deflections" --> SessionStore
    Timer -- "Swells branches & petals" --> Bonsai

    SessionStore -- "Triggers reward computation" --> GamificationEngine
    GamificationEngine -- "Calculates XP & unlocks" --> LocalStore
    GamificationEngine -- "Dispatches dnd-session-reward" --> RewardModal
    GamificationEngine --> LevelRanks
    GamificationEngine --> Soundscapes
    GamificationEngine --> Milestones
    GamificationEngine --> RestTokens

    LocalStore <--> SyncEngine
    SyncEngine <--> CloudDB
```

---

## 3. Experience Points (XP) & Progression Engine

### 3.1 XP Earning Rules

Focus intervals award Flow XP based on elapsed focus time and full-session completion bonuses:

| Trigger | XP Awarded | Description |
| :--- | :--- | :--- |
| **Focused Time** | $+10\text{ XP}$ per minute | Granted for every elapsed minute of focused work ($\ge 60\text{s}$), including sessions ended early. |
| **Target Reached** | $+50\text{ XP}$ bonus | Awarded when completing a full planned session of at least 10 minutes without early cancellation. |
| **Serene Silence** | $+35\text{ XP}$ bonus | Granted when a full session completes with zero deflected distraction attempts. |
| **Zen Shield Pulses** | $+15\text{ XP}$ per deflection | Awarded on completed sessions for each impulsive tab attempt blocked by the browser extension, up to 20 deflections per session. |
| **Habit Momentum** | $+5\text{ to } 50\text{ XP}$ bonus | Scaled reward on completed sessions for active daily streak cadences ($\ge 3$ consecutive days). |
| **Milestone Unlocks** | $+50\text{ to } 1,200\text{ XP}$ | One-time bonuses evaluated and unlocked upon completing a full focus session of at least 10 minutes. |

> **Partial (Ended-Early) Sessions:** If a user resets or skips a focus session after at least 60 seconds, they receive **only** the base $+10\text{ XP/min}$ for the time spent focusing. All completion/shield/streak bonuses, milestone unlocks, rest token accruals, and the post-session celebration modal are strictly gated behind full session completion (`statusSuccess === true`).

> **Qualifying sessions:** completion bonuses, milestone unlocks and the completed-session counts behind milestones ("10 sessions", "3 in a day") only count completed focus sessions of **at least 10 minutes**, so stacks of one-minute sessions can't farm them. Shorter sessions still earn the per-minute XP. At most **20 deflections per session** earn shield XP or count toward shield milestones.

> **One rulebook, server-authoritative:** all of these rules live in `lib/gamification/xp-rules.ts`, used by both the browser (`processSessionRewards`, for the instant celebration) and the server. For signed-in users the device's figures are a preview: on every sync, `recomputeUserProgress` in `lib/gamification/server-progress.ts` replays the stored sessions in order and decides XP, level, streaks, shield totals **and which achievements are unlocked**, removing any the history doesn't support. The device then adopts the server's values. Edited local storage can't raise cloud XP, achievements or leaderboard rank. Hours and days (streaks, Dawn Chorus, Mindful Weekend) use the user's synced time zone. The server also rejects pushed focus sessions that overlap each other or end in the future.

### 3.2 Level Curve & Flow Titles

Level advancement uses a smooth polynomial curve:

$$\text{XP Required for Level } N = 300 + 160 \times (N - 1)^{1.25}$$

Users advance through peaceful, aspirational titles:

| Level Tier | Title | Theme |
| :--- | :--- | :--- |
| **Level 1** | Novice Focus | Starting the journey |
| **Level 2** | Calm Observer | Developing mindful awareness |
| **Level 3** | Mindful Pacer | Unlocks **Ocean Tides** soundscape |
| **Level 5** | Deliberate Thinker | Unlocks **Zen Wind** soundscape |
| **Level 7** | Flow Seeker | Deepening immersion |
| **Level 10** | Deep Diver | Sustained focus mastery |
| **Level 15** | Flow Artisan | Craftsman of deep work |
| **Level 20** | Shield Sovereign | Distraction immunity |
| **Level 30** | Zen Master | Mastery of attention |
| **Level 40** | Grandmaster of Flow | Effortless concentration |
| **Level 50+** | Enlightened Ascendant | Highest tier of flow |

---

## 4. Compassionate Habit Streaks & Rest Tokens

Traditional productivity apps punish users with a full reset to Day 0 if they take a single day off. In **Do Not Disturb**, streaks promote healthy balance:

- **Starting Allowance**: New users receive **2 Rest Tokens**.
- **Accrual Rate**: Users earn **1 additional Rest Token** for every **5 consecutive focus days** (capped at 5 tokens).
- **Automatic Protection**: If a user misses a day (e.g. weekend or travel), a Rest Token is automatically applied to protect the streak.
- **Manual Intentional Rest**: Users can also activate a Rest Day via the navigation dropdown card.

---

## 5. Visual Zen Sanctuary: Procedural Bonsai Tree

Users can switch between the standard countdown arc and the **Zen Garden** directly on the dashboard (`app/page.tsx`):

```tsx
<ZenGardenWidget size={240} />
```

As the countdown progresses from 0% to 100%, the procedural SVG bonsai blossoms organically:

1. **Stage 1 (0% - 25%)**: Soil and primary gnarled amber trunk sprout upwards.
2. **Stage 2 (25% - 50%)**: Lateral branches branch out left and right.
3. **Stage 3 (50% - 75%)**: Serene pine canopy clouds develop in layered emerald shades.
4. **Stage 4 (75% - 98%)**: Delicate sakura blossom buds bloom across the branches.
5. **Stage 5 (100% Bloom)**: The tree fully flowers with glowing petals and a rotating circular Zen shield aura.

---

## 6. Procedural Audio Unlocks (Web Audio API)

Milestone levels unlock new offline procedural soundscapes synthesized directly via the Web Audio API without requiring external audio downloads:

### 6.1 Standard Presets (Available at Level 1)
- **Gentle Rain (`rain`)**: Pink noise filtered through dynamic modulation envelopes mimicking rainfall.
- **Focus Beats (`binaural`)**: 40 Hz stereo-detuned sine waves stimulating gamma entrainment.
- **Deep Space (`space`)**: Low-frequency resonant drone masking environmental noise.

### 6.2 Level-Unlocked Presets
- **Ocean Tides (`waves`) — Unlocks at Level 3:**
  - Uses dual-layer Brownian and pink noise routed through a resonant lowpass filter modulated by a 0.09 Hz oscillator (~11-second rolling wave cycle), recreating the rhythmic surge of ocean waves on sand.
- **Zen Wind (`forest`) — Unlocks at Level 5:**
  - Synthesizes an ambient canopy breeze using resonant bandpass-filtered noise (540 Hz) paired with a subtle harmonic overtone (880 Hz whistle) modulated by a gentle 0.14 Hz wind gust LFO.

---

## 7. Milestones & Achievements Catalog

The platform tracks 33 focus milestones across 4 distinct categories (11 Focus, 7 Deflection, 8 Habits/Streak, 7 Mastery):

| ID | Title | Category | Requirement | Reward |
| :--- | :--- | :--- | :--- | :--- |
| `first_spark` | **First Spark** | Focus | Complete your first focus session | $+50\text{ XP}$ |
| `zen_intent` | **Clear Intent** | Focus | Complete a session with focus goal/intent set | $+100\text{ XP}$ |
| `steady_cadence` | **Steady Cadence** | Focus | Successfully complete 10 focus sessions | $+150\text{ XP}$ |
| `deep_diver` | **Deep Diver** | Focus | Complete a 45+ min focus session | $+150\text{ XP}$ |
| `endurance_master`| **Flow Marathon** | Focus | Complete an unbroken 60+ min focus sprint | $+250\text{ XP}$ |
| `iron_will` | **Iron Will** | Focus | Complete a session with 0 pauses and 0 deflections | $+200\text{ XP}$ |
| `daily_trio` | **Daily Hat Trick** | Focus | Complete 3 focus sessions in a single day | $+175\text{ XP}$ |
| `high_output_five`| **Fivefold Focus** | Focus | Complete 5 focus sessions in a single calendar day | $+350\text{ XP}$ |
| `quad_sprint` | **Ultradian Flow** | Focus | Complete 4 consecutive focus cycles | $+300\text{ XP}$ |
| `sprint_veteran` | **Sprint Veteran** | Focus | Successfully complete 25 focus sessions | $+350\text{ XP}$ |
| `century_sprint` | **Century Sprint** | Focus | Master 100 completed deep focus sessions | $+800\text{ XP}$ |
| `shield_initiate`| **Shield Activated** | Deflection | Deflect your first distraction with extension | $+50\text{ XP}$ |
| `shield_sentinel`| **Sentinel Shield** | Deflection | Repel 10 distracting impulses | $+100\text{ XP}$ |
| `digital_fortress`| **Digital Fortress** | Deflection | Deflect 25 distraction attempts | $+200\text{ XP}$ |
| `impenetrable_sanctuary`| **Impenetrable Focus** | Deflection | Repel 50 distraction attempts across journey | $+350\text{ XP}$ |
| `zen_aegis` | **Zen Aegis** | Deflection | Deflect 100 distraction attempts | $+500\text{ XP}$ |
| `unshakable_focus`| **Unshakable Will** | Deflection | Repel 3+ distractions in one session | $+250\text{ XP}$ |
| `serene_clarity` | **Serene Sanctuary** | Deflection | Repel 5+ distractions in one session | $+350\text{ XP}$ |
| `early_bird` | **Dawn Chorus** | Habits | Complete a session before 8:00 AM | $+75\text{ XP}$ |
| `noon_oasis` | **Noon Oasis** | Habits | Complete a focus session between 12:00 PM and 2:00 PM | $+75\text{ XP}$ |
| `night_owl` | **Midnight Lantern** | Habits | Complete a session after 10:00 PM | $+75\text{ XP}$ |
| `weekend_warrior`| **Mindful Weekend** | Habits | Complete a session on Saturday or Sunday | $+100\text{ XP}$ |
| `streak_3` | **Triple Rhythm** | Habits | Maintain a 3-day focus habit | $+100\text{ XP}$ |
| `streak_7` | **Unshakeable Habit** | Habits | Maintain a 7-day focus streak | $+300\text{ XP}$ |
| `streak_14` | **Fortnight Cadence** | Habits | Maintain a 14-day continuous focus habit streak | $+500\text{ XP}$ |
| `streak_30` | **Zen Practitioner** | Habits | Maintain a 30-day focus streak | $+1,000\text{ XP}$ |
| `hour_power` | **Hour of Power** | Mastery | Accumulate 1 hour of total focus | $+50\text{ XP}$ |
| `flow_apprentice`| **Flow Apprentice** | Mastery | Accumulate 5 hours of total deep focus | $+125\text{ XP}$ |
| `flow_adept` | **Flow Adept** | Mastery | Accumulate 10 hours of total deep focus | $+250\text{ XP}$ |
| `flow_virtuoso` | **Flow Virtuoso** | Mastery | Accumulate 50 hours of total deep focus | $+600\text{ XP}$ |
| `centurion` | **Flow Centurion** | Mastery | Accumulate 100 hours of total focus | $+1,200\text{ XP}$ |
| `level_5_ascendant`| **Rising Practitioner** | Mastery | Ascend to Flow Level 5 | $+200\text{ XP}$ |
| `level_10_ascendant`| **Deep Work Architect** | Mastery | Ascend to Flow Level 10 | $+400\text{ XP}$ |

All milestones are browsable with live progress bars at `/statistics#achievements`.

> **Community Leaderboard:** Your Flow XP, Focus Hours, and Habit Streaks also power your placement on the [Community Leaderboard](leaderboard-guide.md) at `/leaderboard`, with calm relative competitor cards for both signed-in users and local guests.

---

## 8. Data Models & Synchronization

### 8.1 Prisma Database Schema

```prisma
model UserGamification {
  id                   String   @id @default(cuid())
  userId               String   @unique
  user                 User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  level                Int      @default(1)
  currentXp            Int      @default(0)
  nextLevelXp          Int      @default(300)
  totalXp              Int      @default(0)
  streakTokens         Int      @default(2)
  totalShieldsRepelled Int      @default(0)
  lastActiveDate       String?

  createdAt            DateTime @default(now())
  updatedAt            DateTime @updatedAt

  @@map("user_gamification")
}

model UserAchievement {
  id            String   @id @default(cuid())
  userId        String
  user          User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  achievementId String
  unlockedAt    DateTime @default(now())

  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  @@unique([userId, achievementId])
  @@index([userId])
  @@map("user_achievements")
}
```

### 8.2 Local-First Storage, Events & Cloud Synchronization

- **Local Storage Key**: `dnd_gamification_v1`
- **Reactivity Events**:
  - `dnd-gamification-updated`: Fired on level up, XP gain, or rest token consumption across all open tabs.
  - `dnd-session-reward`: Fired when a focus sprint finishes to open the serene celebration dialog.
- **Bi-Directional Cloud Sync (`/api/sync`)**:
  - **Payload Structure**: Transmitted under the `gamification` field in `SyncPayload` (`lib/sync/sync-types.ts`).
  - **Reconciliation Engine**: Pushed through `POST /api/sync` (validated in `lib/sync/server-sync.ts`) and applied on the device by `applyStateToDevice` in `lib/sync/sync-service.ts`. Sessions finished offline or on other machines are uploaded first, then the server recomputes XP, level and streaks from the combined history and the device takes those values (no `max()` merge, so XP lost on a staked session stays lost). Achievements and shielded-deflection totals are taken from the server, which derives them from the session history; Rest Day tokens come from the server too.

---

## 9. Social Challenges, Live Races & Habit Chain

1. **Live Focus Race / Beat Your Best Day** (`components/gamification/accountability-ghost.tsx`):
   - **Head-to-Head VS Matchup**: Toggle between **Rival** (racing the community member directly above you on `/api/leaderboard` or a friend via an **Invite** deep-link `/?rivalId=...&raceName=...&raceMins=...`) and **My Best** (racing your own highest-minute focus day).
   - **Deep-Link Modal** (`components/gamification/invite-banner.tsx` + `lib/gamification/invite-utils.ts`): When a recipient opens a race link, query params are persisted to `sessionStorage` and a centered **Friend Focus Race** modal appears immediately with **Start Focus & Race** (switches to focus mode and starts the timer) and **View Race** (scrolls to `#accountability-ghost`).
2. **Focus Challenge** (`components/gamification/loss-aversion-vault.tsx`):
   - **XP Betting**: Lock in `25 XP`, `50 XP`, or `100 XP` before starting a focus session (`setSessionStake`, capped at 500 XP). The stake is recorded on the session (`stakeXp`): completing it adds the stake, quitting early deducts it (`resolveSessionStake`), never taking total XP below 0. The server applies the same rule when recomputing, so a loss can't be undone by restoring local data.
   - **Friend Challenges (`/api/challenges`)**: Signed-in users can click **Challenge Friend** to create a persisted challenge link (`/?challenge=...&from=...&challengeId=...`), using their locked bet or defaulting to **`50 XP`** (`status: "pending"`, shown as `50 XP: Waiting`); logged-out users are prompted to sign in first.
   - **Recipient Modal & Resolution**: When a recipient opens the link, a centered **Focus Challenge** modal appears (`components/gamification/invite-banner.tsx`). Clicking **Accept & Start Focus** locks the stake (even with `0 XP` via challenge credit), updates the challenge to `"accepted"` (`In Progress`), and starts a focus session. Completing the session or quitting early triggers `resolveSessionStake`, which uploads the session; the server then marks the challenge `"won"` (`Completed`) or `"lost"` (`Quit Early`) from that stored session, and the sender sees it on their **Sent Challenges** feed. Challenges live in the `challenges` table.
3. **Daily Habit Chain (Streak DNA)** (`components/gamification/streak-dna-widget.tsx`):
   - Visualizes streak continuity as a generative SVG helix on `/statistics` that degrades/fractures when a streak is broken and regenerates on the next completed session.
