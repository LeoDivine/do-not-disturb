import { prisma } from "./prisma";

/** Keys stored in the user_preferences table. */
export const PREFERENCE_KEYS = [
	"visual_mode",
	"shortcuts_enabled",
	"primary_anchor",
	"session_intent",
	"session_milestones",
	"adaptive_intervals",
	"intent_whitelist",
	"stake_vault",
	"spotify_prefs",
	"time_zone",
] as const;

export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

export async function getPreferences(userId: string): Promise<Partial<Record<PreferenceKey, string>>> {
	const rows = await prisma.userPreference.findMany({
		where: { userId },
		select: { key: true, value: true },
	});
	const out: Partial<Record<PreferenceKey, string>> = {};
	for (const row of rows) {
		if ((PREFERENCE_KEYS as readonly string[]).includes(row.key)) {
			out[row.key as PreferenceKey] = row.value;
		}
	}
	return out;
}

/** Builds upsert operations, for use inside prisma.$transaction. */
export function preferenceUpserts(
	userId: string,
	values: Array<[PreferenceKey, string]>,
) {
	return values.map(([key, value]) =>
		prisma.userPreference.upsert({
			where: { userId_key: { userId, key } },
			create: { userId, key, value },
			update: { value },
		}),
	);
}

export function parseJsonPreference<T>(value: string | undefined): T | undefined {
	if (!value) return undefined;
	try {
		return JSON.parse(value) as T;
	} catch {
		return undefined;
	}
}
