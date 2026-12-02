"use client";

import React, { useEffect, useState } from "react";
import { useTheme } from "../../context/theme-context";
import { useTimer } from "../../context/timer-context";
import { extensionClient } from "../../lib/blocking/extension-client";
import {
  CognitiveLoadStatus,
  FlowStateStatus,
} from "../../lib/blocking/extension-protocol";
import { getSoundSynth } from "../../lib/sound/sound-synth";

export default function FocusTelemetryStrip() {
  const { isDark } = useTheme();
  const { mode, activeColor } = useTimer();
  const [cog, setCog] = useState<CognitiveLoadStatus | null>(null);
  const [flow, setFlow] = useState<FlowStateStatus | null>(null);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const status = await extensionClient.checkStatus();
        if (!active || !status) return;
        if (status.cognitiveLoad) setCog(status.cognitiveLoad);
        if (status.flowState) {
          setFlow(status.flowState);
          if (status.flowState.state === "deep_flow" && mode === "focus") {
            getSoundSynth().setFocusStateProfile("flow");
          }
        }
      } catch {}
    };

    poll();
    const id = setInterval(poll, 10000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [mode]);

  if (!cog && !flow) return null;

  const loadColor =
    cog?.level === "overload"
      ? "#f97316"
      : cog?.level === "elevated"
      ? "#eab308"
      : activeColor;

  const flowLabel =
    flow?.state === "deep_flow"
      ? "In the Zone (Shield On)"
      : flow?.state === "focused"
      ? "Steady Focus"
      : flow?.state === "distracted"
      ? "Getting Distracted"
      : "Taking a Breather";

  const loadLabel =
    cog?.level === "overload"
      ? "Overloaded"
      : cog?.level === "elevated"
      ? "Getting Busy"
      : "Calm & Clear";

  return (
    <div
      className={`px-4 py-3 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs transition-colors ${
        isDark
          ? "bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
          : "bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
      }`}
    >
      {cog && (
        <div className="flex items-center gap-2.5">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: loadColor }}
          />
          <div>
            <span className="font-semibold">Mental Space: </span>
            <span className="font-semibold" style={{ color: loadColor }}>
              {loadLabel}
            </span>
            <span className={`ml-2 text-[11px] ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}>
              ({cog.tabCount} open tabs • {cog.switchesLast5Min} switches recently)
            </span>
          </div>
        </div>
      )}

      {flow && (
        <div className="flex items-center gap-2">
          <span className={`text-[11px] font-semibold ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}>
            Current Pace:
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
              flow.state === "deep_flow"
                ? "bg-emerald-500/15 text-emerald-400"
                : flow.state === "distracted"
                ? "bg-amber-500/15 text-amber-400"
                : isDark
                ? "bg-[#17202c] text-slate-300"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            {flowLabel}
          </span>
        </div>
      )}
    </div>
  );
}
