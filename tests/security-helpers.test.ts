import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/prisma", () => ({ prisma: {} }));

const { issueGuestToken, verifyGuestToken } = await import("../lib/live-timers");
const { rateLimit } = await import("../lib/rate-limit");

describe("guest live-timer tokens", () => {
  it("accepts tokens this server issued", () => {
    const { id, token } = issueGuestToken();
    expect(verifyGuestToken(token)).toBe(id);
  });

  it("rejects forged or altered tokens", () => {
    const { token } = issueGuestToken();
    const [, sig] = token.split(".");
    expect(verifyGuestToken(`AAAAAAAAAAAA.${sig}`)).toBeNull();
    expect(verifyGuestToken("AAAAAAAAAAAA.forged")).toBeNull();
    expect(verifyGuestToken("anon_123")).toBeNull();
    expect(verifyGuestToken(42)).toBeNull();
  });
});

describe("rateLimit (in-memory fallback)", () => {
  it("allows up to the limit, then blocks with a retry time", async () => {
    const key = `test:${Math.random()}`;
    for (let i = 0; i < 3; i++) expect((await rateLimit(key, 3, 60_000)).ok).toBe(true);
    const blocked = await rateLimit(key, 3, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });
});
