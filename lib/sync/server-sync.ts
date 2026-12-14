/**
 * Server-side validation for data pushed by clients through /api/sync.
 *
 * Every field written to the database goes through one of these helpers, so a
 * client can only set whitelisted columns, with sane types and ranges.
 */
import { MAX_STAKE_XP } from "../gamification/xp-rules";
import type {
	SerializedShortcut,
	SyncPayload,
	TimerPresetPayload,
	UserGamificationState,
	UserSettingsPayload,
} from "./sync-types";


/** Prefix reserved for server-owned rows stored in the user_shortcuts table. */
export const RESERVED_SHORTCUT_PREFIX = "__";

const MAX_TEXT = 2_000;
const MAX_JSON_BYTES = 32_000;

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, Math.round(n)));
}

export function cleanText(value: unknown, maxLength = MAX_TEXT): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed ? trimmed.slice(0, maxLength) : null;
}

export function parseDate(value: unknown): Date | null {
	if (typeof value !== "string" && typeof value !== "number") return null;
	const date = new Date(value);
	const time = date.getTime();
	// Reject invalid dates and anything implausibly far in the past or future
	if (Number.isNaN(time) || time < Date.UTC(2020, 0, 1) || time > Date.now() + 24 * 3600 * 1000) {
		return null;
	}
	return date;
}

