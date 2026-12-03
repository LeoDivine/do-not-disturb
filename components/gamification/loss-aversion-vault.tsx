"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useTheme } from "../../context/theme-context";
import { useTimer } from "../../context/timer-context";
import { useSync } from "../../context/sync-context";
import {
  GAMIFICATION_UPDATED_EVENT,
  getStakeVaultState,
  getStoredGamification,
  setSessionStake,
  STAKE_VAULT_UPDATED_EVENT,
} from "../../lib/gamification/gamification-store";
import { StakeVaultState } from "../../lib/gamification/types";
import { getSessionStats } from "../../lib/sessions/session-store";
import { LeaderboardResponse } from "../../lib/leaderboard/types";
import {
  consumeInviteParamsFromUrl,
  getStoredIncomingChallenge,
  IncomingChallenge,
  INVITE_UPDATED_EVENT,
  setStoredIncomingChallenge,
} from "../../lib/gamification/invite-utils";

interface ChallengeSummary {
  id: string;
  challengerName: string;
  betXp: number;
  status: "pending" | "accepted" | "won" | "lost";
  accepterName?: string;
}

const STAKE_OPTIONS = [25, 50, 100];

export default function LossAversionVault() {
  const { isDark } = useTheme();
  const { isRunning, mode, activeColor } = useTimer();
  const { user, openSyncModal } = useSync();
  const [totalXp, setTotalXp] = useState(0);
  const [vault, setVault] = useState<StakeVaultState>({
    activeStakeXp: 0,
    totalStakeWon: 0,
    totalStakeLost: 0,
    lastOutcome: null,
  });
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);
  const [incomingChallenge, setIncomingChallenge] = useState<IncomingChallenge | null>(null);
  const [sentChallenges, setSentChallenges] = useState<ChallengeSummary[]>([]);
  const [copiedChallenge, setCopiedChallenge] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setTotalXp(getStoredGamification().totalXp);
      setVault(getStakeVaultState());
    };
    refresh();
    window.addEventListener(GAMIFICATION_UPDATED_EVENT as any, refresh);
    window.addEventListener(STAKE_VAULT_UPDATED_EVENT as any, refresh);
    return () => {
      window.removeEventListener(GAMIFICATION_UPDATED_EVENT as any, refresh);
      window.removeEventListener(STAKE_VAULT_UPDATED_EVENT as any, refresh);
    };
  }, []);

  // Load incoming challenge via shared invite utils
  useEffect(() => {
    const syncChallenge = () => {
      setIncomingChallenge(getStoredIncomingChallenge());
    };

    syncChallenge();
    consumeInviteParamsFromUrl();

    window.addEventListener(INVITE_UPDATED_EVENT, syncChallenge);
    return () => window.removeEventListener(INVITE_UPDATED_EVENT, syncChallenge);
  }, []);

  // Fetch live community rank + sent challenges
  useEffect(() => {
    let active = true;
    const fetchRankAndChallenges = async () => {
      try {
        const g = getStoredGamification();
        const s = getSessionStats();
        const params = new URLSearchParams({
          metric: "xp",
          timeframe: "all_time",
          guestXp: String(g.totalXp),
          guestLevel: String(g.level),
          guestHours: String(parseFloat(s.totalFocusHours) || 0),
          guestStreak: String(s.currentStreak),
          guestShields: String(g.totalShieldsRepelled),
        });
        const [lbRes, chRes] = await Promise.all([
          fetch(`/api/leaderboard?${params.toString()}`),
          fetch("/api/challenges"),
        ]);

        if (lbRes.ok) {
          const lbJson = await lbRes.json();
          if (active && lbJson?.success && lbJson.data) {
            setLeaderboard(lbJson.data);
          }
        }
        if (chRes.ok) {
          const chJson = await chRes.json();
          if (active && chJson?.success && Array.isArray(chJson.challenges)) {
            setSentChallenges(chJson.challenges.slice(0, 2));
          }
        }
      } catch {}
    };
    fetchRankAndChallenges();
    const interval = user
      ? window.setInterval(() => {
          if (document.visibilityState === "visible") {
            fetch("/api/challenges")
              .then((r) => (r.ok ? r.json() : null))
              .then((chJson) => {
                if (active && chJson?.success && Array.isArray(chJson.challenges)) {
                  setSentChallenges(chJson.challenges.slice(0, 2));
                }
              })
              .catch(() => {});
          }
        }, 30000)
      : undefined;
    return () => {
      active = false;
      if (interval) window.clearInterval(interval);
    };
  }, [totalXp, user]);

  const handleToggleStake = (amount: number) => {
    if (isRunning && mode === "focus") return;
    if (vault.activeStakeXp === amount) {
      setSessionStake(0);
    } else {
      setSessionStake(amount);
    }
  };

  const handleAcceptChallenge = async () => {
    if (!incomingChallenge) return;
    if (!user) {
      openSyncModal();
      return;
    }
    try {
      const res = await fetch("/api/challenges", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: incomingChallenge.id,
          action: "accept",
        }),
      });
      if (!res.ok) return;

      setSessionStake(incomingChallenge.amount, true);
      localStorage.setItem("dnd_active_challenge_id", incomingChallenge.id);
      setIncomingChallenge(null);
      setStoredIncomingChallenge(null);
    } catch {}
  };

  const handleChallengeFriend = async () => {
    if (!user) {
      openSyncModal();
      return;
    }
    const bet = vault.activeStakeXp > 0 ? vault.activeStakeXp : 50;
    if (vault.activeStakeXp === 0 && totalXp >= bet && !(isRunning && mode === "focus")) {
      setSessionStake(bet);
    }
    const senderName = user.name || leaderboard?.currentUser?.name || "A friend";
    let challengeId = "";

    try {
      const res = await fetch("/api/challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ betXp: bet, challengerName: senderName }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.success && json.challenge?.id) {
          challengeId = json.challenge.id;
          setSentChallenges((prev) => [json.challenge, ...prev].slice(0, 2));
        }
      }
    } catch {}

    const params = new URLSearchParams({
      challenge: String(bet),
      from: senderName,
    });
    if (challengeId) params.set("challengeId", challengeId);

    const url = `${window.location.origin}/?${params.toString()}`;
    const shareText = `${senderName} challenged you to a ${bet} XP Focus Session on Do Not Disturb!`;
    const copyText = `${senderName} challenged you to a ${bet} XP Focus Session on Do Not Disturb! Accept here: ${url}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Do Not Disturb — Focus Challenge", text: shareText, url });
      } else {
        await navigator.clipboard.writeText(copyText);
        setCopiedChallenge(true);
        setTimeout(() => setCopiedChallenge(false), 2200);
      }
    } catch {}
  };

  const rank = leaderboard?.currentUser?.rank;
  const totalParticipants = leaderboard?.totalParticipants;
  const userAbove = leaderboard?.userAbove;

  return (
    <div
      id="loss-aversion-vault"
      className={`p-4 sm:p-5 rounded-2xl border transition-colors flex flex-col justify-between ${
        isDark
          ? "bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
          : "bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
      }`}
    >
      {incomingChallenge && (
        <div
          className={`mb-3 p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
            isDark
              ? "bg-[#0b0f17] border-emerald-500/30 text-emerald-300"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-emerald-500/20 flex items-center justify-center font-bold text-[10px]">
              {incomingChallenge.from.slice(0, 2).toUpperCase()}
            </span>
            <span>
              <strong>{incomingChallenge.from}</strong> challenged you to{" "}
              <strong>{incomingChallenge.amount} XP</strong>!
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleAcceptChallenge}
              className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
              style={{
                backgroundColor: activeColor,
                color: isDark && mode === "focus" ? "#00201d" : "#ffffff",
              }}
            >
              Accept
            </button>
            <button
              type="button"
              onClick={() => {
                setIncomingChallenge(null);
                setStoredIncomingChallenge(null);
              }}
              className="px-2 py-1 rounded-lg opacity-60 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Header with Rank Pill & Win/Loss Badges */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: activeColor }}>
              Focus Challenge
            </span>
            {rank && totalParticipants && (
              <Link
                href="/leaderboard"
                className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold transition-colors ${
                  isDark ? "bg-[#17202c] text-slate-200 hover:bg-[#1e293b]" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                Rank #{rank} / {totalParticipants}
              </Link>
            )}
          </div>
          <p className={`text-[11px] mt-1 ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}>
            {userAbove
              ? `Finish a session to gain XP and close the ${userAbove.diffDisplay} gap on ${userAbove.entry.name}!`
              : "Put XP on the line: finish your session to double it, or lose it if you quit early."}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
              isDark ? "bg-emerald-500/10 text-emerald-400" : "bg-emerald-50 text-emerald-700"
            }`}
          >
            +{vault.totalStakeWon} Won
          </span>
          <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
              isDark ? "bg-rose-500/10 text-rose-400" : "bg-rose-50 text-rose-700"
            }`}
          >
            -{vault.totalStakeLost} Lost
          </span>
        </div>
      </div>

      {/* Sent Challenges Feed (when signed in) */}
      {sentChallenges.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {sentChallenges.map((c) => (
            <span
              key={c.id}
              className={`text-[10px] px-2.5 py-1 rounded-lg border ${
                isDark ? "bg-[#0b0f17] border-[#1d2634] text-slate-300" : "bg-slate-50 border-slate-200 text-slate-700"
              }`}
            >
              {c.betXp} XP{c.accepterName ? ` vs ${c.accepterName}` : ""}:{" "}
              <strong
                className={
                  c.status === "won"
                    ? "text-emerald-400"
                    : c.status === "lost"
                    ? "text-rose-400"
                    : "text-amber-400"
                }
              >
                {c.status === "won"
                  ? "Completed"
                  : c.status === "lost"
                  ? "Quit Early"
                  : c.status === "accepted"
                  ? "In Progress"
                  : "Waiting"}
              </strong>
            </span>
          ))}
        </div>
      )}

      {/* Bet Pills & Social Invite Action */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {STAKE_OPTIONS.map((amt) => {
          const selected = vault.activeStakeXp === amt;
          const disabled = totalXp < amt || (isRunning && mode === "focus");
          return (
            <button
              key={amt}
              type="button"
              disabled={disabled}
              onClick={() => handleToggleStake(amt)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                selected
                  ? "shadow-sm"
                  : isDark
                  ? "bg-[#0b0f17] border-[#1d2634] text-slate-300 hover:border-slate-500"
                  : "bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-400"
              }`}
              style={
                selected
                  ? {
                      backgroundColor: activeColor,
                      borderColor: activeColor,
                      color: isDark && mode === "focus" ? "#00201d" : "#ffffff",
                    }
                  : undefined
              }
            >
              {selected ? `${amt} XP Locked` : `Bet ${amt} XP`}
            </button>
          );
        })}

        <button
          type="button"
          onClick={handleChallengeFriend}
          className="ml-auto px-3 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer transition-opacity hover:opacity-90 flex items-center gap-1.5"
          style={{
            backgroundColor: activeColor,
            color: isDark && mode === "focus" ? "#00201d" : "#ffffff",
          }}
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="8.5" cy="7" r="4" />
            <line x1="20" y1="8" x2="20" y2="14" />
            <line x1="23" y1="11" x2="17" y2="11" />
          </svg>
          <span>
            {!user
              ? "Sign in to Challenge"
              : copiedChallenge
              ? "Link Copied!"
              : "Challenge Friend"}
          </span>
        </button>
      </div>
    </div>
  );
}
