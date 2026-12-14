# Development & Deployment Guide

This guide provides step-by-step instructions for setting up the **Do Not Disturb** development environment, running database migrations, loading the companion extension, and deploying to production.

---

## 1. Prerequisites

Ensure your development machine meets the following requirements:

- **Node.js**: v20.x or higher (LTS recommended)
- **Package Manager**: `pnpm` v10.x (`npm install -g pnpm`)
- **Database**: PostgreSQL 14+ instance (local PostgreSQL service, Docker container, or cloud provider like Supabase/Neon)
- **Browser**: Google Chrome, Brave, Microsoft Edge, or any Chromium-compatible browser

---

## 2. Environment Configuration

1. Locate or create the `.env` file in the project root directory:

```env
# PostgreSQL connection string
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/do_not_disturb?schema=public"

# Session encryption secret (generate a secure random 32+ char string in production)
AUTH_SECRET="dnd-development-secret-key-change-in-prod-focus-app-2026"

# Public application URL
NEXT_PUBLIC_APP_URL="http://localhost:3000"

# Superadmin email allowlist for /admin access
SUPERADMIN_EMAIL="admin@example.com"
# Optional comma-separated list of additional superadmin emails
SUPERADMIN_EMAILS="admin@example.com"

# Transactional email (verification links) via Resend.
# EMAIL_FROM must use a domain verified in your Resend account.
# Without RESEND_API_KEY in development, emails are printed to the server console.
RESEND_API_KEY="re_..."
EMAIL_FROM="Do Not Disturb <hello@donotdistrb.com>"

# Shared rate-limit counters (recommended in production; optional locally).
# Without these, each server instance counts in its own memory.
# Vercel's KV_REST_API_URL / KV_REST_API_TOKEN are also accepted.
UPSTASH_REDIS_REST_URL="https://<your-db>.upstash.io"
UPSTASH_REDIS_REST_TOKEN="..."

# Spotify Integration (Optional for local development; enables library sync & playback controls)
SPOTIFY_CLIENT_ID="your_spotify_client_id"
SPOTIFY_CLIENT_SECRET="your_spotify_client_secret"
SPOTIFY_REDIRECT_URI="http://127.0.0.1:3000/callback"
```

> **Email links:** verification links are built from `NEXT_PUBLIC_APP_URL` (or `AUTH_URL`), never from the request's Host header. In production one of them must be set or no email is sent.
> **Note:** If using a managed database provider requiring SSL, append `?sslmode=require` to `DATABASE_URL`.
> **Spotify Redirect URI Tip:** Use `http://127.0.0.1:3000/callback` for local development. Spotify Developer Dashboard requires exact URI matches and treats `127.0.0.1` and `localhost` as distinct origins.

---

## 3. Installation & Database Setup

### 3.1 Install Dependencies

Install all project dependencies with pnpm:

```bash
pnpm install
```

### 3.2 Initialize the Database with Prisma ORM 7

This project utilizes Prisma ORM 7 with the `@prisma/adapter-pg` driver adapter:

1. **Generate the Prisma Client**:
   ```bash
   pnpm prisma:generate
   ```
   *This compiles the type-safe client models into `lib/generated/prisma`.*

2. **Run Migrations**:
   ```bash
   pnpm prisma:migrate
   ```
   *Creates the required tables, relations, and indexes in your PostgreSQL database. Migrations live in `prisma/migrations/`: `0_init` is the baseline schema and later folders are applied in order.*

   > Don't use `prisma db push` against shared databases: it bypasses the migration history and the data steps inside migrations.

3. **(Optional) Seed Initial Data**:
   ```bash
   npx tsx prisma/seed.ts
   ```

4. **Launch Prisma Studio (Database GUI)**:
   ```bash
   pnpm prisma:studio
   ```
   *Access the visual database inspector at `http://localhost:5555`.*

---

## 4. Running the Development Server

Start the Next.js development server with Turbopack:

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. The focus dashboard will be live and ready for use.

---

## 5. Setting Up the Companion Extension

To test browser-level website deflection on your local machine:

1. Open your browser and navigate to the extensions page:
   - **Chrome**: `chrome://extensions`
   - **Brave**: `brave://extensions`
   - **Edge**: `edge://extensions`
2. Toggle **Developer mode** to **ON** in the top-right corner.
3. Click the **Load unpacked** button.
4. Select the `extension/` folder in the project directory.
5. In the web application at `http://localhost:3000/blocklist`, verify that the banner shows **"Browser Extension Connected"**.

### Reloading Extension Code Changes
Whenever you modify files in `extension/` (`background.js`, `content.js`, `manifest.json`, etc.):
1. Return to `chrome://extensions`.
2. Click the circular **Reload** icon on the Do Not Disturb card.
3. Refresh your web app tab.

---

## 6. Setting Up Spotify Developer Integration

To test personal Spotify playlist sync, library fetching, and playback controls in local development:

1. Visit the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create a free developer app.
2. Under **Redirect URIs**, add:
   - `http://127.0.0.1:3000/callback`
   - `http://localhost:3000/callback`
   - `http://127.0.0.1:3000/api/spotify/callback`
   - `http://localhost:3000/api/spotify/callback`
3. Under **Which APIs are you planning to use?**, select **Web API** and **Web Playback SDK**.
4. Copy your **Client ID** and **Client Secret** into `.env`:
   ```env
   SPOTIFY_CLIENT_ID="<your_client_id>"
   SPOTIFY_CLIENT_SECRET="<your_client_secret>"
   SPOTIFY_REDIRECT_URI="http://127.0.0.1:3000/callback"
   ```
