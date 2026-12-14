import { beforeEach, describe, expect, it, vi } from "vitest";

const stored: { startedAt: Date; actualDuration: number; mode: string }[] = [];
const created: unknown[] = [];

vi.mock("../lib/prisma", () => ({
  prisma: {
    focusSession: {
      findMany: vi.fn(async ({ where }: { where: { startedAt: { in?: Date[] }; mode?: string } }) => {
        if (where.startedAt.in) {
          const times = new Set(where.startedAt.in.map((d) => d.getTime()));
          return stored.filter((s) => times.has(s.startedAt.getTime()));
        }
        return stored.filter((s) => !where.mode || s.mode === where.mode);
      }),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => {
        created.push(...data);
        return { count: data.length };
      }),
    },
  },
}));

const { storeSessions } = await import("../lib/sessions/server-sessions");

const focus = (iso: string, seconds = 1500) => ({
  id: iso,
  startedAt: iso,
  completedAt: iso,
  mode: "focus" as const,
  plannedSeconds: 1500,
  actualSeconds: seconds,
  statusSuccess: true,
  deflectionsCount: 0,
});

describe("storeSessions", () => {
  beforeEach(() => {
    stored.length = 0;
    created.length = 0;
  });

  it("stores back-to-back sessions", async () => {
    const added = await storeSessions("u1", [
      focus("2026-12-08T10:00:00Z"),
      focus("2026-12-08T10:25:00Z"),
    ] as never);
    expect(added).toBe(2);
  });

  it("rejects sessions that overlap each other", async () => {
    const added = await storeSessions("u1", [
      focus("2026-12-08T10:00:00Z"),
      focus("2026-12-08T10:10:00Z"),
      focus("2026-12-08T10:20:00Z"),
    ] as never);
    // 10:10 overlaps 10:00–10:25; 10:20 also overlaps it
    expect(added).toBe(1);
  });

  it("rejects sessions that overlap stored ones", async () => {
    stored.push({ startedAt: new Date("2026-12-08T10:00:00Z"), actualDuration: 1500, mode: "FOCUS" });
    const added = await storeSessions("u1", [focus("2026-12-08T10:05:00Z")] as never);
    expect(added).toBe(0);
  });

  it("rejects sessions ending in the future", async () => {
    const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    expect(await storeSessions("u1", [focus(soon)] as never)).toBe(0);
  });
});
