"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useTheme } from "../../context/theme-context";
import { useTimer } from "../../context/timer-context";
import { useSync } from "../../context/sync-context";
import {
  BestFocusDayGhost,
  getBestFocusDay,
  getSessionStats,
  SESSIONS_UPDATED_EVENT,
} from "../../lib/sessions/session-store";
import { getStoredGamification } from "../../lib/gamification/gamification-store";
import { LeaderboardResponse } from "../../lib/leaderboard/types";

interface InvitedRival {
  id: string;
  name: string;
  mins: number;
}

function UserAvatarChip({
  name,
  avatarUrl,
  accentColor,
  isDark,
}: {
  name: string;
  avatarUrl?: string | null;
  accentColor: string;
  isDark: boolean;
}) {
  const [imgError, setImgError] = React.useState(false);

  React.useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  const initials = name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  if (avatarUrl && !imgError) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-8 h-8 rounded-full object-cover border-2 shrink-0"
        style={{ borderColor: accentColor }}
      />
    );
  }

  return (
    <div
      className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold border-2 shrink-0 ${
        isDark ? "bg-[#17202c] text-white" : "bg-slate-100 text-slate-800"
      }`}
      style={{ borderColor: accentColor }}
    >
      {initials || "U"}
    </div>
  );
}

export default function AccountabilityGhost() {
  const { isDark } = useTheme();
  const { mode, isRunning, secondsLeft, totalSeconds, activeColor } = useTimer();
  const { user, openSyncModal } = useSync();
  const [ghost, setGhost] = useState<BestFocusDayGhost | null>(null);
  const [raceMode, setRaceMode] = useState<"personal" | "community">("community");
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);
  const [invitedRival, setInvitedRival] = useState<InvitedRival | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  useEffect(() => {
    const refresh = () => setGhost(getBestFocusDay());
    refresh();
    window.addEventListener(SESSIONS_UPDATED_EVENT as any, refresh);
    return () => window.removeEventListener(SESSIONS_UPDATED_EVENT as any, refresh);
  }, []);

  // Read & clean ?rivalId=...&raceName=...&raceMins=... deep-link
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const raceName = url.searchParams.get("raceName");
    const rivalId = url.searchParams.get("rivalId") || "";
    const raceMins = Number(url.searchParams.get("raceMins"));

    if (raceName) {
      const rivalObj: InvitedRival = {
        id: rivalId,
        name: raceName,
        mins: Math.max(25, raceMins || 25),
      };
      setInvitedRival(rivalObj);
      setRaceMode("community");
      try {
        sessionStorage.setItem("dnd_invited_rival", JSON.stringify(rivalObj));
      } catch {}

      url.searchParams.delete("rivalId");
      url.searchParams.delete("raceName");
      url.searchParams.delete("raceMins");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    } else {
      try {
        const cached = sessionStorage.getItem("dnd_invited_rival");
        if (cached) setInvitedRival(JSON.parse(cached));
      } catch {}
    }
  }, []);

  useEffect(() => {
    let active = true;
    const fetchRival = async () => {
      try {
        const g = getStoredGamification();
        const s = getSessionStats();
        const params = new URLSearchParams({
          metric: "hours",
          timeframe: "this_week",
          guestXp: String(g.totalXp),
          guestLevel: String(g.level),
          guestHours: String(parseFloat(s.weeklyFocusHours) || 0),
          guestStreak: String(s.currentStreak),
          guestShields: String(g.totalShieldsRepelled),
        });
        const res = await fetch(`/api/leaderboard?${params.toString()}`);
        if (!res.ok) return;
        const json = await res.json();
        if (active && json?.success && json.data) {
          setLeaderboard(json.data);
        }
      } catch {}
    };
    fetchRival();
    return () => {
      active = false;
    };
  }, []);

  if (!ghost && !leaderboard?.userAbove && !invitedRival) return null;

  const liveElapsedMins =
    mode === "focus" && isRunning
      ? Math.floor(Math.max(0, totalSeconds - secondsLeft) / 60)
      : 0;

  const matchedInvitedEntry = invitedRival?.id
    ? leaderboard?.topEntries?.find((e) => e.id === invitedRival.id) || null
    : null;

  const boardRival = leaderboard?.userAbove?.entry || leaderboard?.firstPlace || null;
  const activeRivalName = invitedRival
    ? matchedInvitedEntry?.name || invitedRival.name
    : boardRival?.name || "Rival";
  const activeRivalAvatar = invitedRival
    ? matchedInvitedEntry?.avatarUrl || null
    : boardRival?.avatarUrl || null;
  const activeRivalRank = invitedRival
    ? matchedInvitedEntry?.rank || null
    : boardRival?.rank || null;

  const currentUser = leaderboard?.currentUser || null;

  const currentTotalMins = (ghost?.todayMinutes || 0) + liveElapsedMins;
  const targetMins = Math.max(1, ghost?.totalMinutes || 25);
  const personalPct = Math.min(100, Math.round((currentTotalMins / targetMins) * 100));
  const isAheadPersonal = currentTotalMins >= targetMins;

  const myWeeklyMins = Math.round((currentUser?.focusHours || 0) * 60) + liveElapsedMins;
  const rivalWeeklyMins = invitedRival
    ? Math.max(25, matchedInvitedEntry ? Math.round(matchedInvitedEntry.focusHours * 60) : invitedRival.mins)
    : Math.max(25, Math.round((boardRival?.focusHours || 0) * 60));
  const rivalPct = Math.min(100, Math.round((myWeeklyMins / rivalWeeklyMins) * 100));
  const isAheadRival = myWeeklyMins >= rivalWeeklyMins;

  const hasCommunityRival = Boolean(invitedRival || boardRival);
  const showingCommunity = raceMode === "community" && hasCommunityRival;
  const displayPct = showingCommunity ? rivalPct : personalPct;
  const displayAhead = showingCommunity ? isAheadRival : isAheadPersonal;

  const handleShareRace = async () => {
    if (!user) {
      openSyncModal();
      return;
    }
    const senderName = user.name || currentUser?.name || "A friend";
    const mins = Math.max(25, myWeeklyMins || targetMins);
    const params = new URLSearchParams({
      rivalId: user.id || currentUser?.id || "",
      raceName: senderName,
      raceMins: String(mins),
    });
    const shareUrl = `${window.location.origin}/?${params.toString()}`;
    const text = `${senderName} is racing to hit ${mins}m of deep focus on Do Not Disturb. Join the race: ${shareUrl}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Do Not Disturb — Live Focus Race", text, url: shareUrl });
      } else {
        await navigator.clipboard.writeText(text);
        setCopiedInvite(true);
        setTimeout(() => setCopiedInvite(false), 2200);
      }
    } catch {}
  };

  return (
    <div
      className={`p-4 sm:p-5 rounded-2xl border transition-colors ${
        isDark
          ? "bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
          : "bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
      }`}
    >
      {/* Top Header + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
        <div className="flex items-center gap-2">
          <span
            className="w-2 h-2 rounded-full animate-pulse"
            style={{ backgroundColor: displayAhead ? "#22c55e" : activeColor }}
          />
          <span className="text-xs font-bold uppercase tracking-wider" style={{ color: activeColor }}>
            {showingCommunity ? (invitedRival ? "Friend Focus Race" : "Live Focus Race") : "Beat Your Best Day"}
          </span>
          {invitedRival && showingCommunity && (
            <button
              type="button"
              onClick={() => {
                setInvitedRival(null);
                try {
                  sessionStorage.removeItem("dnd_invited_rival");
                } catch {}
              }}
              className="text-[10px] opacity-60 hover:opacity-100 underline cursor-pointer"
            >
              Reset rival
            </button>
          )}
        </div>

        {hasCommunityRival && (
          <div
            className={`inline-flex rounded-xl p-0.5 text-[11px] font-semibold border ${
              isDark ? "bg-[#0b0f17] border-[#1d2634]" : "bg-slate-100 border-slate-200"
            }`}
          >
            <button
              type="button"
              onClick={() => setRaceMode("community")}
              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                raceMode === "community"
                  ? isDark
                    ? "bg-[#1c2432] text-white shadow-xs"
                    : "bg-white text-slate-900 shadow-xs"
                  : "opacity-60 hover:opacity-100"
              }`}
            >
              Rival
            </button>
            <button
              type="button"
              onClick={() => setRaceMode("personal")}
              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                raceMode === "personal"
                  ? isDark
                    ? "bg-[#1c2432] text-white shadow-xs"
                    : "bg-white text-slate-900 shadow-xs"
                  : "opacity-60 hover:opacity-100"
              }`}
            >
              My Best
            </button>
          </div>
        )}
      </div>

      {/* Head-to-Head Social Matchup Bar */}
      <div
        className={`p-3 rounded-xl border mb-3 flex items-center justify-between gap-3 ${
          isDark ? "bg-[#0b0f17] border-[#1d2634]" : "bg-slate-50 border-slate-200"
        }`}
      >
        {/* Current User */}
        <div className="flex items-center gap-2.5 min-w-0">
          <UserAvatarChip
            name={currentUser?.name || "You"}
            avatarUrl={currentUser?.avatarUrl}
            accentColor={activeColor}
            isDark={isDark}
          />
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">
              {currentUser?.name || "You"}
            </div>
            <div className={`text-[10px] ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}>
              {showingCommunity ? `${myWeeklyMins}m this wk` : `${currentTotalMins}m today`}
            </div>
          </div>
        </div>

        {/* VS Pill */}
        <div
          className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-widest uppercase shrink-0 ${
            isDark ? "bg-[#17202c] text-slate-300" : "bg-white border border-slate-200 text-slate-600"
          }`}
        >
          VS
        </div>

        {/* Opponent */}
        <div className="flex items-center gap-2.5 min-w-0 text-right">
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">
              {showingCommunity ? activeRivalName : `Best (${ghost?.dateLabel || "Goal"})`}
            </div>
            <div className={`text-[10px] ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}>
              {showingCommunity
                ? `${activeRivalRank ? `#${activeRivalRank} • ` : ""}${rivalWeeklyMins}m`
                : `${targetMins}m record`}
            </div>
          </div>
          <UserAvatarChip
            name={showingCommunity ? activeRivalName : "Best"}
            avatarUrl={showingCommunity ? activeRivalAvatar : null}
            accentColor={displayAhead ? "#22c55e" : "#94a3b8"}
            isDark={isDark}
          />
        </div>
      </div>

      {/* Race Progress Track */}
      <div className="relative mb-2.5">
        <div className={`w-full h-2.5 rounded-full overflow-hidden ${isDark ? "bg-[#17202c]" : "bg-slate-200"}`}>
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${displayPct}%`,
              backgroundColor: displayAhead ? "#22c55e" : activeColor,
            }}
          />
        </div>
      </div>

      {/* Social Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-[11px] ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}>
          {showingCommunity ? (
            displayAhead ? (
              `You've caught ${activeRivalName}!`
            ) : (
              `${rivalWeeklyMins - myWeeklyMins}m left to overtake ${activeRivalName}`
            )
          ) : displayAhead ? (
            "New personal record reached!"
          ) : (
            `${targetMins - currentTotalMins}m to beat your best day`
          )}
        </p>

        <div className="flex items-center gap-2 ml-auto">
          <Link
            href="/leaderboard"
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg transition-colors ${
              isDark ? "bg-[#17202c] text-slate-300 hover:text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            Standings →
          </Link>
          <button
            type="button"
            onClick={handleShareRace}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg cursor-pointer transition-opacity hover:opacity-90 flex items-center gap-1"
            style={{
              backgroundColor: activeColor,
              color: isDark && mode === "focus" ? "#00201d" : "#ffffff",
            }}
          >
            <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
            </svg>
            <span>{!user ? "Sign in to Invite" : copiedInvite ? "Copied!" : "Invite"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
