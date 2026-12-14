import { NextRequest, NextResponse } from "next/server";
import { prisma } from "../../../lib/prisma";
import { getSuperAdminUser, isSuperAdminEmail } from "../../../lib/auth";
import { sweepStaleLiveTimers } from "../../../lib/live-timers";
import { pruneAuthSessions } from "../../../lib/auth/sessions";
import { Prisma } from "../../../lib/generated/prisma/client";

const CURATED_PUBLIC_DOMAINS = new Set([
	"youtube.com",
	"reddit.com",
	"x.com",
	"twitter.com",
	"instagram.com",
	"tiktok.com",
	"facebook.com",
	"netflix.com",
	"twitch.tv",
	"linkedin.com",
	"discord.com",
	"news.ycombinator.com",
	"pinterest.com",
	"threads.net",
]);

/** Most users returned in the directory; search narrows the list server-side. */
const USER_DIRECTORY_LIMIT = 500;

const num = (v: unknown) => Number(v ?? 0);
const pct = (part: number, whole: number) =>
	whole > 0 ? Number(((part / whole) * 100).toFixed(1)) : 0;

/**
 * Superadmin overview. Platform figures are computed with SQL aggregates so
 * the cost doesn't grow with every row; only one page of users is loaded.
 */
export async function GET(req: NextRequest) {
	try {
		const adminUser = await getSuperAdminUser();
		if (!adminUser) {
			return NextResponse.json(
				{ error: "Unauthorized. Superadmin access required." },
				{ status: 403 }
			);
		}

		const searchQuery = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 100);

		const now = new Date();
		const nowMs = now.getTime();
		const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
		const sevenDaysAgo = new Date(nowMs - 7 * 24 * 60 * 60 * 1000);
		const thirtyDaysAgo = new Date(nowMs - 30 * 24 * 60 * 60 * 1000);
		const twentyFourHoursAgo = new Date(nowMs - 24 * 60 * 60 * 1000);
		const trendStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 13);

		await sweepStaleLiveTimers(true);

		const userWhere: Prisma.UserWhereInput = searchQuery
			? {
					OR: [
						{ name: { contains: searchQuery, mode: "insensitive" } },
						{ email: { contains: searchQuery, mode: "insensitive" } },
					],
				}
			: {};

		const [
			totalUsers,
			newUsersToday,
			newUsersThisWeek,
			newUsersThisMonth,
			directoryUsers,
			matchingUsersCount,
			liveTimers,
			focusTotals,
			protocolRows,
			hourlyRows,
			trendRows,
			signupRows,
			activeUserRows,
			activationRows,
			settingsAgg,
			domainRows,
			blocklistTotals,
			deflectionEventsToday,
			totalDeflectionEvents,
			orphanedDeflectionsCount,
			visualModeRows,
			customPresetUsers,
			shieldsAgg,
			sessionsRows,
		] = await Promise.all([
			prisma.user.count(),
			prisma.user.count({ where: { createdAt: { gte: startOfToday } } }),
			prisma.user.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
			prisma.user.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
			prisma.user.findMany({
				where: userWhere,
				include: {
					settings: true,
					streak: true,
					gamification: true,
					liveTimer: true,
					_count: {
						select: { blockedWebsites: true, achievements: true },
					},
				},
				orderBy: { updatedAt: "desc" },
				take: USER_DIRECTORY_LIMIT,
			}),
			prisma.user.count({ where: userWhere }),
			prisma.liveTimerSession.findMany({
				include: {
					user: { select: { id: true, name: true, email: true, avatarUrl: true } },
				},
				orderBy: { updatedAt: "desc" },
			}),
			prisma.$queryRaw<
				Array<{
					completed: bigint;
					stopped: bigint;
					total_seconds: bigint | null;
					today_seconds: bigint | null;
					week_seconds: bigint | null;
					with_anchor: bigint;
					all_deflections: bigint | null;
					orphaned: bigint;
				}>
			>`
				SELECT
					COUNT(*) FILTER (WHERE "mode" = 'FOCUS' AND "status" = 'COMPLETED') AS completed,
					COUNT(*) FILTER (WHERE "mode" = 'FOCUS' AND "status" = 'STOPPED') AS stopped,
					SUM(GREATEST("actualDuration", 0)) FILTER (WHERE "mode" = 'FOCUS') AS total_seconds,
					SUM(GREATEST("actualDuration", 0)) FILTER (WHERE "mode" = 'FOCUS' AND "startedAt" >= ${startOfToday}) AS today_seconds,
					SUM(GREATEST("actualDuration", 0)) FILTER (WHERE "mode" = 'FOCUS' AND "startedAt" >= ${sevenDaysAgo}) AS week_seconds,
					COUNT(*) FILTER (WHERE "mode" = 'FOCUS' AND ("goal" IS NOT NULL OR "intent" IS NOT NULL)) AS with_anchor,
					SUM("deflectionsCount") AS all_deflections,
					COUNT(*) FILTER (WHERE "userId" IS NULL) AS orphaned
				FROM "focus_sessions"
				WHERE "status" IN ('COMPLETED', 'STOPPED', 'CANCELLED')
			`,
			prisma.$queryRaw<Array<{ protocol: string; count: bigint }>>`
				SELECT COALESCE(NULLIF(btrim("protocol"), ''), 'Deep Focus (25m)') AS protocol, COUNT(*) AS count
				FROM "focus_sessions"
				WHERE "mode" = 'FOCUS' AND "status" IN ('COMPLETED', 'STOPPED', 'CANCELLED')
				GROUP BY 1
				ORDER BY count DESC
				LIMIT 6
			`,
			prisma.$queryRaw<Array<{ hour: number; count: bigint }>>`
				SELECT EXTRACT(HOUR FROM "startedAt")::int AS hour, COUNT(*) AS count
				FROM "focus_sessions"
				WHERE "mode" = 'FOCUS' AND "status" IN ('COMPLETED', 'STOPPED', 'CANCELLED')
				GROUP BY 1
			`,
			prisma.$queryRaw<Array<{ day: string; seconds: bigint | null; completed: bigint }>>`
				SELECT to_char(date_trunc('day', "startedAt"), 'YYYY-MM-DD') AS day,
					SUM(GREATEST("actualDuration", 0)) AS seconds,
					COUNT(*) FILTER (WHERE "status" = 'COMPLETED') AS completed
				FROM "focus_sessions"
				WHERE "mode" = 'FOCUS' AND "status" IN ('COMPLETED', 'STOPPED', 'CANCELLED')
					AND "startedAt" >= ${trendStart}
				GROUP BY 1
			`,
			prisma.$queryRaw<Array<{ day: string; count: bigint }>>`
				SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day, COUNT(*) AS count
				FROM "users"
				WHERE "createdAt" >= ${trendStart}
				GROUP BY 1
			`,
			prisma.$queryRaw<Array<{ dau: bigint; wau: bigint; mau: bigint }>>`
				WITH activity AS (
					SELECT "userId" AS uid, "startedAt" AS at FROM "focus_sessions" WHERE "userId" IS NOT NULL AND "startedAt" >= ${thirtyDaysAgo}
					UNION ALL
					SELECT "id", "updatedAt" FROM "users" WHERE "updatedAt" >= ${thirtyDaysAgo}
					UNION ALL
					SELECT "userId", "lastActiveDate"::timestamp FROM "user_streaks" WHERE "lastActiveDate" >= ${thirtyDaysAgo}
					UNION ALL
					SELECT "userId", ${now}::timestamp FROM "live_timer_sessions" WHERE "userId" IS NOT NULL
				)
				SELECT
					COUNT(DISTINCT uid) FILTER (WHERE at >= ${twentyFourHoursAgo}) AS dau,
					COUNT(DISTINCT uid) FILTER (WHERE at >= ${sevenDaysAgo}) AS wau,
					COUNT(DISTINCT uid) AS mau
				FROM activity
			`,
			prisma.$queryRaw<Array<{ activated: bigint; focus_hours: number | null }>>`
				SELECT
					COUNT(*) FILTER (WHERE COALESCE(s.completed, 0) > 0 OR GREATEST(COALESCE(s.seconds, 0) / 3600.0, COALESCE(st."totalFocusHours", 0)) > 0) AS activated,
					SUM(ROUND(GREATEST(COALESCE(s.seconds, 0) / 3600.0, COALESCE(st."totalFocusHours", 0))::numeric, 1))::float AS focus_hours
				FROM "users" u
				LEFT JOIN (
					SELECT "userId",
						SUM(GREATEST("actualDuration", 0)) AS seconds,
						COUNT(*) FILTER (WHERE "status" = 'COMPLETED') AS completed
					FROM "focus_sessions"
					WHERE "mode" = 'FOCUS' AND "status" IN ('COMPLETED', 'STOPPED')
					GROUP BY "userId"
				) s ON s."userId" = u."id"
				LEFT JOIN "user_streaks" st ON st."userId" = u."id"
			`,
			prisma.$queryRaw<
				Array<{
					with_settings: bigint;
					suspend: bigint;
					auto_breaks_off: bigint;
					auto_focus: bigint;
					acoustic: Record<string, number> | null;
					themes: Record<string, number> | null;
				}>
			>`
				SELECT
					COUNT(*) AS with_settings,
					COUNT(*) FILTER (WHERE "strictBlocking" = 'SUSPEND') AS suspend,
					COUNT(*) FILTER (WHERE "autoStartBreaks" = false) AS auto_breaks_off,
					COUNT(*) FILTER (WHERE "autoStartFocus" = true) AS auto_focus,
					(SELECT jsonb_object_agg(k, c) FROM (SELECT LOWER("acousticPreset") AS k, COUNT(*) AS c FROM "user_settings" WHERE "userId" IS NOT NULL GROUP BY 1) a) AS acoustic,
					(SELECT jsonb_object_agg(k, c) FROM (SELECT "theme"::text AS k, COUNT(*) AS c FROM "user_settings" WHERE "userId" IS NOT NULL GROUP BY 1) t) AS themes
				FROM "user_settings"
				WHERE "userId" IS NOT NULL
			`,
			prisma.$queryRaw<
				Array<{ domain: string; users: bigint; active: bigint; deflections: bigint | null }>
			>`
				SELECT "url" AS domain,
					COUNT(DISTINCT "userId") AS users,
					COUNT(*) FILTER (WHERE "active") AS active,
					SUM("deflections") AS deflections
				FROM "blocked_websites"
				GROUP BY "url"
			`,
			prisma.$queryRaw<Array<{ total: bigint; deflections: bigint | null; orphaned: bigint }>>`
				SELECT COUNT(*) AS total, SUM("deflections") AS deflections,
					COUNT(*) FILTER (WHERE "userId" IS NULL) AS orphaned
				FROM "blocked_websites"
			`,
			prisma.deflectionEvent.count({ where: { attemptedAt: { gte: startOfToday } } }),
			prisma.deflectionEvent.count(),
			prisma.deflectionEvent.count({ where: { userId: null } }),
			prisma.userPreference.groupBy({
				by: ["value"],
				where: { key: "visual_mode" },
				_count: { _all: true },
			}),
			prisma.$queryRaw<Array<{ count: bigint }>>`
				SELECT COUNT(DISTINCT "userId") AS count FROM "timer_presets"
			`,
			prisma.userGamification.aggregate({ _sum: { totalShieldsRepelled: true } }),
			prisma.focusSession.count(),
		]);

		// ----- Live timers -----
		const activeSessionsList = liveTimers.map((s) => {
			const isGuest = !s.userId;
			const remaining =
				s.status === "RUNNING" && s.endsAt
					? Math.max(0, Math.ceil((s.endsAt.getTime() - nowMs) / 1000))
					: s.remainingDuration;
			const plannedMins = Math.max(1, Math.round(s.plannedDuration / 60));
			const protocol =
				s.mode === "SHORT_BREAK"
					? `Short Break (${plannedMins}m)`
					: s.mode === "LONG_BREAK"
						? `Long Break (${plannedMins}m)`
						: `Deep Focus (${plannedMins}m)`;

			return {
				id: s.id,
				sessionCode: s.guestCode || `#LIVE-${(s.userId || s.id).slice(-4).toUpperCase()}`,
				userId: s.userId,
				isGuest,
				userName: isGuest
					? `Local Guest (${(s.guestCode || s.id).slice(-4)})`
					: s.user?.name ||
						(s.user?.email ? s.user.email.split("@")[0] : "Signed-in User"),
				userEmail: isGuest ? null : s.user?.email || null,
				userAvatar: isGuest ? null : s.user?.avatarUrl || null,
				mode: s.mode,
				status: s.status,
				protocol,
				hasAnchor: s.hasAnchor, // Privacy-redacted boolean instead of goal text
				cycle: s.cycle,
				totalCycles: s.totalCycles,
				plannedDuration: s.plannedDuration,
				remainingDuration: remaining,
				endsAt: s.endsAt ? s.endsAt.toISOString() : null,
				deflectionsCount: s.deflectionsCount,
				startedAt: s.startedAt.toISOString(),
				updatedAt: s.updatedAt.toISOString(),
			};
		});

		const modeBreakdown = {
			focus: activeSessionsList.filter((s) => s.mode === "FOCUS").length,
			shortBreak: activeSessionsList.filter((s) => s.mode === "SHORT_BREAK").length,
			longBreak: activeSessionsList.filter((s) => s.mode === "LONG_BREAK").length,
		};

		// ----- User directory (one page) -----
		const directoryIds = directoryUsers.map((u) => u.id);
		const [perUserFocus, perUserDeflections] = directoryIds.length
			? await Promise.all([
					prisma.focusSession.groupBy({
						by: ["userId", "status"],
						where: {
							userId: { in: directoryIds },
							mode: "FOCUS",
							status: { in: ["COMPLETED", "STOPPED", "CANCELLED"] },
						},
						_count: { _all: true },
						_sum: { actualDuration: true },
						_max: { startedAt: true },
					}),
					prisma.focusSession.groupBy({
						by: ["userId"],
						where: {
							userId: { in: directoryIds },
							status: { in: ["COMPLETED", "STOPPED", "CANCELLED"] },
						},
						_sum: { deflectionsCount: true },
						_max: { startedAt: true },
					}),
				])
			: [[], []];

		const userStats = new Map<
			string,
			{ completed: number; stopped: number; seconds: number; lastSessionAt: Date | null; deflections: number }
		>();
		const statsFor = (id: string) => {
			let cur = userStats.get(id);
			if (!cur) {
				cur = { completed: 0, stopped: 0, seconds: 0, lastSessionAt: null, deflections: 0 };
				userStats.set(id, cur);
			}
			return cur;
		};
		for (const row of perUserFocus) {
			if (!row.userId) continue;
			const cur = statsFor(row.userId);
			if (row.status === "COMPLETED") cur.completed += row._count._all;
			else cur.stopped += row._count._all;
			cur.seconds += Math.max(0, row._sum.actualDuration ?? 0);
		}
		for (const row of perUserDeflections) {
			if (!row.userId) continue;
			const cur = statsFor(row.userId);
			cur.deflections += row._sum.deflectionsCount ?? 0;
			const last = row._max.startedAt;
			if (last && (!cur.lastSessionAt || last > cur.lastSessionAt)) cur.lastSessionAt = last;
		}

		const userDirectory = directoryUsers.map((u) => {
			const stats = userStats.get(u.id);
			const resolvedFocusHours = Number(
				Math.max((stats?.seconds ?? 0) / 3600, u.streak?.totalFocusHours ?? 0).toFixed(1)
			);

			const candidateDates: number[] = [u.updatedAt.getTime()];
			if (stats?.lastSessionAt) candidateDates.push(stats.lastSessionAt.getTime());
			if (u.streak?.lastActiveDate) candidateDates.push(u.streak.lastActiveDate.getTime());
			if (u.liveTimer) candidateDates.push(u.liveTimer.updatedAt.getTime());
			const lastActiveDate = new Date(Math.max(...candidateDates));

			const timer = u.liveTimer;
			const activeTimer = timer
				? {
						id: timer.id,
						mode: timer.mode,
						status: timer.status,
						protocol: `${timer.mode === "FOCUS" ? "Deep Focus" : timer.mode === "SHORT_BREAK" ? "Short Break" : "Long Break"} (${Math.max(1, Math.round(timer.plannedDuration / 60))}m)`,
						remainingDuration:
							timer.status === "RUNNING" && timer.endsAt
								? Math.max(0, Math.ceil((timer.endsAt.getTime() - nowMs) / 1000))
								: timer.remainingDuration,
						plannedDuration: timer.plannedDuration,
						endsAt: timer.endsAt ? timer.endsAt.toISOString() : null,
						cycle: timer.cycle,
						totalCycles: timer.totalCycles,
					}
				: null;

			return {
				id: u.id,
				name: u.name || (u.email ? u.email.split("@")[0] : "Anonymous User"),
				email: u.email,
				emailVerified: Boolean(u.emailVerified),
				avatarUrl: u.avatarUrl,
				isSuperAdmin: isSuperAdminEmail(u.email) && Boolean(u.emailVerified),
				createdAt: u.createdAt.toISOString(),
				lastActiveAt: lastActiveDate.toISOString(),
				currentStreak: u.streak?.currentStreak ?? 0,
				longestStreak: u.streak?.longestStreak ?? 0,
				totalFocusHours: resolvedFocusHours,
				level: u.gamification?.level ?? 1,
				totalXp: u.gamification?.totalXp ?? 0,
				totalShieldsRepelled: Math.max(u.gamification?.totalShieldsRepelled ?? 0, stats?.deflections ?? 0),
				achievementsCount: u._count.achievements,
				blockedSitesCount: u._count.blockedWebsites,
				completedSessionsCount: stats?.completed ?? 0,
				stoppedSessionsCount: stats?.stopped ?? 0,
				strictBlocking: u.settings?.strictBlocking ?? "STRICT",
				acousticPreset: u.settings?.acousticPreset ?? "rain",
				theme: u.settings?.theme ?? "SYSTEM",
				activeTimer,
			};
		});

		// ----- Focus totals -----
		const totals = focusTotals[0];
		const completedSessionsCount = num(totals?.completed);
		const stoppedSessionsCount = num(totals?.stopped);
		const totalFinishedFocusSessions = completedSessionsCount + stoppedSessionsCount;
		const completionRate =
			totalFinishedFocusSessions > 0 ? pct(completedSessionsCount, totalFinishedFocusSessions) : 100;

		const activation = activationRows[0];
		const activatedUsers = num(activation?.activated);
		const resolvedTotalFocusHours = Number(
			Math.max(num(totals?.total_seconds) / 3600, num(activation?.focus_hours)).toFixed(1)
		);

		// ----- Settings adoption (users without a settings row use the defaults) -----
		const settings = settingsAgg[0];
		const withoutSettings = Math.max(0, totalUsers - num(settings?.with_settings));
		const suspendModeUsers = num(settings?.suspend);
		const strictModeUsers = totalUsers - suspendModeUsers;
		const autoStartBreaksUsers = totalUsers - num(settings?.auto_breaks_off);
		const autoStartFocusUsers = num(settings?.auto_focus);

		const acousticCounts = new Map<string, number>(
			Object.entries(settings?.acoustic ?? {}).map(([k, v]) => [k, num(v)])
		);
		if (withoutSettings > 0) acousticCounts.set("rain", (acousticCounts.get("rain") ?? 0) + withoutSettings);
		const themeCounts = new Map<string, number>(
			Object.entries(settings?.themes ?? {}).map(([k, v]) => [k, num(v)])
		);
		if (withoutSettings > 0) themeCounts.set("SYSTEM", (themeCounts.get("SYSTEM") ?? 0) + withoutSettings);

		const safeUserDenom = Math.max(1, totalUsers);
		const acousticBreakdown = Array.from(acousticCounts.entries())
			.map(([preset, count]) => ({
				preset: preset.charAt(0).toUpperCase() + preset.slice(1),
				count,
				sharePercent: pct(count, safeUserDenom),
			}))
			.sort((a, b) => b.count - a.count);
		const themeBreakdown = Array.from(themeCounts.entries())
			.map(([theme, count]) => ({ theme, count, sharePercent: pct(count, safeUserDenom) }))
			.sort((a, b) => b.count - a.count);

		const visualCounts = new Map<string, number>();
		for (const row of visualModeRows) {
			const modeVal = (row.value || "timer").toLowerCase();
			const label =
				modeVal === "timer" || modeVal === "classic"
					? "Classic Arc Timer"
					: modeVal === "garden"
						? "Blooming Zen Garden"
						: "Seasonal / Auto Theme";
			visualCounts.set(label, (visualCounts.get(label) || 0) + row._count._all);
		}
		if (visualCounts.size === 0 && totalUsers > 0) {
			visualCounts.set("Classic Arc Timer", totalUsers);
		}
		const visualizerDenom = Math.max(1, Array.from(visualCounts.values()).reduce((a, b) => a + b, 0));
		const visualizerBreakdown = Array.from(visualCounts.entries())
			.map(([visualizer, count]) => ({ visualizer, count, sharePercent: pct(count, visualizerDenom) }))
			.sort((a, b) => b.count - a.count);

		// ----- k-anonymized blocked domains -----
		const publicDomainsList: Array<{
			domain: string;
			usersCount: number;
			activeCount: number;
			totalDeflections: number;
			isRedactedSummary?: boolean;
		}> = [];
		let privateCustomDomainsCount = 0;
		let privateCustomActiveCount = 0;
		let privateCustomDeflections = 0;
		for (const row of domainRows) {
			const usersCount = Math.max(1, num(row.users));
			const item = {
				domain: row.domain,
				usersCount,
				activeCount: num(row.active),
				totalDeflections: num(row.deflections),
			};
			if (usersCount >= 2 || CURATED_PUBLIC_DOMAINS.has(row.domain)) {
				publicDomainsList.push(item);
			} else {
				privateCustomDomainsCount += 1;
				privateCustomActiveCount += item.activeCount;
				privateCustomDeflections += item.totalDeflections;
			}
		}
		publicDomainsList.sort((a, b) =>
			b.totalDeflections !== a.totalDeflections
				? b.totalDeflections - a.totalDeflections
				: b.usersCount - a.usersCount
		);
		const topBlockedDomains = publicDomainsList.slice(0, 10);
		if (privateCustomDomainsCount > 0) {
			topBlockedDomains.push({
				domain: `Private / Single-User Custom URLs (${privateCustomDomainsCount} redacted)`,
				usersCount: 1,
				activeCount: privateCustomActiveCount,
				totalDeflections: privateCustomDeflections,
				isRedactedSummary: true,
			});
		}

		const blockTotals = blocklistTotals[0];
		const totalDeflectionsAllTime = Math.max(
			num(blockTotals?.deflections),
			num(totals?.all_deflections),
			shieldsAgg._sum.totalShieldsRepelled ?? 0,
			totalDeflectionEvents
		);

		// ----- Protocols, hourly distribution, trend -----
		const totalProtocolSessions = Math.max(1, totalFinishedFocusSessions);
		const popularProtocols = protocolRows.map((row) => ({
			protocol: row.protocol,
			count: num(row.count),
			sharePercent: pct(num(row.count), totalProtocolSessions),
		}));

		const hourlyCounts = new Array(24).fill(0);
		for (const row of hourlyRows) hourlyCounts[row.hour] = num(row.count);

		const trendByDay = new Map(trendRows.map((r) => [r.day, r]));
		const signupsByDay = new Map(signupRows.map((r) => [r.day, num(r.count)]));
		const dailyTrend = Array.from({ length: 14 }, (_, idx) => {
			const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (13 - idx));
			const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
			const day = trendByDay.get(dateStr);
			return {
				dateStr,
				label: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
				newSignups: signupsByDay.get(dateStr) ?? 0,
				focusHours: Number((num(day?.seconds) / 3600).toFixed(1)),
				completedSessions: num(day?.completed),
			};
		});

		let bestStartHour = 9;
		let bestWindowSessions = 0;
		for (let h = 0; h < 24; h++) {
			const sum = hourlyCounts[h] + hourlyCounts[(h + 1) % 24] + hourlyCounts[(h + 2) % 24];
			if (sum > bestWindowSessions) {
				bestWindowSessions = sum;
				bestStartHour = h;
			}
		}
		const formatHourLabel = (h: number) => {
			const ampm = h >= 12 ? "PM" : "AM";
			const h12 = h % 12 === 0 ? 12 : h % 12;
			return `${h12}:00 ${ampm}`;
		};

		const activity = activeUserRows[0];

		return NextResponse.json({
			success: true,
			generatedAt: now.toISOString(),
			admin: {
				id: adminUser.id,
				email: adminUser.email,
				name: adminUser.name,
			},
			overview: {
				totalUsers,
				activeTimerUsers: activeSessionsList.length,
				signedInActiveCount: activeSessionsList.filter((s) => !s.isGuest).length,
				guestActiveCount: activeSessionsList.filter((s) => s.isGuest).length,
				runningTimersCount: activeSessionsList.filter((s) => s.status === "RUNNING").length,
				pausedTimersCount: activeSessionsList.filter((s) => s.status === "PAUSED").length,
				modeBreakdown,
				newUsersToday,
				newUsersThisWeek,
				newUsersThisMonth,
				dau: num(activity?.dau),
				wau: num(activity?.wau),
				mau: num(activity?.mau),
				activatedUsers,
				activationRate: pct(activatedUsers, totalUsers),
				totalFocusHoursAllTime: resolvedTotalFocusHours,
				focusHoursToday: Number((num(totals?.today_seconds) / 3600).toFixed(1)),
				focusHoursThisWeek: Number((num(totals?.week_seconds) / 3600).toFixed(1)),
				completedSessionsCount,
				stoppedSessionsCount,
				totalFinishedFocusSessions,
				completionRate,
				totalDeflectionsAllTime,
				deflectionsToday: deflectionEventsToday,
				totalBlockedRules: num(blockTotals?.total),
				strictModeUsers,
				suspendModeUsers,
				peakWindowLabel:
					bestWindowSessions > 0
						? `${formatHourLabel(bestStartHour)} – ${formatHourLabel((bestStartHour + 3) % 24)} UTC`
						: "No sessions yet",
			},
			privacySafeAdoption: {
				acousticBreakdown,
				themeBreakdown,
				visualizerBreakdown,
				autoStartBreaksPct: pct(autoStartBreaksUsers, safeUserDenom),
				autoStartFocusPct: pct(autoStartFocusUsers, safeUserDenom),
				customPresetsUsersCount: num(customPresetUsers[0]?.count),
				anchorAdoptionPct:
					totalFinishedFocusSessions > 0 ? pct(num(totals?.with_anchor), totalFinishedFocusSessions) : 0,
				privateCustomDomainsRedacted: privateCustomDomainsCount,
			},
			storageHygiene: {
				sessionsRows,
				deflectionRows: totalDeflectionEvents,
				blockedWebsiteRows: num(blockTotals?.total),
				orphanedRecordsCount:
					num(totals?.orphaned) + orphanedDeflectionsCount + num(blockTotals?.orphaned),
			},
			activeSessions: activeSessionsList,
			dailyTrend,
			hourlyDistribution: hourlyCounts.map((count, hour) => ({
				hour,
				label: formatHourLabel(hour),
				count,
			})),
			popularProtocols,
			topBlockedDomains,
			users: userDirectory,
			usersTotal: matchingUsersCount,
			usersLimit: USER_DIRECTORY_LIMIT,
		});
	} catch (error) {
		console.error("Failed to load superadmin overview:", error);
		return NextResponse.json(
			{ error: "Failed to load superadmin telemetry." },
			{ status: 500 }
		);
	}
}

