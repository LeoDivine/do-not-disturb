import { describe, expect, it } from "vitest";
import {
  achievementsMet,
  calculateLevelFromTotalXp,
  MAX_REWARDED_DEFLECTIONS,
  sessionXpBreakdown,
  stakeDelta,
  type AchievementContext,
} from "../lib/gamification/xp-rules";
import { ACHIEVEMENTS_CATALOG } from "../lib/gamification/achievements-data";

describe("sessionXpBreakdown", () => {
  it("gives 10 XP per minute for a stopped session, with no bonuses", () => {
    expect(sessionXpBreakdown({ actualSeconds: 900, completed: false, deflections: 4 }, 10).total).toBe(150);
  });

  it("adds target, zen and streak bonuses to a qualifying completed session", () => {
    // 25 min = 250, +50 target, +35 zen, +min(50, 4*5)=20 streak
    expect(sessionXpBreakdown({ actualSeconds: 1500, completed: true, deflections: 0 }, 4).total).toBe(355);
  });

  it("pays 15 XP per deflection instead of the zen bonus, capped", () => {
    const xp = sessionXpBreakdown({ actualSeconds: 1500, completed: true, deflections: 1000 }, 0).total;
    expect(xp).toBe(250 + 50 + MAX_REWARDED_DEFLECTIONS * 15);
  });

  it("gives no completion bonuses to sessions shorter than 10 minutes", () => {
    expect(sessionXpBreakdown({ actualSeconds: 60, completed: true, deflections: 0 }, 30).total).toBe(10);
  });

  it("totals equal the sum of the lines shown to the user", () => {
    const { total, lines } = sessionXpBreakdown({ actualSeconds: 3000, completed: true, deflections: 3 }, 7);
    expect(lines.reduce((sum, l) => sum + l.xp, 0)).toBe(total);
  });
});

describe("stakeDelta", () => {
  it("wins on completion, loses otherwise, and caps at 500", () => {
    expect(stakeDelta(50, true)).toBe(50);
    expect(stakeDelta(50, false)).toBe(-50);
    expect(stakeDelta(10_000, true)).toBe(500);
    expect(stakeDelta(-5, true)).toBe(0);
  });
});

describe("calculateLevelFromTotalXp", () => {
  it("starts at level 1 and needs 300 XP for level 2", () => {
    expect(calculateLevelFromTotalXp(0).level).toBe(1);
    expect(calculateLevelFromTotalXp(299).level).toBe(1);
    expect(calculateLevelFromTotalXp(300)).toMatchObject({ level: 2, currentLevelXp: 0 });
  });
});

describe("achievementsMet", () => {
  const base: AchievementContext = {
    session: { actualSeconds: 600, deflections: 0, hasIntent: false, cycle: 1, hour: 10, weekday: 2 },
    completedCount: 1,
    sameDayCompletedCount: 1,
    totalShields: 0,
    totalFocusSeconds: 600,
    streak: 1,
    level: 1,
  };

  it("unlocks only first_spark for a plain first session", () => {
    expect(achievementsMet(base)).toEqual(["first_spark"]);
  });

  it("has a rule for every catalog achievement", () => {
    const everything: AchievementContext = {
      session: { actualSeconds: 3600, deflections: 0, hasIntent: true, cycle: 4, hour: 6, weekday: 0 },
      completedCount: 100,
      sameDayCompletedCount: 5,
      totalShields: 100,
      totalFocusSeconds: 100 * 3600,
      streak: 30,
      level: 10,
    };
    const shieldSession = { ...everything, session: { ...everything.session, deflections: 5, hour: 12 } };
    const nightSession = { ...everything, session: { ...everything.session, hour: 23 } };
    const met = new Set([
      ...achievementsMet(everything),
      ...achievementsMet(shieldSession),
      ...achievementsMet(nightSession),
    ]);
    expect(ACHIEVEMENTS_CATALOG.map((a) => a.id).filter((id) => !met.has(id))).toEqual([]);
  });
});
