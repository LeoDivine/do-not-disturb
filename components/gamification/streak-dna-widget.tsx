"use client";

import React from "react";
import { useTheme } from "../../context/theme-context";
import { useTimer } from "../../context/timer-context";
import { DayFocusStat } from "../../lib/sessions/session-store";

interface StreakDnaWidgetProps {
  currentStreak: number;
  longestStreak: number;
  daysThisWeek: DayFocusStat[];
}

export default function StreakDnaWidget({
  currentStreak,
  longestStreak,
  daysThisWeek,
}: StreakDnaWidgetProps) {
  const { isDark } = useTheme();
  const { activeColor } = useTimer();

  const isDegraded = currentStreak === 0 && longestStreak > 0;
  const vitality = Math.min(1, Math.max(0.2, currentStreak / Math.max(7, longestStreak || 7)));

  // Build 10 base pairs representing recent focus rhythm
  const rungs = Array.from({ length: 10 }, (_, idx) => {
    const dayStat = daysThisWeek[idx % Math.max(1, daysThisWeek.length)];
    const active = idx < Math.max(1, currentStreak) || (dayStat && dayStat.hours > 0);
    const broken = isDegraded && idx >= 4;
    const x = 22 + idx * 24;
    const wave = Math.sin(idx * 0.85) * 16;
    const y1 = 36 + wave;
    const y2 = 36 - wave;
    return { x, y1, y2, active, broken, idx };
  });

  return (
    <div
      className={`p-5 sm:p-6 rounded-2xl border transition-colors ${
        isDark
          ? "bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
          : "bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
      }`}
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <span
            className={`text-[10px] font-bold uppercase tracking-wider ${
              isDark ? "text-[#7e8c9f]" : "text-[#64748b]"
            }`}
          >
            YOUR FOCUS STREAK
          </span>
          <h2 className={`text-base font-bold tracking-tight mt-0.5 ${isDark ? "text-white" : "text-[#0f172a]"}`}>
            Daily Habit Chain
          </h2>
          <p className={`text-xs mt-1 ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}>
            {isDegraded
              ? "You missed a day—complete one focus session today to repair your chain."
              : currentStreak > 0
              ? `You've stayed consistent for ${currentStreak} ${currentStreak === 1 ? "day" : "days"} in a row (${Math.round(vitality * 100)}% strength).`
              : "Complete your first focus session today to start growing your habit chain."}
          </p>
        </div>
        <div className="text-right shrink-0">
          <div className="text-2xl font-bold tabular-nums" style={{ color: isDegraded ? "#fb923c" : activeColor }}>
            {currentStreak}d
          </div>
          <div className={`text-[10px] uppercase tracking-wider ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}>
            Best: {longestStreak}d
          </div>
        </div>
      </div>

      {/* Generative SVG DNA Helix */}
      <div
        className={`w-full rounded-xl border p-3 flex items-center justify-center overflow-hidden ${
          isDark ? "bg-[#0b0f17] border-[#1d2634]" : "bg-[#f8fafc] border-[#e2e8f0]"
        }`}
      >
        <svg viewBox="0 0 260 72" className="w-full max-w-[460px] h-20">
          {rungs.map((r) => (
            <g key={r.idx}>
              <line
                x1={r.x}
                y1={r.y1}
                x2={r.x}
                y2={r.y2}
                stroke={r.broken ? "#fb923c" : r.active ? activeColor : isDark ? "#283548" : "#cbd5e1"}
                strokeWidth={r.active && !r.broken ? "2" : "1.2"}
                strokeDasharray={r.broken ? "2 3" : undefined}
                opacity={r.broken ? 0.45 : r.active ? 0.9 : 0.35}
              />
              <circle
                cx={r.x}
                cy={r.y1}
                r={r.active && !r.broken ? 3.5 : 2.2}
                fill={r.broken ? "#fb923c" : r.active ? activeColor : isDark ? "#334155" : "#94a3b8"}
                opacity={r.broken ? 0.5 : 1}
              />
              <circle
                cx={r.x}
                cy={r.y2}
                r={r.active && !r.broken ? 3.5 : 2.2}
                fill={r.broken ? "#fb923c" : r.active ? activeColor : isDark ? "#334155" : "#94a3b8"}
                opacity={r.broken ? 0.5 : 1}
              />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}
