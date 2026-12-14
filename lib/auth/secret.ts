const DEV_FALLBACK_SECRET = "dnd-secret-key-development-only-change-in-prod";

/**
 * Single source of truth for the server signing/encryption secret.
 * Throws in production when no secret is configured.
 */
export function getAuthSecret(): string {
	const secret =
		process.env.AUTH_SECRET ||
		process.env.NEXTAUTH_SECRET ||
		process.env.BETTER_AUTH_SECRET;

	if (!secret && process.env.NODE_ENV === "production") {
		throw new Error(
			"FATAL: AUTH_SECRET or NEXTAUTH_SECRET environment variable is missing in production.",
		);
	}

	return secret || DEV_FALLBACK_SECRET;
}
