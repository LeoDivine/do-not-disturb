import { prisma } from "../prisma";
import { revokeAllAuthSessions } from "./sessions";

/**
 * Finds or creates the account for a Google-verified email.
 *
 * Google has proven ownership of the address, so the account is marked
 * verified. If an unverified password account already holds this email, it
 * may have been registered by someone else: its password is removed and its
 * sessions are revoked, so only the address owner keeps access.
 */
export async function findOrCreateGoogleUser(profile: {
	email: string;
	name?: string | null;
	avatarUrl?: string | null;
}) {
	const email = profile.email.trim().toLowerCase();
	const name = profile.name || "Google User";
	const avatarUrl = profile.avatarUrl || null;

	const existing = await prisma.user.findUnique({ where: { email } });

	if (!existing) {
		return prisma.user.create({
			data: {
				email,
				name,
				avatarUrl,
				emailVerified: new Date(),
				settings: { create: {} },
				streak: {
					create: { currentStreak: 0, longestStreak: 0, totalFocusHours: 0 },
				},
			},
		});
	}

	const updates: {
		name?: string;
		avatarUrl?: string;
		emailVerified?: Date;
		passwordHash?: null;
	} = {};
	if (profile.name && (!existing.name || existing.name === "Google User")) {
		updates.name = profile.name;
	}
	if (avatarUrl && (!existing.avatarUrl || existing.avatarUrl.includes("default-user"))) {
		updates.avatarUrl = avatarUrl;
	}
	if (!existing.emailVerified) {
		updates.emailVerified = new Date();
		if (existing.passwordHash) {
			updates.passwordHash = null;
			await revokeAllAuthSessions(existing.id);
		}
	}

	if (Object.keys(updates).length === 0) return existing;
	return prisma.user.update({ where: { id: existing.id }, data: updates });
}
