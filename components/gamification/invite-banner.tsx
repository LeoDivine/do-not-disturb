"use client";

import React, { useEffect, useRef, useState } from "react";
import { useTheme } from "../../context/theme-context";
import { useTimer } from "../../context/timer-context";
import { useSync } from "../../context/sync-context";
import { setSessionStake } from "../../lib/gamification/gamification-store";
import { useCloseOnEscape } from "../../lib/overlays/use-close-on-escape";
import {
  consumeInviteParamsFromUrl,
  getStoredIncomingChallenge,
  getStoredInvitedRival,
  IncomingChallenge,
  INVITE_UPDATED_EVENT,
  InvitedRival,
  setStoredIncomingChallenge,
} from "../../lib/gamification/invite-utils";

const RACE_BANNER_DISMISSED_KEY = "dnd_race_banner_dismissed";

export default function InviteBanner() {
  const { isDark } = useTheme();
  const { mode, isRunning, setMode, startTimer, activeColor } = useTimer();
  const { user, openSyncModal } = useSync();

  const [invitedRival, setInvitedRival] = useState<InvitedRival | null>(null);
  const [incomingChallenge, setIncomingChallenge] = useState<IncomingChallenge | null>(null);
  const [raceDismissed, setRaceDismissed] = useState(false);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [isAccepting, setIsAccepting] = useState(false);
  const pendingFocusStartRef = useRef(false);

  useEffect(() => {
    const syncFromStorage = () => {
      setInvitedRival(getStoredInvitedRival());
      setIncomingChallenge(getStoredIncomingChallenge());
      try {
        setRaceDismissed(sessionStorage.getItem(RACE_BANNER_DISMISSED_KEY) === "1");
      } catch {}
    };

    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.get("raceName")) {
        try {
          sessionStorage.removeItem(RACE_BANNER_DISMISSED_KEY);
        } catch {}
      }
    }

    syncFromStorage();
    consumeInviteParamsFromUrl();

    window.addEventListener(INVITE_UPDATED_EVENT, syncFromStorage);
    return () => window.removeEventListener(INVITE_UPDATED_EVENT, syncFromStorage);
  }, []);

  useEffect(() => {
    if (pendingFocusStartRef.current && mode === "focus") {
      pendingFocusStartRef.current = false;
      if (!isRunning) {
        startTimer();
      }
    }
  }, [mode, isRunning, startTimer]);

  const startFocusSession = () => {
    if (mode !== "focus") {
      pendingFocusStartRef.current = true;
      setMode("focus");
    } else if (!isRunning) {
      startTimer();
    }
  };

  const handleDismissRace = () => {
    setRaceDismissed(true);
    try {
      sessionStorage.setItem(RACE_BANNER_DISMISSED_KEY, "1");
    } catch {}
  };

  const handleDismissAll = () => {
    setChallengeError(null);
    if (incomingChallenge) {
      setStoredIncomingChallenge(null);
    }
    if (invitedRival && !raceDismissed) {
      handleDismissRace();
    }
  };

  const showRace = Boolean(invitedRival && !raceDismissed);
  const showChallenge = Boolean(incomingChallenge);
  const isOpen = showRace || showChallenge;

  useCloseOnEscape(isOpen, handleDismissAll);

  const handleAcceptChallenge = async () => {
    if (!incomingChallenge || isAccepting) return;
    if (!user) {
      openSyncModal();
      return;
    }

    setChallengeError(null);
    setIsAccepting(true);
    try {
      const res = await fetch("/api/challenges", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: incomingChallenge.id,
          action: "accept",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChallengeError(json?.error || "Unable to accept challenge.");
        setIsAccepting(false);
        return;
      }

      setSessionStake(incomingChallenge.amount, true);
      try {
        localStorage.setItem("dnd_active_challenge_id", incomingChallenge.id);
      } catch {}
      setStoredIncomingChallenge(null);
      startFocusSession();
    } catch {
      setChallengeError("Network error while accepting challenge.");
    } finally {
      setIsAccepting(false);
    }
  };

  const handleStartRace = () => {
    handleDismissRace();
    startFocusSession();
  };

  const handleScrollToRace = () => {
    handleDismissRace();
    const el = document.getElementById("accountability-ghost");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={showChallenge ? "Focus Challenge Invite" : "Friend Focus Race Invite"}
      onClick={handleDismissAll}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/75 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-md rounded-2xl border p-5 sm:p-6 shadow-2xl flex flex-col gap-5 transition-colors ${
          isDark
            ? "bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
            : "bg-white border-[#e2e8f0] text-[#0f172a]"
        }`}
      >
        <button
          type="button"
          onClick={handleDismissAll}
          aria-label="Close invite modal"
          className={`absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
            isDark
              ? "text-[#7e8c9f] hover:text-white hover:bg-[#17202c]"
              : "text-[#64748b] hover:text-[#0f172a] hover:bg-slate-100"
          }`}
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {showChallenge && incomingChallenge && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 pr-8">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/20 text-emerald-500 flex items-center justify-center font-bold text-sm shrink-0">
                {incomingChallenge.from.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-500">
                  Focus Challenge
                </div>
                <h2 className="text-base sm:text-lg font-semibold leading-snug">
                  You&apos;ve been challenged!
                </h2>
              </div>
            </div>

            <p className={`text-sm leading-relaxed ${isDark ? "text-[#cbd5e1]" : "text-slate-600"}`}>
              <strong className={isDark ? "text-white" : "text-slate-900"}>
                {incomingChallenge.from}
              </strong>{" "}
              challenged you to stake{" "}
              <strong className="text-emerald-500">{incomingChallenge.amount} XP</strong> on your
              next focus session. Complete the session to win the stake!
            </p>

            {challengeError && (
              <p className="text-xs text-rose-500 font-medium">{challengeError}</p>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={isAccepting}
                onClick={handleAcceptChallenge}
                className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition-transform active:scale-95 text-center disabled:opacity-60"
                style={{
                  backgroundColor: activeColor,
                  color: isDark && mode === "focus" ? "#00201d" : "#ffffff",
                }}
              >
                {!user
                  ? "Sign in to Accept"
                  : isAccepting
                  ? "Accepting..."
                  : "Accept & Start Focus"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setChallengeError(null);
                  setStoredIncomingChallenge(null);
                }}
                className={`px-4 py-2.5 rounded-xl text-sm font-medium border cursor-pointer text-center ${
                  isDark
                    ? "border-[#1d2634] text-[#94a3b8] hover:text-white hover:bg-[#17202c]"
                    : "border-slate-200 text-slate-600 hover:text-slate-950 hover:bg-slate-50"
                }`}
              >
                Decline
              </button>
            </div>
          </div>
        )}

        {showRace && invitedRival && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 pr-8">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center font-bold text-sm shrink-0"
                style={{ backgroundColor: `${activeColor}22`, color: activeColor }}
              >
                {invitedRival.name.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: activeColor }}
                >
                  Friend Focus Race
                </div>
                <h2 className="text-base sm:text-lg font-semibold leading-snug">
                  Join the focus race!
                </h2>
              </div>
            </div>

            <p className={`text-sm leading-relaxed ${isDark ? "text-[#cbd5e1]" : "text-slate-600"}`}>
              <strong className={isDark ? "text-white" : "text-slate-900"}>
                {invitedRival.name}
              </strong>{" "}
              invited you to race to{" "}
              <strong style={{ color: activeColor }}>{invitedRival.mins}m</strong> of deep focus on
              Do Not Disturb.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleStartRace}
                className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition-transform active:scale-95 text-center"
                style={{
                  backgroundColor: activeColor,
                  color: isDark && mode === "focus" ? "#00201d" : "#ffffff",
                }}
              >
                Start Focus &amp; Race
              </button>
              <button
                type="button"
                onClick={handleScrollToRace}
                className={`px-4 py-2.5 rounded-xl text-sm font-semibold border cursor-pointer text-center ${
                  isDark
                    ? "border-[#1d2634] text-[#cbd5e1] hover:text-white hover:bg-[#17202c]"
                    : "border-slate-200 text-slate-700 hover:text-slate-950 hover:bg-slate-50"
                }`}
              >
                View Race
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
