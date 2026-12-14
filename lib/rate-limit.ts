/**
 * Fixed-window rate limiter.
 *
 * With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set (or Vercel's
 * KV_REST_API_URL / KV_REST_API_TOKEN), counters live in Redis and are shared
 * by every server instance. Without them, or if Redis can't be reached, each
 * instance counts in its own memory, which only slows abuse down on
 * serverless hosts.
 */
import crypto from "crypto";

export interface RateLimitResult {
	ok: boolean;
	retryAfterSeconds: number;
}

interface Bucket {
	count: number;
	resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 10_000;
const REDIS_TIMEOUT_MS = 1500;

function sweep(now: number) {
	if (buckets.size < MAX_TRACKED_KEYS) return;
	for (const [key, bucket] of buckets) {
		if (bucket.resetAt <= now) buckets.delete(key);
	}
}

function memoryRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
	const now = Date.now();
	sweep(now);

	const bucket = buckets.get(key);
	if (!bucket || bucket.resetAt <= now) {
		buckets.set(key, { count: 1, resetAt: now + windowMs });
		return { ok: true, retryAfterSeconds: 0 };
	}

	bucket.count += 1;
	if (bucket.count > limit) {
		return {
			ok: false,
			retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
		};
	}
	return { ok: true, retryAfterSeconds: 0 };
}

function redisConfig(): { url: string; token: string } | null {
	const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
	const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
	return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

let redisWarned = false;

async function redisRateLimit(
	config: { url: string; token: string },
	key: string,
	limit: number,
	windowMs: number,
): Promise<RateLimitResult> {
	// Keys can contain emails or IPs, so only a hash is sent to Redis
	const redisKey = `dnd:rl:${crypto.createHash("sha256").update(key).digest("hex")}`;
	const res = await fetch(`${config.url}/pipeline`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${config.token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify([
			["INCR", redisKey],
			["PEXPIRE", redisKey, String(windowMs), "NX"],
			["PTTL", redisKey],
		]),
		cache: "no-store",
		signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`Redis responded ${res.status}`);

	const results = (await res.json()) as { result?: unknown; error?: string }[];
	const count = Number(results?.[0]?.result);
	const ttlMs = Number(results?.[2]?.result);
	if (!Number.isFinite(count)) throw new Error(results?.[0]?.error || "Bad Redis reply");

	if (count > limit) {
		const waitMs = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : windowMs;
		return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
	}
	return { ok: true, retryAfterSeconds: 0 };
}

/**
 * Records one hit for `key` and reports whether it is still within `limit`
 * hits per `windowMs`.
 */
export async function rateLimit(
	key: string,
	limit: number,
	windowMs: number,
): Promise<RateLimitResult> {
	const config = redisConfig();
	if (config) {
		try {
			return await redisRateLimit(config, key, limit, windowMs);
		} catch (err) {
			if (!redisWarned) {
				redisWarned = true;
				console.error("Rate limit store unavailable, using in-memory counters:", err);
			}
		}
	}
	return memoryRateLimit(key, limit, windowMs);
}

/**
 * Best-effort client IP from proxy headers.
 */
export function getClientIp(headers: Headers): string {
	const forwarded = headers.get("x-forwarded-for");
	if (forwarded) {
		const first = forwarded.split(",")[0]?.trim();
		if (first) return first;
	}
	return headers.get("x-real-ip")?.trim() || "unknown";
}
