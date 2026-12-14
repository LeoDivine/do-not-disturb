-- CreateEnum
CREATE TYPE "LiveTimerStatus" AS ENUM ('RUNNING', 'PAUSED');

-- CreateEnum
CREATE TYPE "ChallengeStatus" AS ENUM ('PENDING', 'ACCEPTED', 'WON', 'LOST');

-- DropIndex
DROP INDEX "blocked_websites_userId_idx";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "emailVerified" TIMESTAMP(3);

-- Live timer rows move to "live_timer_sessions". They are ephemeral (a running
-- timer re-reports itself within a minute), so they are dropped, not copied.
DELETE FROM "focus_sessions" WHERE "status" IN ('RUNNING', 'PAUSED');

-- AlterTable
ALTER TABLE "focus_sessions" DROP COLUMN "endsAt",
DROP COLUMN "pausedAt",
DROP COLUMN "remainingDuration",
ADD COLUMN     "stakeXp" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "user_preferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_timer_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "guestCode" TEXT,
    "mode" "SessionMode" NOT NULL,
    "status" "LiveTimerStatus" NOT NULL,
    "plannedDuration" INTEGER NOT NULL,
    "remainingDuration" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "totalCycles" INTEGER NOT NULL DEFAULT 4,
    "hasAnchor" BOOLEAN NOT NULL DEFAULT false,
    "deflectionsCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "live_timer_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "challenges" (
    "id" TEXT NOT NULL,
    "challengerId" TEXT NOT NULL,
    "challengerName" TEXT NOT NULL,
    "betXp" INTEGER NOT NULL,
    "status" "ChallengeStatus" NOT NULL DEFAULT 'PENDING',
    "accepterId" TEXT,
    "accepterName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_verification_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verification_tokens_pkey" PRIMARY KEY ("id")
);

-- =============================================================================
-- DATA MIGRATION
-- =============================================================================

-- Accounts without a password could only have been created through Google
-- sign-in, so their email address is already verified.
UPDATE "users"
SET "emailVerified" = "createdAt"
WHERE "passwordHash" IS NULL AND "email" IS NOT NULL;

-- Preferences stored as reserved "__key__" rows in user_shortcuts move to
-- user_preferences ("__visual_mode__" -> "visual_mode").
INSERT INTO "user_preferences" ("id", "userId", "key", "value", "createdAt", "updatedAt")
SELECT
    'pref_' || s."id",
    s."userId",
    regexp_replace(s."actionType", '^__(.*)__$', '\1'),
    COALESCE(s."keys"[1], ''),
    s."createdAt",
    s."updatedAt"
FROM "user_shortcuts" s
WHERE s."actionType" ~ '^__[a-z_]+__$'
  AND s."actionType" !~ '^__challenge_';

-- Challenges stored as JSON in "__challenge_<id>__" rows move to "challenges".
-- Only rows written by the challenger they name are trusted.
INSERT INTO "challenges" (
    "id", "challengerId", "challengerName", "betXp", "status",
    "accepterId", "accepterName", "createdAt", "acceptedAt", "resolvedAt"
)
SELECT
    c.j ->> 'id',
    s."userId",
    LEFT(COALESCE(NULLIF(c.j ->> 'challengerName', ''), 'A friend'), 60),
    LEAST(500, GREATEST(10, COALESCE(ROUND((c.j ->> 'betXp')::numeric)::int, 50))),
    UPPER(c.j ->> 'status')::"ChallengeStatus",
    accepter."id",
    LEFT(c.j ->> 'accepterName', 60),
    COALESCE(to_timestamp((c.j ->> 'createdAt')::numeric / 1000.0), s."createdAt"),
    to_timestamp((c.j ->> 'acceptedAt')::numeric / 1000.0),
    to_timestamp((c.j ->> 'resolvedAt')::numeric / 1000.0)