5. Restart your development server (`pnpm dev`). Open `http://127.0.0.1:3000`, toggle the audio source to **Spotify**, and click **Connect Spotify** to authorize the connection.
6. For architecture details, OAuth code exchange sequence diagrams, and token security, refer to the [Spotify Integration Guide](spotify-integration.md).

---

## 7. Repository Layout & Scripts

### 7.1 Key Directory Map

```text
do-not-disturb/
├── app/                  # Next.js 16 App Router pages & API routes
│   ├── (routes)/         # UI routes: page.tsx, blocklist, statistics, settings, blocked
│   └── api/              # Backend endpoints: /api/auth/*, /api/sync/*, /api/extension/*
├── components/           # Reusable UI components & navigation
├── context/              # React Context stores (timer, sync, theme)
├── docs/                 # Complete system documentation
├── extension/            # Companion browser extension (MV3)
├── lib/                  # Shared domain utilities, stores, Web Audio synth, auth
│   ├── blocking/         # Blocklist store, extension protocol & client bridge
│   ├── generated/prisma/ # Prisma 7 generated client output
│   ├── sessions/         # Session store & history logging
│   ├── settings/         # User preferences store
│   ├── shortcuts/        # Keyboard shortcut manager
│   ├── sound/            # Procedural Web Audio synthesizer
│   ├── sync/             # Local-first synchronization engine
│   └── prisma.ts         # Prisma singleton client instance
├── prisma/               # Prisma schema and seed scripts
└── public/               # Static assets & pre-packaged extension zip
```

### 6.2 Available Scripts

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `dev` | `pnpm dev` | Starts Next.js development server on port 3000. |
| `build` | `pnpm build` | Compiles production Next.js application bundle. |
| `start` | `pnpm start` | Runs the compiled production server. |
| `lint` | `pnpm lint` | Executes ESLint code quality checks. |
| `prisma:generate` | `pnpm prisma:generate` | Generates type-safe Prisma Client. |
| `test` | `pnpm test` | Runs the Vitest unit tests in `tests/` (XP rules, progress replay, session checks, guest tokens, rate limiting). |
| `prisma:migrate` | `pnpm prisma:migrate` | Applies migrations in development. |
| `prisma:deploy` | `pnpm prisma:deploy` | Executes migrations in CI/CD or production. |
| `prisma:studio` | `pnpm prisma:studio` | Opens visual database inspector. |

---

## 7. Packaging the Extension

To regenerate `public/do-not-disturb-extension.zip` for user downloads:

```bash
pnpm package:extension
```

This runs `scripts/package-extension.mjs`, a dependency-free Node script that works on every OS (including project paths containing `[` `]`). Bump `version` in `extension/manifest.json` before packaging a release.

---

## 8. Production Deployment

### 8.1 Database Deployment
Ensure your production PostgreSQL instance is configured with proper connection pooling (e.g., PgBouncer or Supabase connection pooling) and SSL enabled.

Run migrations against production:
```bash
pnpm prisma:deploy
```

#### One-time baseline for a database created with `db push`
The production database predates `prisma/migrations/` and has no migration history. Its tables already match `0_init`, so mark that migration as applied instead of running it, then deploy the rest:

```bash
# 1. Back up first (or create a Neon branch to test on)
# 2. Check status: it should list all three migrations as not yet applied
npx prisma migrate status
# 3. Record the baseline as applied without executing it
npx prisma migrate resolve --applied 0_init
# 4. Apply the remaining migrations
npx prisma migrate deploy
```

`20261213000000_password_reset` only adds the `password_reset_tokens` table. `20261212000000_platform_hardening` contains data steps as well as schema changes: it moves preferences and challenges out of `user_shortcuts`, de-duplicates blocked sites, deletes in-progress live timer rows from `focus_sessions`, and marks Google-only accounts as email-verified. Test it on a Neon branch before running it on the main branch.

### 8.2 Web Application Deployment (Vercel)
1. Push your code to GitHub / GitLab.
2. Import the repository into [Vercel](https://vercel.com).
3. Add environment variables:
   - `DATABASE_URL`: Production PostgreSQL connection string.
   - `AUTH_SECRET`: Strong 64-character random string.
   - `NEXT_PUBLIC_APP_URL`: Production canonical domain (`https://www.donotdistrb.com`).
   - `SUPERADMIN_EMAIL` (and optional `SUPERADMIN_EMAILS`): Authorized email address(es) for `/admin` access. The account must also have a verified email.
   - `RESEND_API_KEY` and `EMAIL_FROM`: required for verification and password-reset emails.
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or a Vercel KV / Upstash integration): shared rate-limit counters across serverless instances.
4. Set build command: `pnpm prisma:generate && next build`.
5. Deploy.

---

## 9. Troubleshooting Common Issues

### Issue 1: Prisma Client Module Not Found
- **Symptom**: `Cannot find module '../lib/generated/prisma'`
- **Fix**: Run `pnpm prisma:generate` to generate the client models into `lib/generated/prisma`.

### Issue 2: Extension Shows "Disconnected" in Web App
- **Symptom**: The banner on `/blocklist` displays "Extension not detected".
- **Checks**:
  1. Confirm that `extension/manifest.json` includes `https://www.donotdistrb.com/*` and `http://localhost:3000/*` in both `content_scripts` and `externally_connectable`.
  2. Verify the extension is enabled in `chrome://extensions`. If you recently made changes, click the circular **Reload** icon on the extension card.
  3. Hard refresh the web app page (`Ctrl + F5` or `Cmd + Shift + R`).

### Issue 3: EPERM or Permission Errors on Windows
- **Symptom**: Temporary file lock during build or generation.
- **Fix**: Close any active Next.js dev server or IDE process holding file handles and rerun the command.
