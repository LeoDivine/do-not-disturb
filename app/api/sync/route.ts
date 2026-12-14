import { NextRequest, NextResponse } from "next/server";
import { prisma } from "../../../lib/prisma";
import { getCurrentUser } from "../../../lib/auth";
import { SyncPayload } from "../../../lib/sync/sync-types";
import { rateLimit } from "../../../lib/rate-limit";
import {
  getPreferences,
  parseJsonPreference,
  PreferenceKey,
  preferenceUpserts,
} from "../../../lib/preferences";
import { isValidTimeZone, recomputeUserProgress } from "../../../lib/gamification/server-progress";
import { resolveAcceptedChallenges } from "../../../lib/challenges/challenge-service";
import { storeSessions } from "../../../lib/sessions/server-sessions";
import {
  boundedJson,
  clampInt,
  cleanText,
  normalizeBlockedUrl,
  parseDate,
  sanitizeGamificationExtras,
  sanitizePreset,
  sanitizeSettings,
  sanitizeShortcuts,
} from "../../../lib/sync/server-sync";

/**
 * Builds the full cloud state for a user, in the shape devices apply locally.
 */
async function fetchCloudSyncPayload(userId: string): Promise<SyncPayload> {
  const [dbUser, blocklist, shortcuts, presets, streak, focusSessions, rawDeflections, gamification, achievements, prefs] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        include: { settings: true },
      }),
      prisma.blockedWebsite.findMany({
        where: { userId },
        orderBy: { deflections: "desc" },
      }),
      prisma.userShortcut.findMany({ where: { userId } }),
      prisma.timerPreset.findMany({ where: { userId } }),
      prisma.userStreak.findUnique({ where: { userId } }),
      prisma.focusSession.findMany({
        where: {
          userId,
          status: { in: ["COMPLETED", "STOPPED"] },
        },
        orderBy: { startedAt: "desc" },
        take: 200,
      }),
      prisma.deflectionEvent.findMany({
        where: { userId },
        orderBy: { attemptedAt: "desc" },
        take: 100,
      }),
      prisma.userGamification.findUnique({ where: { userId } }),
      prisma.userAchievement.findMany({ where: { userId } }),
      getPreferences(userId),
    ]);

  // Latest primary anchor & session intent, as a fallback for older accounts
  const latestWithGoal = focusSessions.find((fs) => fs.goal || fs.intent);

  const intentWhitelist = parseJsonPreference<unknown>(prefs.intent_whitelist);
  const milestones = parseJsonPreference<unknown>(prefs.session_milestones);

  return {
    blocklist: blocklist.map((b) => ({
      id: b.id,
      url: b.url,
      domain: b.url,
      active: b.active,
      deflections: b.deflections,
      icon: b.icon,
    })),
    shortcuts: shortcuts.map((s) => ({
      actionType: s.actionType,
      keys: s.keys,
    })),
    settings: dbUser?.settings
      ? {
          deepFocusMinutes: dbUser.settings.deepFocusMinutes,
          shortBreakMinutes: dbUser.settings.shortBreakMinutes,
          longBreakMinutes: dbUser.settings.longBreakMinutes,
          longBreakCadence: dbUser.settings.longBreakCadence,
          autoStartBreaks: dbUser.settings.autoStartBreaks,
          autoStartFocus: dbUser.settings.autoStartFocus,
          strictBlocking: dbUser.settings.strictBlocking,
          lockSettingsDuringFocus: dbUser.settings.lockSettingsDuringFocus,
          adaptiveIntervals: prefs.adaptive_intervals === "true",
          acousticPreset: dbUser.settings.acousticPreset,
          bgAmbienceVolume: dbUser.settings.bgAmbienceVolume,
          completionChime: dbUser.settings.completionChime,
          autoPlayAudio: dbUser.settings.autoPlayAudio,
          theme: dbUser.settings.theme,
        }
      : undefined,
    presets: presets.map((p) => ({
      name: p.name,
      focusMinutes: p.focusMinutes,
      shortBreak: p.shortBreak,
      longBreak: p.longBreak,
      cycles: p.cycles,
      isDefault: p.isDefault,
    })),
    streak: streak
      ? {
          currentStreak: streak.currentStreak,
          longestStreak: streak.longestStreak,
          totalFocusHours: streak.totalFocusHours,
          // Calendar day (YYYY-MM-DD) of the last completed focus session
          lastActiveDate: streak.lastActiveDate ? streak.lastActiveDate.toISOString().slice(0, 10) : null,
        }
      : undefined,
    sessions: focusSessions.map((fs) => ({
      id: fs.id,
      sessionCode: fs.sessionCode || `#SESS-${fs.id.slice(-4)}`,
      timeDisplay: fs.startedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      startedAt: fs.startedAt.toISOString(),
      completedAt: fs.completedAt ? fs.completedAt.toISOString() : fs.startedAt.toISOString(),
      mode: (fs.mode === "SHORT_BREAK" ? "shortBreak" : fs.mode === "LONG_BREAK" ? "longBreak" : "focus") as
        | "focus"
        | "shortBreak"
        | "longBreak",
      protocol: fs.protocol || "Deep Focus",
      target: fs.target || "25:00 / 25:00",
      plannedSeconds: fs.plannedDuration,
      actualSeconds: fs.actualDuration,
      blocks: `${fs.deflectionsCount} distracted attempts`,
      blockColor: fs.deflectionsCount === 0 ? "text-emerald-500" : "text-amber-500",
      status: (fs.status === "COMPLETED" ? "Completed" : "Ended early") as "Completed" | "Ended early",
      statusSuccess: fs.status === "COMPLETED",
      deflectionsCount: fs.deflectionsCount,
      stakeXp: fs.stakeXp,
      cycle: fs.cycle,
      totalCycles: fs.totalCycles,
      goal: fs.goal || undefined,
      intent: fs.intent || undefined,
      notes: fs.notes || undefined,
    })),
    gamification: gamification
      ? {
          level: gamification.level,
          currentXp: gamification.currentXp,
          nextLevelXp: gamification.nextLevelXp,
          totalXp: gamification.totalXp,
          streakTokens: gamification.streakTokens,
          totalShieldsRepelled: gamification.totalShieldsRepelled,
          lastActiveDate: gamification.lastActiveDate,
          unlockedAchievementIds: achievements.map((a) => a.achievementId),
          unlockedAchievementDates: achievements.reduce((acc, a) => {
            acc[a.achievementId] = a.unlockedAt.toISOString();
            return acc;
          }, {} as Record<string, string>),
        }
      : undefined,
    primaryAnchor: prefs.primary_anchor || latestWithGoal?.goal || undefined,
    sessionIntent: prefs.session_intent || latestWithGoal?.intent || undefined,
    milestones: Array.isArray(milestones) ? (milestones as SyncPayload["milestones"]) : undefined,
    visualMode: prefs.visual_mode || undefined,
    shortcutsEnabled: prefs.shortcuts_enabled !== undefined ? prefs.shortcuts_enabled === "true" : undefined,
    spotifyPrefs: parseJsonPreference<SyncPayload["spotifyPrefs"]>(prefs.spotify_prefs),
    intentWhitelist: Array.isArray(intentWhitelist) ? (intentWhitelist as string[]) : undefined,
    stakeVault: parseJsonPreference<SyncPayload["stakeVault"]>(prefs.stake_vault),
    deflectionLogs: rawDeflections.map((d) => ({
      id: d.id,
      domain: d.path || d.url,
      url: d.url,
      timestamp: new Date(d.attemptedAt).getTime(),
    })),
    exportedAt: new Date().toISOString(),
    version: "1.0.0",
  };
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Create an account or sign in to sync." },
        { status: 401 }
      );
    }

    const payload = await fetchCloudSyncPayload(user.id);
    return NextResponse.json({ success: true, data: payload, user });
  } catch (error) {
    console.error("Sync pull error:", error);
    return NextResponse.json(
      { error: "Failed to pull cloud sync data." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Create an account or sign in to sync." },
        { status: 401 }
      );
    }

    const limit = await rateLimit(`sync:${user.id}`, 60, 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Too many sync requests. Please wait a moment." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json({ error: "Invalid sync payload format." }, { status: 400 });
    }

    const body = rawBody as SyncPayload;
    const userId = user.id;

    // 1. Blocklist (capped at 500 items). Adds and updates only; removals go
    //    through /api/sync/blocklist so other devices can't resurrect them.
    if (Array.isArray(body.blocklist) && body.blocklist.length > 0) {
      const existing = await prisma.blockedWebsite.findMany({ where: { userId } });
      const existingMap = new Map(existing.map((b) => [b.url, b]));
      const toCreate: Array<{ userId: string; url: string; active: boolean; deflections: number; icon: string }> = [];
      const updates: Promise<unknown>[] = [];

      for (const item of body.blocklist.slice(0, 500)) {
        if (!item || typeof item !== "object") continue;
        const url = normalizeBlockedUrl(item.url || item.domain);
        if (!url || toCreate.some((c) => c.url === url)) continue;

        const deflections = clampInt(item.deflections, 0, 10_000_000, 0);
        const active = item.active !== false;
        const icon = cleanText(item.icon, 32) ?? "link";
        const current = existingMap.get(url);

        if (current) {
          const nextDeflections = Math.max(current.deflections, deflections);
          if (current.deflections !== nextDeflections || current.active !== active || current.icon !== icon) {
            updates.push(
              prisma.blockedWebsite.update({
                where: { id: current.id },
                data: { active, deflections: nextDeflections, icon },
              })
            );
          }
        } else {
          toCreate.push({ userId, url, active, deflections, icon });
        }
      }

      if (toCreate.length > 0) {
        // The unique (userId, url) key makes concurrent pushes safe
        await prisma.blockedWebsite.createMany({ data: toCreate, skipDuplicates: true });
      }
      await Promise.all(updates);
    }

    // 2. Shortcuts (reserved "__" action types are rejected)
    const shortcuts = sanitizeShortcuts(body.shortcuts);
    if (shortcuts.length > 0) {
      await prisma.$transaction(
        shortcuts.map((shortcut) =>
          prisma.userShortcut.upsert({
            where: { userId_actionType: { userId, actionType: shortcut.actionType } },
            create: { userId, actionType: shortcut.actionType, keys: shortcut.keys },
            update: { keys: shortcut.keys },
          })
        )
      );
    }

    // 3. Settings: whitelisted columns only
    if (body.settings && typeof body.settings === "object") {
      const existingSettings = await prisma.userSettings.findUnique({ where: { userId } });
      const settings = sanitizeSettings(body.settings, existingSettings ?? undefined);
      await prisma.userSettings.upsert({
        where: { userId },
        create: { userId, ...settings },
        update: settings,
      });
    }

    // 4. Presets
    if (Array.isArray(body.presets) && body.presets.length > 0) {
      const existingPresets = await prisma.timerPreset.findMany({ where: { userId } });
      const presetMap = new Map(existingPresets.map((p) => [p.name.toLowerCase(), p]));
      const toCreatePresets: Array<NonNullable<ReturnType<typeof sanitizePreset>> & { userId: string }> = [];
      const presetUpdates: Promise<unknown>[] = [];

      for (const raw of body.presets.slice(0, 50)) {
        const preset = sanitizePreset(raw);
        if (!preset) continue;
        const key = preset.name.toLowerCase();
        const existing = presetMap.get(key);
        if (existing) {
          presetUpdates.push(
            prisma.timerPreset.update({
              where: { id: existing.id },
              data: {
                focusMinutes: preset.focusMinutes,
                shortBreak: preset.shortBreak,
                longBreak: preset.longBreak,
                cycles: preset.cycles,
              },
            })
          );
        } else if (!toCreatePresets.some((p) => p.name.toLowerCase() === key)) {
          toCreatePresets.push({ userId, ...preset });
        }
      }

      if (toCreatePresets.length > 0) {
        await prisma.timerPreset.createMany({ data: toCreatePresets });
      }
      await Promise.all(presetUpdates);
    }

    // 5. Focus sessions, de-duplicated by start time
    if (Array.isArray(body.sessions) && body.sessions.length > 0) {
      await storeSessions(userId, body.sessions);
    }

    // 6. Secondary gamification counters. Achievements, XP and shield totals
    //    are recomputed from stored sessions below; client claims are ignored.
    if (body.gamification && typeof body.gamification === "object") {
      const existing = await prisma.userGamification.findUnique({ where: { userId } });
      const extras = sanitizeGamificationExtras(body.gamification, existing);
      await prisma.userGamification.upsert({
        where: { userId },
        create: { userId, ...extras },
        update: { ...extras, lastActiveDate: extras.lastActiveDate ?? existing?.lastActiveDate ?? null },
      });
    }

    // 7. Deflection logs
    if (Array.isArray(body.deflectionLogs) && body.deflectionLogs.length > 0) {
      const logs = body.deflectionLogs
        .slice(0, 50)
        .map((log) => {
          const url = normalizeBlockedUrl(log?.url || log?.domain);
          return url ? { url, path: cleanText(log.domain, 253), attemptedAt: parseDate(log.timestamp) ?? new Date() } : null;
        })
        .filter((l): l is NonNullable<typeof l> => l !== null);

      if (logs.length > 0) {
        const existingLogs = await prisma.deflectionEvent.findMany({
          where: { userId, attemptedAt: { in: logs.map((l) => l.attemptedAt) } },
          select: { attemptedAt: true, url: true },
        });
        const seen = new Set(existingLogs.map((el) => `${el.url}_${el.attemptedAt.getTime()}`));
        const toCreate = logs.filter((l) => {
          const key = `${l.url}_${l.attemptedAt.getTime()}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        if (toCreate.length > 0) {
          await prisma.deflectionEvent.createMany({
            data: toCreate.map((l) => ({ userId, ...l })),
          });
        }
      }
    }

    // 8. Preferences
    const prefs: Array<[PreferenceKey, string | null]> = [];
    if (typeof body.visualMode === "string") prefs.push(["visual_mode", cleanText(body.visualMode, 40)]);
    if (typeof body.shortcutsEnabled === "boolean") prefs.push(["shortcuts_enabled", String(body.shortcutsEnabled)]);
    if (typeof body.primaryAnchor === "string") prefs.push(["primary_anchor", cleanText(body.primaryAnchor, 500)]);
    if (typeof body.sessionIntent === "string") prefs.push(["session_intent", cleanText(body.sessionIntent, 500)]);
    if (Array.isArray(body.milestones)) prefs.push(["session_milestones", boundedJson(body.milestones.slice(0, 50))]);
    if (typeof body.settings?.adaptiveIntervals === "boolean") {
      prefs.push(["adaptive_intervals", String(body.settings.adaptiveIntervals)]);
    }
    if (Array.isArray(body.intentWhitelist)) {
      const reasons = body.intentWhitelist
        .filter((r): r is string => typeof r === "string")
        .map((r) => r.toLowerCase().trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 100);
      prefs.push(["intent_whitelist", boundedJson(reasons)]);
    }
    if (body.stakeVault && typeof body.stakeVault === "object") prefs.push(["stake_vault", boundedJson(body.stakeVault)]);
    if (body.spotifyPrefs && typeof body.spotifyPrefs === "object") prefs.push(["spotify_prefs", boundedJson(body.spotifyPrefs)]);
    if (isValidTimeZone(body.timeZone)) prefs.push(["time_zone", body.timeZone]);

    const prefOps = preferenceUpserts(
      userId,
      prefs.filter((entry): entry is [PreferenceKey, string] => entry[1] !== null)
    );
    if (prefOps.length > 0) {
      await prisma.$transaction(prefOps);
    }

    // 9. XP, level and streaks are derived from the stored sessions, never
    //    taken from the client. Then settle any challenges this unlocked.
    await recomputeUserProgress(userId);
    await resolveAcceptedChallenges(userId);

    // Return the consolidated cloud state so the client doesn't need a second pull
    const updatedPayload = await fetchCloudSyncPayload(userId);

    return NextResponse.json({
      success: true,
      data: updatedPayload,
      syncedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Sync push error:", error);
    return NextResponse.json(
      { error: "Failed to push sync data to cloud." },
      { status: 500 }
    );
  }
}