FROM "user_shortcuts" s
CROSS JOIN LATERAL (
    SELECT CASE WHEN pg_input_is_valid(s."keys"[1], 'jsonb') THEN s."keys"[1]::jsonb END AS j
) c
LEFT JOIN "users" accepter ON accepter."id" = c.j ->> 'accepterId'
WHERE s."actionType" ~ '^__challenge_ch_[A-Za-z0-9_-]+__$'
  AND c.j IS NOT NULL
  AND c.j ->> 'id' ~ '^ch_[A-Za-z0-9_-]+$'
  AND c.j ->> 'challengerId' = s."userId"
  AND LOWER(c.j ->> 'status') IN ('pending', 'accepted', 'won', 'lost')
  AND COALESCE(c.j ->> 'betXp', '0') ~ '^[0-9]+(\.[0-9]+)?$'
  AND COALESCE(c.j ->> 'createdAt', '0') ~ '^[0-9]+$'
  AND COALESCE(c.j ->> 'acceptedAt', '0') ~ '^[0-9]+$'
  AND COALESCE(c.j ->> 'resolvedAt', '0') ~ '^[0-9]+$'
ON CONFLICT ("id") DO NOTHING;

-- All reserved rows (preferences, challenges, challenge references) are now
-- owned by their own tables.
DELETE FROM "user_shortcuts" WHERE "actionType" LIKE '\_\_%';

-- Blocked websites: normalize URLs ("WWW.YouTube.com " -> "youtube.com") and
-- merge duplicates per user before the unique key is created. The row with the
-- most deflections is kept, and deflection events are re-pointed to it.
CREATE TEMP TABLE "_blocked_dedupe" AS
SELECT
    "id",
    first_value("id") OVER (
        PARTITION BY "userId", LOWER(regexp_replace(btrim("url"), '^www\.', '', 'i'))
        ORDER BY "deflections" DESC, "createdAt" ASC, "id" ASC
    ) AS "keeperId"
FROM "blocked_websites";

UPDATE "deflection_events" d
SET "websiteId" = m."keeperId"
FROM "_blocked_dedupe" m
WHERE d."websiteId" = m."id" AND m."id" <> m."keeperId";

DELETE FROM "blocked_websites" b
USING "_blocked_dedupe" m
WHERE b."id" = m."id" AND m."id" <> m."keeperId";

UPDATE "blocked_websites"
SET "url" = LOWER(regexp_replace(btrim("url"), '^www\.', '', 'i'));

DROP TABLE "_blocked_dedupe";

-- CreateIndex
CREATE INDEX "user_preferences_key_idx" ON "user_preferences"("key");

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_userId_key_key" ON "user_preferences"("userId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "live_timer_sessions_userId_key" ON "live_timer_sessions"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "live_timer_sessions_guestCode_key" ON "live_timer_sessions"("guestCode");

-- CreateIndex
CREATE INDEX "live_timer_sessions_status_endsAt_idx" ON "live_timer_sessions"("status", "endsAt");

-- CreateIndex
CREATE INDEX "live_timer_sessions_updatedAt_idx" ON "live_timer_sessions"("updatedAt");

-- CreateIndex
CREATE INDEX "challenges_challengerId_createdAt_idx" ON "challenges"("challengerId", "createdAt");

-- CreateIndex
CREATE INDEX "challenges_accepterId_createdAt_idx" ON "challenges"("accepterId", "createdAt");

-- CreateIndex
CREATE INDEX "auth_sessions_userId_idx" ON "auth_sessions"("userId");

-- CreateIndex
CREATE INDEX "auth_sessions_expiresAt_idx" ON "auth_sessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "email_verification_tokens_tokenHash_key" ON "email_verification_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "email_verification_tokens_userId_idx" ON "email_verification_tokens"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "blocked_websites_userId_url_key" ON "blocked_websites"("userId", "url");

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_timer_sessions" ADD CONSTRAINT "live_timer_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_challengerId_fkey" FOREIGN KEY ("challengerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_accepterId_fkey" FOREIGN KEY ("accepterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_verification_tokens" ADD CONSTRAINT "email_verification_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