/** Serializes a value for storage, refusing oversized blobs. */
export function boundedJson(value: unknown): string | null {
	try {
		const json = JSON.stringify(value);
		return json && json.length <= MAX_JSON_BYTES ? json : null;
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface SanitizedSettings {
	deepFocusMinutes: number;
	shortBreakMinutes: number;
	longBreakMinutes: number;
	longBreakCadence: number;
	autoStartBreaks: boolean;
	autoStartFocus: boolean;
	strictBlocking: "STRICT" | "SUSPEND";
	lockSettingsDuringFocus: boolean;
	acousticPreset: string;
	bgAmbienceVolume: number;
	completionChime: boolean;
	autoPlayAudio: boolean;
	theme: "LIGHT" | "DARK" | "SYSTEM";
}

export const DEFAULT_SETTINGS: SanitizedSettings = {
	deepFocusMinutes: 25,
	shortBreakMinutes: 5,
	longBreakMinutes: 15,
	longBreakCadence: 4,
	autoStartBreaks: true,
	autoStartFocus: false,
	strictBlocking: "STRICT",
	lockSettingsDuringFocus: true,
	acousticPreset: "rain",
	bgAmbienceVolume: 65,
	completionChime: true,
	autoPlayAudio: true,
	theme: "SYSTEM",
};

function bool(value: unknown, fallback: boolean): boolean {
	return typeof value === "boolean" ? value : fallback;
}

/**
 * Maps client settings onto the UserSettings columns only. Unknown keys
 * (such as adaptiveIntervals, which is stored separately) are dropped.
 */
export function sanitizeSettings(
	raw: Partial<UserSettingsPayload> | undefined,
	base: SanitizedSettings = DEFAULT_SETTINGS,
): SanitizedSettings {
	const s = raw && typeof raw === "object" ? raw : {};
	const autoPlay =
		typeof s.autoPlayAudio === "boolean"
			? s.autoPlayAudio
			: typeof s.autoPlayOnFocus === "boolean"
				? s.autoPlayOnFocus
				: base.autoPlayAudio;

	return {
		deepFocusMinutes: clampInt(s.deepFocusMinutes, 1, 240, base.deepFocusMinutes),
		shortBreakMinutes: clampInt(s.shortBreakMinutes, 1, 120, base.shortBreakMinutes),
		longBreakMinutes: clampInt(s.longBreakMinutes, 1, 180, base.longBreakMinutes),
		longBreakCadence: clampInt(s.longBreakCadence, 1, 12, base.longBreakCadence),
		autoStartBreaks: bool(s.autoStartBreaks, base.autoStartBreaks),
		autoStartFocus: bool(s.autoStartFocus, base.autoStartFocus),
		strictBlocking:
			s.strictBlocking === "STRICT" || s.strictBlocking === "SUSPEND"
				? s.strictBlocking
				: base.strictBlocking,
		lockSettingsDuringFocus: bool(s.lockSettingsDuringFocus, base.lockSettingsDuringFocus),
		acousticPreset: cleanText(s.acousticPreset, 40) ?? base.acousticPreset,
		bgAmbienceVolume: clampInt(s.bgAmbienceVolume, 0, 100, base.bgAmbienceVolume),
		completionChime: bool(s.completionChime, base.completionChime),
		autoPlayAudio: autoPlay,
		theme:
			s.theme === "LIGHT" || s.theme === "DARK" || s.theme === "SYSTEM" ? s.theme : base.theme,
	};
}

// ---------------------------------------------------------------------------
// Blocklist, shortcuts, presets
// ---------------------------------------------------------------------------

const HOSTNAME_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Lower-cased hostname, or null if the value is not a plausible domain. */
export function normalizeBlockedUrl(value: unknown): string | null {
	if (typeof value !== "string") return null;
	let host = value.trim().toLowerCase();
	if (!host) return null;
	try {
		if (host.includes("://")) host = new URL(host).hostname;
	} catch {
		return null;
	}
	host = host.replace(/\/.*$/, "").replace(/^www\./, "");
	if (host.length > 253 || !HOSTNAME_RE.test(host)) return null;
	return host;
}

/**
 * Keeps only user-editable shortcuts. Action types starting with "__" are
 * reserved for server-managed records (preferences, challenges) and may only
 * be written by the routes that own them.
 */
export function sanitizeShortcuts(raw: unknown): SerializedShortcut[] {
	if (!Array.isArray(raw)) return [];
	const out: SerializedShortcut[] = [];
	const seen = new Set<string>();
	for (const item of raw.slice(0, 100)) {
		if (!item || typeof item !== "object") continue;
		const { actionType, keys } = item as SerializedShortcut;
		if (typeof actionType !== "string" || !actionType || actionType.length > 64) continue;
		if (actionType.startsWith(RESERVED_SHORTCUT_PREFIX) || seen.has(actionType)) continue;
		if (!Array.isArray(keys)) continue;
		const cleanKeys = keys
			.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 32)
			.slice(0, 6);
		seen.add(actionType);
		out.push({ actionType, keys: cleanKeys });
	}
	return out;
}

export function sanitizePreset(raw: TimerPresetPayload) {
	const name = cleanText(raw?.name, 80);
	if (!name) return null;
	return {
		name,
		focusMinutes: clampInt(raw.focusMinutes, 1, 240, 25),
		shortBreak: clampInt(raw.shortBreak, 1, 120, 5),
		longBreak: clampInt(raw.longBreak, 1, 180, 15),
		cycles: clampInt(raw.cycles, 1, 12, 4),
		isDefault: raw.isDefault === true,
	};
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

type SessionInput = NonNullable<SyncPayload["sessions"]>[number];

export function sanitizeSession(s: SessionInput, userId: string) {
	if (!s || typeof s !== "object") return null;
	const startedAt = parseDate(s.startedAt);
	if (!startedAt) return null;
	const plannedDuration = clampInt(s.plannedSeconds, 0, 24 * 3600, 1500);
	return {
		userId,
		sessionCode: cleanText(s.sessionCode, 40),
		startedAt,
		completedAt: parseDate(s.completedAt),
		plannedDuration,
		// Can't focus longer than the session was planned for
		actualDuration: clampInt(s.actualSeconds, 0, Math.max(plannedDuration, 60), 0),
		deflectionsCount: clampInt(s.deflectionsCount, 0, 10_000, 0),
		stakeXp: clampInt(s.stakeXp, 0, MAX_STAKE_XP, 0),
		cycle: clampInt(s.cycle, 1, 100, 1),
		totalCycles: clampInt(s.totalCycles, 1, 100, 4),
		mode: (s.mode === "shortBreak"
			? "SHORT_BREAK"
			: s.mode === "longBreak"
				? "LONG_BREAK"
				: "FOCUS") as "FOCUS" | "SHORT_BREAK" | "LONG_BREAK",
		status: (s.statusSuccess ? "COMPLETED" : "STOPPED") as "COMPLETED" | "STOPPED",
		protocol: cleanText(s.protocol, 80),
		target: cleanText(s.target, 40),
		goal: cleanText(s.goal),
		intent: cleanText(s.intent),
		notes: cleanText(s.notes),
	};
}

// ---------------------------------------------------------------------------
// Gamification
// ---------------------------------------------------------------------------

/**
 * The client may only influence secondary counters. XP, level and streaks are
 * recomputed on the server from stored sessions (see server-progress.ts).
 */
export function sanitizeGamificationExtras(
	raw: Partial<UserGamificationState> | undefined,
	existing?: { streakTokens: number } | null,
) {
	const g = raw && typeof raw === "object" ? raw : {};
	return {
		streakTokens: clampInt(g.streakTokens, 0, 10, existing?.streakTokens ?? 2),
		lastActiveDate: cleanText(g.lastActiveDate, 32),
	};
}

