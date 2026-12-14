import { prisma } from "./prisma";

/**
 * Permanently deletes a user and everything stored for them.
 *
 * Most tables cascade from users. Focus sessions are deleted explicitly
 * (their relation is SET NULL), and the user's name is removed from
 * challenges they accepted from other people, which otherwise survive.
 */
export async function deleteUserAccount(userId: string): Promise<void> {
	await prisma.$transaction([
		prisma.focusSession.deleteMany({ where: { userId } }),
		prisma.challenge.updateMany({
			where: { accepterId: userId },
			data: { accepterId: null, accepterName: null },
		}),
		prisma.user.delete({ where: { id: userId } }),
	]);
}
