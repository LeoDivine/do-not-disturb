/**
 * Sends a transactional email through Resend's HTTP API.
 *
 * Needs RESEND_API_KEY and EMAIL_FROM (e.g. "Do Not Disturb <hello@donotdistrb.com>",
 * on a domain verified in Resend). Without a key, outside production, the
 * message is printed to the server console instead so local sign-ups still work.
 */
export interface EmailMessage {
	to: string;
	subject: string;
	html: string;
	text: string;
}

export function isEmailConfigured(): boolean {
	return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(message: EmailMessage): Promise<boolean> {
	const apiKey = process.env.RESEND_API_KEY;
	const from = process.env.EMAIL_FROM;

	if (!apiKey || !from) {
		if (process.env.NODE_ENV !== "production") {
			console.info(
				`[email:dev] To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`,
			);
			return true;
		}
		console.error("Email is not configured: set RESEND_API_KEY and EMAIL_FROM.");
		return false;
	}

	try {
		const res = await fetch("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				Authorization: `Bearer ${apiKey}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				from,
				to: [message.to],
				subject: message.subject,
				html: message.html,
				text: message.text,
			}),
			cache: "no-store",
		});
		if (!res.ok) {
			console.error("Resend rejected the email:", res.status, await res.text().catch(() => ""));
			return false;
		}
		return true;
	} catch (err) {
		console.error("Failed to reach Resend:", err);
		return false;
	}
}
