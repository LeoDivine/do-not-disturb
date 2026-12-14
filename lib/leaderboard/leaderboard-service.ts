import { prisma } from "../prisma";
import { isSuperAdminEmail } from "../auth";
import { getLevelTitle } from "../gamification/gamification-store";
import { effectiveStreak } from "../gamification/server-progress";
import { sessionXpBreakdown, stakeDelta } from "../gamification/xp-rules";
import {
  LeaderboardEntry,
  LeaderboardMetric,
  LeaderboardResponse,
  LeaderboardTimeframe,
  LeaderboardUser,
} from "./types";

interface ComputeLeaderboardParams {
  metric?: LeaderboardMetric;
  timeframe?: LeaderboardTimeframe;
  currentUserId?: string | null;
  rivalId?: string | null;
  guestStats?: {
    name?: string;
    totalXp?: number;
    level?: number;
    focusHours?: number;
    streak?: number;
    shieldsRepelled?: number;
  };
}

function getStartOfTimeframe(timeframe: LeaderboardTimeframe): Date | null {
  const now = new Date();
  if (timeframe === "this_week") {
    // Current week starting Monday 00:00:00
    const d = new Date(now);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    d.setDate(diff);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  if (timeframe === "this_month") {
    // Current month starting 1st day 00:00:00
    return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  }
  return null;
}

function clampStat(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function getLeaderboardData({
  metric = "xp",
  timeframe = "all_time",
  currentUserId = null,
  rivalId = null,
  guestStats,
}: ComputeLeaderboardParams): Promise<LeaderboardResponse> {
  const allUsersMap = new Map<string, LeaderboardUser>();
  const skippedSuperAdminIds = new Set<string>();

  const startDate = getStartOfTimeframe(timeframe);

  // 1. Query actual database users — NO dummy data.
  //    Users are fetched in the order of the chosen metric so the cap keeps
  //    the real leaders. Weekly/monthly boards are ranked from sessions inside
  //    the window, which this all-time ordering only approximates past the cap.
  const userSelect = {
    id: true,
    name: true,
    email: true,
    avatarUrl: true,
    gamification: {
      select: {
        level: true,
        totalXp: true,
        totalShieldsRepelled: true,
      },
    },
    streak: {
      select: {
        currentStreak: true,
        totalFocusHours: true,
        lastActiveDate: true,
      },
    },
    sessions: {
      where: {
        mode: "FOCUS" as const,
        status: { in: ["COMPLETED" as const, "STOPPED" as const] },
        ...(startDate ? { startedAt: { gte: startDate } } : {}),
      },
      select: {
        status: true,
        actualDuration: true,
        deflectionsCount: true,
        stakeXp: true,
      },
    },
  };

  const orderBy =
    metric === "streak"
      ? { streak: { currentStreak: "desc" as const } }
      : metric === "hours"
        ? { streak: { totalFocusHours: "desc" as const } }
        : { gamification: { totalXp: "desc" as const } };

  type DbLeaderboardUser = Awaited<
    ReturnType<typeof prisma.user.findMany<{ select: typeof userSelect }>>
  >[number];

  const addUser = (u: DbLeaderboardUser) => {
    if (isSuperAdminEmail(u.email)) {
      skippedSuperAdminIds.add(u.id);
      return;
    }

    const completedSessions = u.sessions.filter((s) => s.status === "COMPLETED");
    const sessionSeconds = completedSessions.reduce(
      (acc, s) => acc + (s.actualDuration || 0),
      0
    );
    const sessionHours = Math.round((sessionSeconds / 3600) * 10) / 10;

    let focusHours = sessionHours;
    if (timeframe === "all_time" && u.streak?.totalFocusHours) {
      focusHours = Math.max(
        sessionHours,
        Math.round(u.streak.totalFocusHours * 10) / 10
      );
    }

    // Weekly/monthly XP uses the same per-session rules as the app
    const totalXp =
      timeframe === "all_time"
        ? u.gamification?.totalXp ?? 0
        : Math.max(
            0,
            u.sessions.reduce((acc, s) => {
              const completed = s.status === "COMPLETED";
              const { total } = sessionXpBreakdown({
                actualSeconds: s.actualDuration,
                completed,
                deflections: s.deflectionsCount,
              });
              return acc + total + stakeDelta(s.stakeXp, completed);
            }, 0)
          );

    const level = u.gamification?.level ?? 1;

    allUsersMap.set(u.id, {
      id: u.id,
      // Emails are never exposed publicly; fall back to a generic name
      name: u.name?.trim() || "Focus User",
      avatarUrl: u.avatarUrl,
      level,
      levelTitle: getLevelTitle(level),
      totalXp,
      focusHours,
      // A stored streak goes stale if the user stops syncing; expire it here
      streak: effectiveStreak(u.streak?.currentStreak ?? 0, u.streak?.lastActiveDate),
      shieldsRepelled: u.gamification?.totalShieldsRepelled ?? 0,
    });
  };

  try {
    const dbUsers = await prisma.user.findMany({
      select: userSelect,
      orderBy,
      take: 200,
    });
    dbUsers.forEach(addUser);

    // Always include the signed-in user and invited rival, even outside the cap
    const missingIds = [currentUserId, rivalId].filter(
      (id): id is string => Boolean(id) && !allUsersMap.has(id as string) && !skippedSuperAdminIds.has(id as string)
    );
    if (missingIds.length > 0) {
      const extra = await prisma.user.findMany({
        where: { id: { in: missingIds } },
        select: userSelect,
      });
      extra.forEach(addUser);
    }
  } catch (err) {
    console.error("Database query failed while generating leaderboard:", err);
  }

  // 2. Identify and resolve current user.
  //    Signed-in users are ranked only on stored data; client-supplied stats
  //    are used solely to show a guest where they would place.
  let resolvedCurrentUserId: string | null = null;
  const isCurrentUserSuperAdmin = Boolean(
    currentUserId && skippedSuperAdminIds.has(currentUserId)
  );

  if (currentUserId && !isCurrentUserSuperAdmin) {
    if (allUsersMap.has(currentUserId)) {
      resolvedCurrentUserId = currentUserId;
    }
  } else if (!currentUserId && guestStats) {
    // Unauthenticated guest user: place their local progress in the ranking
    resolvedCurrentUserId = "guest-local-user";
    const level = clampStat(guestStats.level, 1, 1000, 1);
    allUsersMap.set(resolvedCurrentUserId, {
      id: resolvedCurrentUserId,
      name: (guestStats.name || "You (Local)").slice(0, 60),
      avatarUrl: null,
      level,
      levelTitle: getLevelTitle(level),
      totalXp: clampStat(guestStats.totalXp, 0, 50_000_000, 0),
      focusHours: clampStat(guestStats.focusHours, 0, 100_000, 0),
      streak: clampStat(guestStats.streak, 0, 3650, 0),
      shieldsRepelled: clampStat(guestStats.shieldsRepelled, 0, 10_000_000, 0),
    });
  }

  // 3. Score users according to chosen metric
  const userList = Array.from(allUsersMap.values());

  const scoredList = userList.map((user) => {
    const isCurrentUser = Boolean(
      resolvedCurrentUserId && user.id === resolvedCurrentUserId
    );

    let rawScore = 0;
    if (metric === "xp") {
      rawScore = user.totalXp;
    } else if (metric === "hours") {
      rawScore = user.focusHours;
    } else if (metric === "streak") {
      rawScore = user.streak;
    }

    let scoreDisplay = "";
    if (metric === "xp") {
      scoreDisplay = `${rawScore.toLocaleString()} XP`;
    } else if (metric === "hours") {
      scoreDisplay = `${rawScore.toFixed(1)} hrs`;
    } else if (metric === "streak") {
      scoreDisplay = `${rawScore} ${rawScore === 1 ? "day" : "days"}`;
    }

    return {
      ...user,
      isCurrentUser,
      score: rawScore,
      scoreDisplay,
    };
  });

  // 4. Sort descending by score, tiebreak by totalXp, then focusHours, then name
  scoredList.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.totalXp !== a.totalXp) return b.totalXp - a.totalXp;
    if (b.focusHours !== a.focusHours) return b.focusHours - a.focusHours;
    return a.name.localeCompare(b.name);
  });

  // 5. Assign 1-based ranks
  const rankedEntries: LeaderboardEntry[] = scoredList.map((item, idx) => {
    const rank = idx + 1;
    const percentile = Math.max(
      1,
      Math.round((rank / Math.max(1, scoredList.length)) * 100)
    );
    return {
      ...item,
      rank,
      percentile,
    };
  });

  // 6. Find current user entry and surrounding competitor context
  const currentIndex = rankedEntries.findIndex((e) => e.isCurrentUser);
  const currentUser = currentIndex !== -1 ? rankedEntries[currentIndex] : null;

  // First place entry
  const firstPlace = rankedEntries.length > 0 ? rankedEntries[0] : null;

  // User directly above current user (Rank N - 1)
  let userAbove: LeaderboardResponse["userAbove"] = null;
  if (currentUser && currentIndex > 0) {
    const above = rankedEntries[currentIndex - 1];
    const diff = Math.max(0, above.score - currentUser.score);
    let diffDisplay = "";
    if (metric === "xp") {
      diffDisplay = `${diff.toLocaleString()} XP to pass`;
    } else if (metric === "hours") {
      diffDisplay = `${diff.toFixed(1)} hrs to pass`;
    } else if (metric === "streak") {
      diffDisplay = `${diff} ${diff === 1 ? "day" : "days"} to pass`;
    }

    userAbove = {
      entry: above,
      diff,
      diffDisplay,
    };
  }

  // User directly below current user (Rank N + 1)
  let userBelow: LeaderboardResponse["userBelow"] = null;
  if (currentUser && currentIndex < rankedEntries.length - 1) {
    const below = rankedEntries[currentIndex + 1];
    const diff = Math.max(0, currentUser.score - below.score);
    let leadDisplay = "";
    if (metric === "xp") {
      leadDisplay = `${diff.toLocaleString()} XP lead`;
    } else if (metric === "hours") {
      leadDisplay = `${diff.toFixed(1)} hrs lead`;
    } else if (metric === "streak") {
      leadDisplay = `${diff} ${diff === 1 ? "day" : "days"} lead`;
    }

    userBelow = {
      entry: below,
      diff,
      diffDisplay: leadDisplay,
    };
  }

  // 7. Enforce: "keep the total amount of record to 25"
  // and: "for a logged in user, their record and position should always be in view, even though they are the last"
  const MAX_RECORDS = 25;
  let topEntries: LeaderboardEntry[] = [];

  if (rankedEntries.length <= MAX_RECORDS) {
    topEntries = [...rankedEntries];
  } else {
    // There are more than 25 records
    if (currentIndex === -1 || currentIndex < MAX_RECORDS) {
      // User is within the top 25 (or not logged in): simply take the top 25
      topEntries = rankedEntries.slice(0, MAX_RECORDS);
    } else {
      // Current user is beyond rank 25 (e.g. rank 30 or the last rank):
      // Keep total records to exactly 25 by showing top 24 records + the current user record!
      topEntries = [
        ...rankedEntries.slice(0, MAX_RECORDS - 1),
        rankedEntries[currentIndex],
      ];
    }
  }

  const invitedRivalEntry = rivalId
    ? rankedEntries.find((e) => e.id === rivalId) ?? null
    : null;

  return {
    metric,
    timeframe,
    totalParticipants: rankedEntries.length,
    firstPlace,
    currentUser,
    userAbove,
    userBelow,
    topEntries,
    invitedRivalEntry,
    generatedAt: new Date().toISOString(),
  };
}