export async function POST(req: NextRequest) {
	try {
		const adminUser = await getSuperAdminUser();
		if (!adminUser) {
			return NextResponse.json(
				{ error: "Unauthorized. Superadmin access required." },
				{ status: 403 }
			);
		}

		const body = await req.json().catch(() => ({}));
		if (body?.action === "prune_orphaned") {
			const sweptLiveTimers = await sweepStaleLiveTimers(true);
			const prunedAuthSessions = await pruneAuthSessions();
			await prisma.emailVerificationToken.deleteMany({
				where: { expiresAt: { lt: new Date() } },
			});
			const [deletedSessions, deletedDeflections, deletedWebsites] =
				await prisma.$transaction([
					prisma.focusSession.deleteMany({
						where: { userId: null },
					}),
					prisma.deflectionEvent.deleteMany({
						where: { userId: null },
					}),
					prisma.blockedWebsite.deleteMany({
						where: { userId: null },
					}),
				]);

			return NextResponse.json({
				success: true,
				prunedCount:
					sweptLiveTimers +
					prunedAuthSessions +
					deletedSessions.count +
					deletedDeflections.count +
					deletedWebsites.count,
			});
		}

		return NextResponse.json(
			{ error: "Unsupported admin action" },
			{ status: 400 }
		);
	} catch (error) {
		console.error("Admin maintenance error:", error);
		return NextResponse.json(
			{ error: "Failed to execute maintenance action" },
			{ status: 500 }
		);
	}
}
