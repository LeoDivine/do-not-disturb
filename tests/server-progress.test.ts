import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/prisma", () => ({ prisma: {} }));

const { computeProgress, localHourAndWeekday } = await import("../lib/gamification/server-progress");

type S = Parameters<typeof computeProgress>[0][number];

const session = (iso: string, overrides: Partial<S> = {}): S => ({
  startedAt: new Date(iso),
  completedAt: new Date(new Date(iso).getTime() + 1500 * 1000),
  status: "COMPLETED",
  actualDuration: 1500,
  deflectionsCount: 0,
  stakeXp: 0,
  cycle: 1,
  goal: null,
  intent: null,
  ...overrides,
});

describe("computeProgress", () => {
  const now = new Date("2026-12-10T18:00:00Z");

  it("awards session XP plus the achievements the history supports", () => {
    const p = computeProgress([session("2026-12-08T10:00:00Z", { actualDuration: 1200 })], "UTC", now);
    // 20 min: 200 + 50 + 35 = 285; first_spark (+50) is the only unlock
    // (25+ minutes with no distractions would also earn iron_will)
    expect(Array.from(p.achievements.keys())).toEqual(["first_spark"]);
    expect(p.totalXp).toBe(285 + 50);
  });

  it("counts streaks in the user's time zone", () => {
    const sessions = [
      session("2026-12-08T10:00:00Z"),
      session("2026-12-09T10:00:00Z"),
      session("2026-12-10T10:00:00Z"),
    ];
    const p = computeProgress(sessions, "UTC", now);
    expect(p.currentStreak).toBe(3);
    expect(p.longestStreak).toBe(3);
    expect(p.achievements.has("streak_3")).toBe(true);
  });

  it("does not let a lost stake take XP below zero", () => {
    const p = computeProgress(
      [session("2026-12-08T10:00:00Z", { status: "STOPPED", actualDuration: 60, stakeXp: 500 })],
      "UTC",
      now,
    );
    expect(p.totalXp).toBe(0);
  });

  it("keeps a won stake", () => {
    const withStake = computeProgress([session("2026-12-08T10:00:00Z", { stakeXp: 100 })], "UTC", now);
    const without = computeProgress([session("2026-12-08T10:00:00Z")], "UTC", now);
    expect(withStake.totalXp - without.totalXp).toBe(100);
  });

  it("caps rewarded deflections when totalling shields", () => {
    const p = computeProgress([session("2026-12-08T10:00:00Z", { deflectionsCount: 9999 })], "UTC", now);
    expect(p.totalShieldsRepelled).toBe(20);
  });

  it("ignores one-minute sessions for achievements", () => {
    const p = computeProgress(
      Array.from({ length: 30 }, (_, i) =>
        session(new Date(Date.UTC(2026, 11, 8, 8, i * 2)).toISOString(), { actualDuration: 60 }),
      ),
      "UTC",
      now,
    );
    expect(p.achievements.size).toBe(0);
    expect(p.totalXp).toBe(30 * 10);
  });
});

describe("localHourAndWeekday", () => {
  it("converts to the given time zone", () => {
    // 2026-12-12 is a Saturday; 23:30 UTC is 08:30 Sunday in Tokyo
    expect(localHourAndWeekday(new Date("2026-12-12T23:30:00Z"), "Asia/Tokyo")).toEqual({ hour: 8, weekday: 0 });
    expect(localHourAndWeekday(new Date("2026-12-12T23:30:00Z"), "UTC")).toEqual({ hour: 23, weekday: 6 });
  });
});
