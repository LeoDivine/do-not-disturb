"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import Link from "next/link";
import { useTheme } from "../context/theme-context";
import { useTimer } from "../context/timer-context";
import {
	getRecentDeflections,
	getTotalDeflections,
	DEFLECTIONS_UPDATED_EVENT,
} from "../lib/blocking/blocklist-store";
import {
	getSessionStats,
	SESSIONS_UPDATED_EVENT,
	SessionStats,
	EMPTY_SESSION_STATS,
} from "../lib/sessions/session-store";
import {
	getSoundSynth,
	AcousticPreset,
	ACOUSTIC_PRESETS,
	isPresetUnlocked,
} from "../lib/sound/sound-synth";
import { getStoredGamification } from "../lib/gamification/gamification-store";
import ZenGardenWidget from "../components/gamification/zen-garden-widget";
import HolidayVisualizer from "../components/gamification/holiday-visualizer";
import AccountabilityGhost from "../components/gamification/accountability-ghost";
import LossAversionVault from "../components/gamification/loss-aversion-vault";
import InviteBanner from "../components/gamification/invite-banner";
import FocusTelemetryStrip from "../components/cognitive/focus-telemetry-strip";
import ThemeSelectorPopover from "../components/gamification/theme-selector-popover";
import { ThemeIcon } from "../components/gamification/theme-icons";
import {
	HolidayId,
	HOLIDAY_THEMES,
} from "../components/gamification/holiday-themes";
import {
	SpotifyStoredPreference,
	DEFAULT_SPOTIFY_PREFS,
	getStoredSpotifyPreferences,
	saveStoredSpotifyPreferences,
	subscribeToSpotifyPreferences,
} from "../lib/spotify/spotify-store";
import {
	setCurrentPlayingTrack,
	subscribeToCurrentPlayingTrack,
	getCurrentPlayingTrack,
	ActiveTrackInfo,
	DEFAULT_TRACK_INFO,
} from "../lib/sound/current-track-store";
import { sendSpotifyCommand, switchAudioSource } from "../lib/sound/audio-coordinator";
import { OPEN_SPOTIFY_WIDGET_EVENT } from "../components/spotify/draggable-spotify-widget";
import {
	FocusMilestone,
	getStoredPrimaryAnchor,
	getStoredFocusGoalCompleted,
	setStoredPrimaryAnchor,
	setStoredFocusGoalCompleted,
	getStoredMilestones,
	addStoredMilestone,
	toggleStoredMilestone,
	updateStoredMilestoneText,
	removeStoredMilestone,
	subscribeToFocusSync,
} from "../lib/focus/focus-store";

const PRESET_IMAGES: Record<AcousticPreset, string> = {
	rain: "https://images.unsplash.com/photo-1515694346937-94d85e41e6f0?auto=format&fit=crop&w=360&q=80",
	binaural:
		"https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=360&q=80",
	space: "https://images.unsplash.com/photo-1506703719100-a0f3a48c0f86?auto=format&fit=crop&w=360&q=80",
	campfire:
		"https://images.unsplash.com/photo-1475483768296-6163e08872a1?auto=format&fit=crop&w=360&q=80",
	cafe: "https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=360&q=80",
	waves: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=360&q=80",
	whitenoise:
		"https://images.unsplash.com/photo-1432821596592-e2c18b78144f?auto=format&fit=crop&w=360&q=80",
	forest: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=360&q=80",
	singingbowl:
		"https://images.unsplash.com/photo-1512438248247-f0f2a5a8b7f0?auto=format&fit=crop&w=360&q=80",
	cybergrid:
		"https://images.unsplash.com/photo-1508739773434-c26b3d09e071?auto=format&fit=crop&w=360&q=80",
};

export default function DashboardPage() {
	const { isDark } = useTheme();
	const {
		mode,
		setMode,
		secondsLeft,
		totalSeconds,
		isRunning,
		cycle,
		totalCycles,
		toggleTimer,
		resetTimer,
		skipTimer,
		formatTime,
		toggleMiniWindow,
		isMiniWindowActive,
		activeColor,
		activeContainer,
		activeBorder,
		colors,
		allModeColors,
		settings,
		visualMode,
		resolvedVisualMode,
		setVisualMode,
		toggleVisualMode,
	} = useTimer();

	// Focus Timer Theme Selector state
	const [isThemePickerOpen, setIsThemePickerOpen] = useState(false);
	const activeHoliday =
		resolvedVisualMode in HOLIDAY_THEMES ?
			HOLIDAY_THEMES[resolvedVisualMode as HolidayId]
		:	null;

	const activeThemeLabel = useMemo(() => {
		if (visualMode === "auto") {
			return activeHoliday ?
					`Auto: ${activeHoliday.shortName}`
				:	"Auto Holiday";
		}
		if (resolvedVisualMode === "garden") return "Bonsai Haven";
		if (activeHoliday) return activeHoliday.shortName;
		return "Classic Flow";
	}, [visualMode, resolvedVisualMode, activeHoliday]);

	// Focus Goal & Milestones
	const [primaryAnchor, setPrimaryAnchor] = useState<string>("");
	const [isGoalCompleted, setIsGoalCompleted] = useState<boolean>(false);
	const [isEditingAnchor, setIsEditingAnchor] = useState<boolean>(false);
	const [milestones, setMilestones] = useState<FocusMilestone[]>([]);
	const [isAddingMilestone, setIsAddingMilestone] = useState<boolean>(false);
	const [newMilestoneText, setNewMilestoneText] = useState<string>("");
	const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(
		null,
	);
	const [editingMilestoneText, setEditingMilestoneText] =
		useState<string>("");

	// Real stats & real blocked distractions
	const [stats, setStats] = useState<SessionStats>(EMPTY_SESSION_STATS);
	const [recentBlocked, setRecentBlocked] = useState<
		Array<{ id: string; domain: string; timeAgo: string }>
	>([]);
	const [totalDeflections, setTotalDeflections] = useState<number>(0);

	useEffect(() => {
		// Load stored goal & milestones
		setPrimaryAnchor(getStoredPrimaryAnchor());
		setIsGoalCompleted(getStoredFocusGoalCompleted());
		setMilestones(getStoredMilestones());

		const refreshData = () => {
			setStats(getSessionStats());
			setRecentBlocked(getRecentDeflections(4));
			setTotalDeflections(getTotalDeflections());
		};

		refreshData();

		window.addEventListener(SESSIONS_UPDATED_EVENT as any, refreshData);
		window.addEventListener(DEFLECTIONS_UPDATED_EVENT as any, refreshData);
		window.addEventListener("dnd-blocklist-updated" as any, refreshData);

		const unsubscribeFocus = subscribeToFocusSync({
			onFocusGoalChange: (goal) => {
				setPrimaryAnchor(goal.text);
				setIsGoalCompleted(goal.completed);
			},
			onMilestonesChange: (nextMilestones) => {
				setMilestones(nextMilestones);
			},
		});

		return () => {
			window.removeEventListener(
				SESSIONS_UPDATED_EVENT as any,
				refreshData,
			);
			window.removeEventListener(
				DEFLECTIONS_UPDATED_EVENT as any,
				refreshData,
			);
			window.removeEventListener(
				"dnd-blocklist-updated" as any,
				refreshData,
			);
			unsubscribeFocus();
		};
	}, []);

	const handleUpdateAnchor = (val: string) => {
		setPrimaryAnchor(val);
		if (!val.trim()) {
			setIsGoalCompleted(false);
		}
		setStoredPrimaryAnchor(val);
	};

	const handleToggleGoalCompleted = () => {
		if (!primaryAnchor.trim()) return;
		const next = !isGoalCompleted;
		setIsGoalCompleted(next);
		setStoredFocusGoalCompleted(next);
	};

	const handleAddMilestone = () => {
		const trimmed = newMilestoneText.trim();
		if (!trimmed) return;
		const updated = addStoredMilestone(trimmed);
		setMilestones(updated);
		setNewMilestoneText("");
	};

	const handleToggleMilestone = (id: string) => {
		setMilestones(toggleStoredMilestone(id));
	};

	const handleSaveEditedMilestone = (id: string) => {
		setMilestones(updateStoredMilestoneText(id, editingMilestoneText));
		setEditingMilestoneId(null);
		setEditingMilestoneText("");
	};

	const handleRemoveMilestone = (id: string) => {
		setMilestones(removeStoredMilestone(id));
	};

	// Ambient sound state (Real Web Audio Synth) & Spotify Preferences
	const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(false);
	const [ambientPreset, setAmbientPreset] = useState<AcousticPreset>("rain");
	const [audioVolume, setAudioVolume] = useState<number>(0.65);
	const [spotifyPrefs, setSpotifyPrefs] = useState<SpotifyStoredPreference>(
		DEFAULT_SPOTIFY_PREFS,
	);
	const [userLevel, setUserLevel] = useState<number>(1);

	useEffect(() => {
		setSpotifyPrefs(getStoredSpotifyPreferences());
		return subscribeToSpotifyPreferences((updated) => {
			setSpotifyPrefs(updated);
		});
	}, []);

	useEffect(() => {
		setUserLevel(getStoredGamification().level);
		const handleGamification = () => {
			setUserLevel(getStoredGamification().level);
		};
		window.addEventListener(
			"dnd-gamification-updated" as any,
			handleGamification,
		);
		return () => {
			window.removeEventListener(
				"dnd-gamification-updated" as any,
				handleGamification,
			);
		};
	}, []);

	const isRunningRef = useRef(isRunning);
	useEffect(() => {
		isRunningRef.current = isRunning;
	}, [isRunning]);

	useEffect(() => {
		const loadSettings = () => {
			try {
				const raw = localStorage.getItem("dnd_user_settings");
				if (raw) {
					const parsed = JSON.parse(raw);
					if (
						parsed.acousticPreset &&
						parsed.acousticPreset in ACOUSTIC_PRESETS
					) {
						setAmbientPreset(
							parsed.acousticPreset as AcousticPreset,
						);
					}
					if (typeof parsed.bgAmbienceVolume === "number") {
						setAudioVolume(parsed.bgAmbienceVolume / 100);
					}
				}
			} catch (e) {
				console.warn("Could not load ambient settings", e);
			}
		};

		loadSettings();
		window.addEventListener("dnd-settings-updated" as any, loadSettings);
		return () => {
			window.removeEventListener(
				"dnd-settings-updated" as any,
				loadSettings,
			);
			if (!isRunningRef.current) {
				const synth = getSoundSynth();
				synth.stop();
			}
		};
	}, []);



	const [currentTrack, setCurrentTrack] =
		useState<ActiveTrackInfo>(DEFAULT_TRACK_INFO);

	// Sync local ambient state with external changes (mini popup window or global triggers)
	useEffect(() => {
		const initial = getCurrentPlayingTrack();
		setCurrentTrack(initial);
		if (initial.source === "ambient") {
			setIsAudioPlaying(initial.isPlaying);
		}
		return subscribeToCurrentPlayingTrack((track) => {
			setCurrentTrack(track);
			if (track.source === "ambient") {
				setIsAudioPlaying(track.isPlaying);
			}
		});
	}, []);

	// Broadcast currently playing ambient sound for mini pop view and media controls
	useEffect(() => {
		const livePrefs = getStoredSpotifyPreferences();
		if (
			livePrefs.audioSource === "spotify" ||
			(livePrefs.audioSource === "both" && !isAudioPlaying)
		) {
			return;
		}

		const presetInfo = ACOUSTIC_PRESETS[ambientPreset];
		setCurrentPlayingTrack({
			title: presetInfo?.name || "Gentle Rain",
			artist: "Ambient Soundscape",
			source: "ambient",
			isPlaying: isAudioPlaying,
			uri: null,
			artworkUrl: null,
		});
	}, [isAudioPlaying, ambientPreset, spotifyPrefs.audioSource]);

	const toggleAudio = () => {
		const synth = getSoundSynth();
		if (isAudioPlaying) {
			synth.stop();
			setIsAudioPlaying(false);
		} else {
			const ok = synth.playPreset(
				ambientPreset,
				Math.round(audioVolume * 100),
			);
			if (ok) {
				setIsAudioPlaying(true);
			}
		}
	};

	const handleSelectAmbient = (preset: AcousticPreset) => {
		if (!isPresetUnlocked(preset, userLevel)) {
			const info = ACOUSTIC_PRESETS[preset];
			alert(
				info?.unlockRequirement ||
					`Unlocks at Level ${info?.unlockLevel}`,
			);
			return;
		}
		setAmbientPreset(preset);
		const synth = getSoundSynth();
		if (isAudioPlaying) {
			synth.playPreset(preset, Math.round(audioVolume * 100));
		}
	};

	const handleVolumeChange = (vol: number) => {
		setAudioVolume(vol);
		const synth = getSoundSynth();
		synth.setVolume(Math.round(vol * 100));
	};

	// Semi-circle progress calculation
	const radius = 115;
	const circumference = 2 * Math.PI * radius;
	const progressRatio =
		totalSeconds > 0 ? (totalSeconds - secondsLeft) / totalSeconds : 0;
	const arcLength = circumference * 0.75; // 270 degrees
	const strokeDashoffset = arcLength * (1 - progressRatio);

	return (
		<main className="max-w-[1360px] w-full mx-auto px-4 py-5 sm:p-6 md:p-8 flex flex-col gap-5 sm:gap-6">
			<h1 className="sr-only">
				Do Not Disturb — Focus Timer, Website Blocker, and Ambient Soundscapes
			</h1>
			<InviteBanner />
			{/* Top Grid: Left (Focus Hub) and Right (Intelligence & Velocity) */}
			<div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
				{/* LEFT COLUMN: Focus Hub */}
				<div className="lg:col-span-7 flex flex-col gap-5">
					{/* Main Focus Card */}
					<div
						className={`rounded-2xl p-4 sm:p-6 md:p-7 border flex flex-col justify-between transition-colors ${
							isDark ?
								"bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
							:	"bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
						}`}
					>
						{/* Minimalist Top Bar: Mode Selector & Utility Controls */}
						<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 sm:mb-6">
							{/* Segmented Mode Selector with responsive full-width mobile tabs */}
							<div
								role="tablist"
								aria-label="Timer modes"
								className={`grid grid-cols-3 sm:flex items-center p-1 rounded-xl border w-full sm:w-auto transition-colors ${
									isDark ?
										"bg-[#0b0f17] border-[#1c2432]"
									:	"bg-[#f1f5f9] border-[#cbd5e1]"
								}`}
							>
								{/* 1. Focus Mode Button */}
								<button
									type="button"
									role="tab"
									aria-selected={mode === "focus"}
									onClick={() => setMode("focus")}
									className={`px-2 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all text-center justify-center focus-visible:ring-2 focus-visible:outline-none cursor-pointer flex items-center gap-1 sm:gap-1.5 hover:scale-[1.02] active:scale-[0.97] ${
										mode === "focus" ?
											isDark ?
												"bg-[#004d40] text-[#64ffda] shadow-sm border border-[#00bfa5]/40 font-semibold"
											:	"bg-white text-[#0f766e] shadow-sm border border-teal-300 font-semibold"
										: isDark ?
											"text-[#7e8c9f] hover:text-white border border-transparent"
										:	"text-[#64748b] hover:text-[#0f172a] border border-transparent"
									}`}
									style={{
										outlineColor:
											allModeColors.focus.primary,
									}}
								>
									<span>Focus</span>
									<span className="text-[11px] opacity-65 font-normal tabular-nums">
										{settings?.deepFocusMinutes ?? 25}m
									</span>
								</button>

								{/* 2. Short Break Button */}
								<button
									type="button"
									role="tab"
									aria-selected={mode === "shortBreak"}
									onClick={() => setMode("shortBreak")}
									className={`px-2 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all text-center justify-center focus-visible:ring-2 focus-visible:outline-none cursor-pointer flex items-center gap-1 sm:gap-1.5 hover:scale-[1.02] active:scale-[0.97] ${
										mode === "shortBreak" ?
											isDark ?
												"bg-[#0c4a6e] text-[#38bdf8] shadow-sm border border-[#0284c7]/40 font-semibold"
											:	"bg-white text-[#0284c7] shadow-sm border border-sky-200 font-semibold"
										: isDark ?
											"text-[#7e8c9f] hover:text-white border border-transparent"
										:	"text-[#64748b] hover:text-[#0f172a] border border-transparent"
									}`}
									style={{
										outlineColor:
											allModeColors.shortBreak.primary,
									}}
								>
									<span>
										Short
										<span className="hidden sm:inline">
											{" "}
											Break
										</span>
									</span>
									<span className="text-[11px] opacity-65 font-normal tabular-nums">
										{settings?.shortBreakMinutes ?? 5}m
									</span>
								</button>

								{/* 3. Long Break Button */}
								<button
									type="button"
									role="tab"
									aria-selected={mode === "longBreak"}
									onClick={() => setMode("longBreak")}
									className={`px-2 sm:px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all text-center justify-center focus-visible:ring-2 focus-visible:outline-none cursor-pointer flex items-center gap-1 sm:gap-1.5 hover:scale-[1.02] active:scale-[0.97] ${
										mode === "longBreak" ?
											isDark ?
												"bg-[#7c2d12] text-[#fb923c] shadow-sm border border-[#ea580c]/40 font-semibold"
											:	"bg-white text-[#ea580c] shadow-sm border border-orange-200 font-semibold"
										: isDark ?
											"text-[#7e8c9f] hover:text-white border border-transparent"
										:	"text-[#64748b] hover:text-[#0f172a] border border-transparent"
									}`}
									style={{
										outlineColor:
											allModeColors.longBreak.primary,
									}}
								>
									<span>
										Long
										<span className="hidden sm:inline">
											{" "}
											Break
										</span>
									</span>
									<span className="text-[11px] opacity-65 font-normal tabular-nums">
										{settings?.longBreakMinutes ?? 15}m
									</span>
								</button>
							</div>

							{/* Minimalist Utility Actions (Theme Picker & Mini Pop-up) */}
							<div className="flex items-center justify-end gap-2 shrink-0">
								{/* Visual View & Holiday Theme Switcher Popover Trigger */}
								<div className="relative">
									<button
										type="button"
										onClick={() =>
											setIsThemePickerOpen(
												(prev) => !prev,
											)
										}
										title="Change focus timer theme (Arc View, Zen Garden, Holiday Themes)"
										aria-label="Change focus timer theme"
										className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
											(
												resolvedVisualMode !==
													"timer" || isThemePickerOpen
											) ?
												"border-current shadow-xs"
											: isDark ?
												"bg-[#0b0f17] border-[#1c2432] text-[#7e8c9f] hover:text-white hover:border-[#2a3649]"
											:	"bg-[#f8fafc] border-[#cbd5e1] text-[#64748b] hover:text-[#0f172a]"
										}`}
										style={
											(
												resolvedVisualMode !==
													"timer" || isThemePickerOpen
											) ?
												{
													backgroundColor:
														isDark ?
															colors.containerDark
														:	colors.container,
													borderColor: activeBorder,
													color: activeColor,
													outlineColor: activeColor,
												}
											:	{
													outlineColor: activeColor,
												}
										}
									>
										<ThemeIcon
											themeId={
												visualMode === "auto" ? "auto"
												:	resolvedVisualMode
											}
											className="w-3.5 h-3.5 shrink-0"
											style={
												(
													resolvedVisualMode ===
														"timer" &&
													!isThemePickerOpen
												) ?
													{ color: activeColor }
												:	undefined
											}
										/>
										<span className="hidden sm:inline">
											{activeThemeLabel}
										</span>
										<svg
											className="w-3 h-3 opacity-60 ml-0.5"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											strokeWidth="2.5"
										>
											<polyline points="6 9 12 15 18 9" />
										</svg>
									</button>

									<ThemeSelectorPopover
										isOpen={isThemePickerOpen}
										onClose={() =>
											setIsThemePickerOpen(false)
										}
										currentMode={visualMode}
										onSelectMode={(mode) =>
											setVisualMode(mode)
										}
									/>
								</div>

								{/* Browser Mini Pop-up Trigger */}
								<button
									type="button"
									onClick={toggleMiniWindow}
									title={
										isMiniWindowActive ?
											"Close browser mini pop-up"
										:	"Open browser mini pop-up"
									}
									aria-label="Toggle browser mini pop-up"
									className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
										isMiniWindowActive ?
											"border-current shadow-xs"
										: isDark ?
											"bg-[#0b0f17] border-[#1c2432] text-[#7e8c9f] hover:text-white hover:border-[#2a3649]"
										:	"bg-[#f8fafc] border-[#cbd5e1] text-[#64748b] hover:text-[#0f172a]"
									}`}
									style={
										isMiniWindowActive ?
											{
												backgroundColor:
													isDark ?
														colors.containerDark
													:	colors.container,
												borderColor: activeBorder,
												color: activeColor,
											}
										:	undefined
									}
								>
									<svg
										className="w-3.5 h-3.5 shrink-0"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="2"
									>
										<rect
											x="2"
											y="3"
											width="20"
											height="14"
											rx="2"
											ry="2"
										/>
										<rect
											x="12"
											y="9"
											width="8"
											height="6"
											rx="1"
											ry="1"
										/>
									</svg>
									<span className="hidden sm:inline">
										Mini Pop-up
									</span>
									{isMiniWindowActive && (
										<span
											className="w-1.5 h-1.5 rounded-full animate-pulse ml-0.5"
											style={{
												backgroundColor: activeColor,
											}}
										/>
									)}
								</button>
							</div>
						</div>

						{/* Visualizer: Either Arc Timer, Growing Zen Garden, or Holiday Visualizer */}
						{resolvedVisualMode === "garden" ?
							<div className="relative flex flex-col items-center justify-center my-6 min-h-[300px]">
								<ZenGardenWidget size={240} />
								<div className="flex flex-col items-center text-center mt-3">
									<span
										className={`text-5xl font-bold tracking-tight tabular-nums ${
											isDark ? "text-white" : (
												"text-[#0f172a]"
											)
										}`}
										suppressHydrationWarning
									>
										{formatTime(secondsLeft)}
									</span>
									<div className="flex flex-col items-center mt-2">
										<div
											className={`flex items-center gap-1.5 text-xs ${
												isDark ? "text-[#7e8c9f]" : (
													"text-[#64748b]"
												)
											}`}
											title="Daily rhythm: Resets back to 1 every day"
										>
											<svg
												className="w-3.5 h-3.5 shrink-0"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												strokeWidth="2"
											>
												<polyline points="23 4 23 10 17 10" />
												<polyline points="1 20 1 14 7 14" />
												<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
											</svg>
											<span>
												Cycle {cycle} of {totalCycles}
											</span>
										</div>
										{mode !== "focus" &&
											colors.statusText && (
												<span
													className="text-xs font-medium mt-1 tracking-wide"
													style={{
														color: activeColor,
													}}
												>
													{colors.statusText}
												</span>
											)}
									</div>
								</div>
							</div>
						: resolvedVisualMode !== "timer" ?
							<div className="relative flex flex-col items-center justify-center my-6 min-h-[300px]">
								<HolidayVisualizer
									holidayId={resolvedVisualMode as HolidayId}
									size={240}
								/>
								<div className="flex flex-col items-center text-center mt-3">
									<span
										className={`text-5xl font-bold tracking-tight tabular-nums ${
											isDark ? "text-white" : (
												"text-[#0f172a]"
											)
										}`}
										suppressHydrationWarning
									>
										{formatTime(secondsLeft)}
									</span>
									<div className="flex flex-col items-center mt-2">
										<div
											className={`flex items-center gap-1.5 text-xs ${
												isDark ? "text-[#7e8c9f]" : (
													"text-[#64748b]"
												)
											}`}
											title="Daily rhythm: Resets back to 1 every day"
										>
											<svg
												className="w-3.5 h-3.5 shrink-0"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												strokeWidth="2"
											>
												<polyline points="23 4 23 10 17 10" />
												<polyline points="1 20 1 14 7 14" />
												<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
											</svg>
											<span>
												Cycle {cycle} of {totalCycles}
											</span>
										</div>
										{mode !== "focus" &&
											colors.statusText && (
												<span
													className="text-xs font-medium mt-1 tracking-wide"
													style={{
														color: activeColor,
													}}
												>
													{colors.statusText}
												</span>
											)}
									</div>
								</div>
							</div>
						:	/* Circular Arc Timer Visualizer (Colors adapt dynamically to mode) */
							<div
								className={`relative flex flex-col items-center justify-center my-4 sm:my-6 min-h-[260px] sm:min-h-[300px] transition-transform duration-700 ${isRunning ? "animate-serene-breathe" : ""}`}
							>
								<svg
									className="w-56 h-56 xs:w-64 xs:h-64 sm:w-68 sm:h-68 md:w-72 md:h-72 transform -rotate-[135deg]"
									viewBox="0 0 280 280"
								>
									{/* Background Track Arc */}
									<circle
										cx="140"
										cy="140"
										r={radius}
										fill="transparent"
										stroke={isDark ? "#17202c" : "#e2e8f0"}
										strokeWidth="10"
										strokeDasharray={`${arcLength} ${circumference}`}
										strokeLinecap="round"
									/>
									{/* Active Progress Arc with dynamic mode accent stroke */}
									<circle
										cx="140"
										cy="140"
										r={radius}
										fill="transparent"
										stroke={activeColor}
										strokeWidth="10"
										strokeDasharray={`${arcLength} ${circumference}`}
										strokeDashoffset={strokeDashoffset}
										strokeLinecap="round"
										className="transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]"
									/>
								</svg>

								{/* Inner Timer Details with Minimalist Centered Layout */}
								<div className="absolute inset-0 flex flex-col items-center justify-center text-center select-none pointer-events-none">
									<span
										className="text-[10px] sm:text-[11px] font-bold tracking-[0.25em] uppercase mb-1 sm:mb-1.5 transition-colors"
										style={{ color: activeColor }}
									>
										{colors.badgeLabel}
									</span>
									<span
										className={`text-5xl sm:text-6xl font-bold tracking-tight tabular-nums transition-colors ${
											isDark ? "text-white" : (
												"text-[#0f172a]"
											)
										}`}
										suppressHydrationWarning
									>
										{formatTime(secondsLeft)}
									</span>
									<div className="flex flex-col items-center mt-2 sm:mt-3">
										<div
											className={`flex items-center gap-1.5 text-xs ${
												isDark ? "text-[#7e8c9f]" : (
													"text-[#64748b]"
												)
											}`}
											title="Daily rhythm: Resets back to 1 every day"
										>
											<svg
												className="w-3.5 h-3.5 shrink-0"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												strokeWidth="2"
											>
												<polyline points="23 4 23 10 17 10" />
												<polyline points="1 20 1 14 7 14" />
												<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
											</svg>
											<span>
												Cycle {cycle} of {totalCycles}
											</span>
										</div>
										{mode !== "focus" &&
											colors.statusText && (
												<span
													className="text-xs font-medium mt-1 tracking-wide"
													style={{
														color: activeColor,
													}}
												>
													{colors.statusText}
												</span>
											)}
									</div>
								</div>
							</div>
						}

						{/* Current Focus Goal / Break Note Box with mode-responsive border and accent */}
						<div
							className={`p-4 rounded-xl border mb-5 transition-colors ${
								isDark ?
									"bg-[#0b0f17] text-[#f1f5f9]"
								:	"bg-[#f8fafc] text-[#0f172a]"
							}`}
							style={{ borderColor: activeBorder }}
						>
							<div className="flex items-center justify-between mb-1.5">
								<div className="flex items-center gap-2">
									<span
										className="w-2 h-2 rounded-full border-2 transition-colors"
										style={{
											borderColor: activeColor,
											backgroundColor: activeContainer,
										}}
									/>
									<span
										className="text-[10.5px] font-bold tracking-wider uppercase transition-colors"
										style={{ color: activeColor }}
									>
										{mode === "focus" ?
											"WHAT I'M WORKING ON"
										:	"BREAK RECHARGE NOTE"}
									</span>
								</div>
								<span
									className={`text-[10px] ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
								>
									{isEditingAnchor ?
										"Click out to save"
									:	"Press Enter to save"}
								</span>
							</div>

							{isEditingAnchor ?
								<input
									type="text"
									placeholder={
										mode === "focus" ?
											"e.g. Finish the presentation slides"
										:	"e.g. Drink water, stretch, rest eyes"
									}
									value={primaryAnchor}
									onChange={(e) =>
										handleUpdateAnchor(e.target.value)
									}
									onBlur={() => setIsEditingAnchor(false)}
									onKeyDown={(e) =>
										(e.key === "Enter" ||
											e.key === "Escape") &&
										setIsEditingAnchor(false)
									}
									autoFocus
									className={`w-full bg-transparent text-sm font-medium focus:outline-none border-b ${
										isDark ? "text-white" : "text-[#0f172a]"
									}`}
									style={{ borderColor: activeColor }}
								/>
							:	<div className="flex items-center gap-2.5">
									{primaryAnchor.trim() && mode === "focus" && (
										<button
											type="button"
											onClick={handleToggleGoalCompleted}
											aria-label={
												isGoalCompleted ?
													"Mark focus goal incomplete"
												:	"Mark focus goal complete"
											}
											className="w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors cursor-pointer"
											style={{
												borderColor:
													isGoalCompleted ?
														activeColor
													: isDark ?
														"rgba(255,255,255,0.28)"
													:	"rgba(15,23,42,0.25)",
												backgroundColor:
													isGoalCompleted ?
														activeColor
													:	"transparent",
												color:
													isDark && mode === "focus" ?
														"#00201d"
													:	"#ffffff",
											}}
										>
											{isGoalCompleted && (
												<svg
													className="w-2.5 h-2.5"
													viewBox="0 0 24 24"
													fill="none"
													stroke="currentColor"
													strokeWidth="3.2"
													strokeLinecap="round"
													strokeLinejoin="round"
												>
													<polyline points="20 6 9 17 4 12" />
												</svg>
											)}
										</button>
									)}
									<p
										onClick={() => setIsEditingAnchor(true)}
										className={`text-sm font-medium cursor-text hover:opacity-80 transition-opacity flex-1 ${
											!primaryAnchor ?
												"italic text-[#7e8c9f] dark:text-[#64748b]"
											: isGoalCompleted && mode === "focus" ?
												"line-through opacity-60"
											:	""
										}`}
									>
										{primaryAnchor ||
											(mode === "focus" ?
												"Click to set your focus goal..."
											:	"Take a deep breath and relax...")}
									</p>
								</div>
							}
						</div>

						{/* Primary Action Buttons styled according to active mode */}
						<div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 sm:gap-3 mb-5">
							{/* Main Pause / Resume Button: full-width on mobile, col-span-8 on desktop */}
							<button
								onClick={toggleTimer}
								className={`col-span-2 sm:col-span-8 py-3.5 px-6 rounded-xl font-semibold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-all duration-200 micro-button active:scale-[0.98] hover:scale-[1.01] hover:shadow-md focus-visible:ring-2 focus-visible:outline-none cursor-pointer ${
									!isRunning ? "hover:brightness-105" : ""
								}`}
								style={{
									backgroundColor: activeColor,
									color:
										isDark && mode === "focus" ? "#00201d"
										: isDark && mode === "shortBreak" ?
											"#082f49"
										: isDark && mode === "longBreak" ?
											"#431407"
										:	"#ffffff",
									outlineColor: activeColor,
								}}
							>
								{isRunning ?
									<>
										<svg
											className="w-4 h-4 fill-current shrink-0 transition-transform duration-200 hover:scale-110"
											viewBox="0 0 24 24"
										>
											<rect
												x="6"
												y="4"
												width="4"
												height="16"
												rx="1"
											/>
											<rect
												x="14"
												y="4"
												width="4"
												height="16"
												rx="1"
											/>
										</svg>
										<span>Pause {colors.name}</span>
									</>
								:	<>
										<svg
											className="w-4 h-4 fill-current shrink-0 transition-transform duration-200 hover:scale-110"
											viewBox="0 0 24 24"
										>
											<polygon points="5 3 19 12 5 21 5 3" />
										</svg>
										<span>Start {colors.name}</span>
									</>
								}
							</button>

							{/* Stop Button: 1 col on mobile, 2 cols on desktop */}
							<button
								onClick={resetTimer}
								className="col-span-1 sm:col-span-2 py-3.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-200 micro-button active:scale-[0.97] hover:scale-[1.02] hover:shadow-2xs focus-visible:ring-2 focus-visible:outline-none cursor-pointer border-[#cbd5e1] dark:border-[#222d3d] bg-white dark:bg-[#141b24] hover:bg-[#f1f5f9] dark:hover:bg-[#1a2330] text-[#0f172a] dark:text-[#f1f5f9]"
								style={{ outlineColor: activeColor }}
							>
								<svg
									className="w-3.5 h-3.5 shrink-0 transition-transform duration-200 group-hover:scale-110"
									viewBox="0 0 24 24"
									fill="currentColor"
								>
									<rect
										x="4"
										y="4"
										width="16"
										height="16"
										rx="2"
									/>
								</svg>
								<span>Reset</span>
							</button>

							{/* Skip Button: 1 col on mobile, 2 cols on desktop */}
							<button
								onClick={skipTimer}
								className="col-span-1 sm:col-span-2 py-3.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-200 micro-button active:scale-[0.97] hover:scale-[1.02] hover:shadow-2xs focus-visible:ring-2 focus-visible:outline-none cursor-pointer border-[#cbd5e1] dark:border-[#222d3d] bg-white dark:bg-[#141b24] hover:bg-[#f1f5f9] dark:hover:bg-[#1a2330] text-[#0f172a] dark:text-[#f1f5f9]"
								style={{ outlineColor: activeColor }}
							>
								<svg
									className="w-3.5 h-3.5 shrink-0 transition-transform duration-200 group-hover:scale-110"
									viewBox="0 0 24 24"
									fill="currentColor"
								>
									<polygon points="5 4 15 12 5 20 5 4" />
									<line
										x1="19"
										y1="5"
										x2="19"
										y2="19"
										strokeWidth="2"
										stroke="currentColor"
									/>
								</svg>
								<span>Skip</span>
							</button>
						</div>

						{/* Focus Audio Source Switcher (Ambient Synth vs Spotify) */}
						<div className="flex flex-col gap-3">
							<div className="flex items-center justify-between gap-2">
								<span
									className={`text-[10.5px] font-bold uppercase tracking-wider ${
										isDark ? "text-[#7e8c9f]" : "text-[#64748b]"
									}`}
								>
									Focus Session Audio
								</span>
								<div
									className={`inline-flex items-center p-0.5 rounded-lg border text-[11px] ${
										isDark
											? "bg-[#0b0f17] border-[#1c2432]"
											: "bg-[#f1f5f9] border-[#cbd5e1]"
									}`}
								>
									{(
										[
											{ id: "ambient", label: "Ambient Sound" },
											{ id: "spotify", label: "Spotify" },
										] as const
									).map((tab) => {
										const active =
											(spotifyPrefs.audioSource === "spotify"
												? "spotify"
												: "ambient") === tab.id;
										return (
											<button
												key={tab.id}
												type="button"
												onClick={() => {
													if (tab.id === "spotify") {
														setIsAudioPlaying(false);
													}
													switchAudioSource(tab.id);
												}}
												className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
													active
														? "font-semibold shadow-2xs"
														: isDark
														? "text-[#7e8c9f] hover:text-white"
														: "text-[#64748b] hover:text-[#0f172a]"
												}`}
												style={
													active
														? {
																backgroundColor: isDark
																	? colors.containerDark
																	: "#ffffff",
																color: activeColor,
														  }
														: undefined
												}
											>
												{tab.label}
											</button>
										);
									})}
								</div>
							</div>

							{/* Ambient Soundscape Bar (shown when audioSource is "ambient") */}
							{spotifyPrefs.audioSource !== "spotify" && (
								<div
									className={`p-3 sm:p-3.5 rounded-xl border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 transition-colors relative overflow-hidden ${
										isDark
											? "bg-[#0b0f17] border-[#1d2634] text-[#f1f5f9]"
											: "bg-[#f8fafc] border-[#e2e8f0] text-[#0f172a]"
									}`}
								>
									<div className="flex items-center gap-3 relative z-10 min-w-0">
										<button
											type="button"
											onClick={toggleAudio}
											aria-label={
												isAudioPlaying
													? "Pause background sound"
													: "Play background sound"
											}
											className="w-10 h-10 rounded-lg overflow-hidden relative cursor-pointer group shrink-0 border border-[#e2e8f0] dark:border-[#1d2634] transition-transform active:scale-95 shadow-sm"
										>
											<img
												src={
													PRESET_IMAGES[ambientPreset] ||
													PRESET_IMAGES.rain
												}
												alt={`${ACOUSTIC_PRESETS[ambientPreset]?.name || "Ambient"} soundscape`}
												className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
											/>
											<div className="absolute inset-0 bg-black/40 flex items-center justify-center transition-colors group-hover:bg-black/50">
												{isAudioPlaying ? (
													<svg
														className="w-4 h-4 text-white fill-current"
														viewBox="0 0 24 24"
													>
														<rect
															x="6"
															y="4"
															width="4"
															height="16"
															rx="1"
														/>
														<rect
															x="14"
															y="4"
															width="4"
															height="16"
															rx="1"
														/>
													</svg>
												) : (
													<svg
														className="w-4 h-4 text-white fill-current ml-0.5"
														viewBox="0 0 24 24"
													>
														<polygon points="5 3 19 12 5 21 5 3" />
													</svg>
												)}
											</div>
										</button>
										<div className="min-w-0 flex-1">
											<div className="flex items-center gap-2 flex-wrap">
												<span
													className={`text-xs font-semibold truncate ${
														isDark ? "text-white" : "text-[#0f172a]"
													}`}
												>
													{ACOUSTIC_PRESETS[ambientPreset]?.name ||
														"Gentle Rain"}
												</span>
												<span
													className={`text-[10px] hidden sm:inline ${
														isDark ? "text-slate-400" : "text-slate-500"
													}`}
												>
													({ACOUSTIC_PRESETS[ambientPreset]?.subtitle})
												</span>
												{isAudioPlaying && (
													<span
														className="text-[10px] px-1.5 py-0.2 rounded font-medium shrink-0"
														style={{
															backgroundColor: isDark
																? colors.containerDark
																: colors.container,
															color: activeColor,
														}}
													>
														Playing
													</span>
												)}
											</div>
											<p
												className={`text-[11px] truncate mt-0.5 ${
													isDark ? "text-[#7e8c9f]" : "text-[#64748b]"
												}`}
											>
												{ACOUSTIC_PRESETS[ambientPreset]?.description ||
													"Peaceful ambient sound"}
											</p>
										</div>
									</div>

									{/* Volume Slider & Audio Waves */}
									<div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#e2e8f0]/60 dark:border-[#1d2634]/60 w-full sm:w-auto">
										<div
											className="flex items-end gap-1 h-3.5"
											aria-hidden="true"
										>
											<span
												className={`w-1 rounded-full transition-all ${
													isAudioPlaying ? "animate-eq-1" : ""
												}`}
												style={{
													height: isAudioPlaying ? undefined : "6px",
													backgroundColor: isAudioPlaying
														? activeColor
														: isDark
														? "#7e8c9f"
														: "#94a3b8",
												}}
											/>
											<span
												className={`w-1 rounded-full transition-all ${
													isAudioPlaying ? "animate-eq-2" : ""
												}`}
												style={{
													height: isAudioPlaying ? undefined : "8px",
													backgroundColor: isAudioPlaying
														? activeColor
														: isDark
														? "#7e8c9f"
														: "#94a3b8",
												}}
											/>
											<span
												className={`w-1 rounded-full transition-all ${
													isAudioPlaying ? "animate-eq-3" : ""
												}`}
												style={{
													height: isAudioPlaying ? undefined : "4px",
													backgroundColor: isAudioPlaying
														? activeColor
														: isDark
														? "#7e8c9f"
														: "#94a3b8",
												}}
											/>
										</div>
										<input
											type="range"
											min="0"
											max="1"
											step="0.01"
											aria-label="Sound volume"
											value={audioVolume}
											onChange={(e) =>
												handleVolumeChange(
													parseFloat(e.target.value),
												)
											}
											className={`flex-1 sm:w-20 sm:flex-initial h-1.5 sm:h-1 rounded-lg cursor-pointer ${
												isDark ? "bg-[#222d3d]" : "bg-[#cbd5e1]"
											}`}
											style={{ accentColor: activeColor }}
										/>
										<span
											className={`text-xs font-mono w-7 text-right ${
												isDark ? "text-[#7e8c9f]" : "text-[#64748b]"
											}`}
										>
											{Math.round(audioVolume * 100)}%
										</span>
									</div>
								</div>
							)}

							{/* Spotify Focus Quick Card */}
							{spotifyPrefs.audioSource === "spotify" && (
								<div
									className={`p-3.5 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 transition-colors ${
										isDark
											? "bg-[#0b0f17] border-[#1d2634] text-[#f1f5f9]"
											: "bg-[#f8fafc] border-[#e2e8f0] text-[#0f172a]"
									}`}
								>
									<div className="flex items-center gap-3 min-w-0">
										<div className="w-10 h-10 rounded-lg bg-[#1DB954]/15 flex items-center justify-center text-[#1DB954] shrink-0 font-bold text-lg">
											♪
										</div>
										<div className="min-w-0">
											<div className="flex items-center gap-2">
												<span className="text-xs font-semibold truncate">
													{currentTrack.title || spotifyPrefs.selectedPlaylistName || "Deep Focus"}
												</span>
												<span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#1DB954]/15 text-[#1DB954] font-medium">
													{currentTrack.isPlaying && currentTrack.source === "spotify"
														? "Playing"
														: "Ready"}
												</span>
											</div>
											<p className="text-[11px] text-[#64748b] dark:text-[#7e8c9f] truncate">
												{currentTrack.artist || "Spotify Focus"} · Tap the floating Spotify icon to pick tracks
											</p>
										</div>
									</div>

									<div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
										<button
											type="button"
											onClick={() => {
												if (currentTrack.isPlaying && currentTrack.source === "spotify") {
													sendSpotifyCommand("pause");
													setCurrentPlayingTrack({
														...currentTrack,
														isPlaying: false,
													});
												} else {
													const targetUri =
														currentTrack.uri ||
														spotifyPrefs.lastPlayedTrackUri ||
														spotifyPrefs.selectedPlaylistUri;
													sendSpotifyCommand("play", targetUri);
													setCurrentPlayingTrack({
														...currentTrack,
														title: currentTrack.title || spotifyPrefs.selectedPlaylistName || "Deep Focus",
														artist: currentTrack.artist || spotifyPrefs.selectedPlaylistOwner || "Spotify Focus",
														isPlaying: true,
														source: "spotify",
														uri: targetUri,
													});
												}
											}}
											className="px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
											style={{
												backgroundColor: isDark ? "#141b24" : "#ffffff",
												borderColor: isDark ? "#222d3d" : "#cbd5e1",
											}}
										>
											<span>
												{currentTrack.isPlaying && currentTrack.source === "spotify"
													? "Pause"
													: "Play"}
											</span>
										</button>

										<button
											type="button"
											onClick={() => {
												if (typeof window !== "undefined") {
													window.dispatchEvent(
														new CustomEvent(OPEN_SPOTIFY_WIDGET_EVENT, {
															detail: { viewMode: "playlists" },
														})
													);
												}
											}}
											className="px-3 py-1.5 rounded-lg text-xs font-semibold text-black cursor-pointer flex items-center gap-1.5 shadow-sm"
											style={{ backgroundColor: "#1DB954" }}
										>
											<span>Playlists & Player</span>
											<span>↗</span>
										</button>
									</div>
								</div>
							)}
						</div>
					</div>

					{/* Session Milestones Card */}
					<div
						className={`p-4 rounded-xl border transition-colors ${
							isDark ?
								"bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
							:	"bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
						}`}
					>
						<div className="flex items-center justify-between gap-3">
							<div className="flex items-center gap-3 min-w-0">
								<div
									className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors"
									style={{
										backgroundColor:
											isDark ?
												colors.containerDark
											:	colors.container,
										color: activeColor,
									}}
								>
									<svg
										className="w-3.5 h-3.5"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="2"
									>
										<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
										<line x1="4" y1="22" x2="4" y2="15" />
									</svg>
								</div>
								<div className="flex items-center gap-2">
									<div
										className={`text-[10px] font-bold uppercase tracking-wider ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
									>
										SESSION MILESTONES
									</div>
									{milestones.length > 0 && (
										<span
											className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
												isDark ?
													"bg-white/5 text-[#94a3b8]"
												:	"bg-slate-100 text-slate-600"
											}`}
										>
											{
												milestones.filter(
													(m) => m.completed,
												).length
											}
											/{milestones.length}
										</span>
									)}
								</div>
							</div>

							<button
								type="button"
								onClick={() =>
									setIsAddingMilestone(!isAddingMilestone)
								}
								className="text-xs font-medium transition-colors cursor-pointer flex items-center gap-1"
								style={{ color: activeColor }}
							>
								<span>{isAddingMilestone ? "Done" : "+ Add"}</span>
							</button>
						</div>

						{milestones.length > 0 ?
							<ul className="mt-3 space-y-1.5">
								{milestones.map((ms) => (
									<li
										key={ms.id}
										className={`group flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg transition-colors ${
											isDark ?
												"hover:bg-white/[0.03]"
											:	"hover:bg-slate-50"
										}`}
									>
										<button
											type="button"
											onClick={() =>
												handleToggleMilestone(ms.id)
											}
											aria-label={
												ms.completed ?
													"Mark milestone incomplete"
												:	"Mark milestone complete"
											}
											className="w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors cursor-pointer"
											style={{
												borderColor:
													ms.completed ?
														activeColor
													: isDark ?
														"rgba(255,255,255,0.22)"
													:	"rgba(15,23,42,0.22)",
												backgroundColor:
													ms.completed ?
														activeColor
													:	"transparent",
												color:
													isDark && mode === "focus" ?
														"#00201d"
													:	"#ffffff",
											}}
										>
											{ms.completed && (
												<svg
													className="w-2.5 h-2.5"
													viewBox="0 0 24 24"
													fill="none"
													stroke="currentColor"
													strokeWidth="3.2"
													strokeLinecap="round"
													strokeLinejoin="round"
												>
													<polyline points="20 6 9 17 4 12" />
												</svg>
											)}
										</button>

										{editingMilestoneId === ms.id ?
											<input
												type="text"
												value={editingMilestoneText}
												onChange={(e) =>
													setEditingMilestoneText(
														e.target.value,
													)
												}
												onBlur={() =>
													handleSaveEditedMilestone(
														ms.id,
													)
												}
												onKeyDown={(e) => {
													if (e.key === "Enter") {
														handleSaveEditedMilestone(
															ms.id,
														);
													} else if (
														e.key === "Escape"
													) {
														setEditingMilestoneId(
															null,
														);
														setEditingMilestoneText(
															"",
														);
													}
												}}
												autoFocus
												className={`flex-1 bg-transparent text-xs font-medium focus:outline-none border-b ${
													isDark ? "text-white" : (
														"text-[#0f172a]"
													)
												}`}
												style={{
													borderColor: activeColor,
												}}
											/>
										:	<span
												onClick={() => {
													setEditingMilestoneId(
														ms.id,
													);
													setEditingMilestoneText(
														ms.text,
													);
												}}
												className={`flex-1 text-xs font-medium cursor-text truncate ${
													ms.completed ?
														"line-through opacity-50"
													:	""
												}`}
											>
												{ms.text}
											</span>
										}

										<button
											type="button"
											onClick={() =>
												handleRemoveMilestone(ms.id)
											}
											aria-label="Remove milestone"
											className={`opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded transition-opacity cursor-pointer ${
												isDark ?
													"text-[#64748b] hover:text-[#f87171]"
												:	"text-slate-400 hover:text-red-500"
											}`}
										>
											<svg
												className="w-3.5 h-3.5"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												strokeWidth="2"
												strokeLinecap="round"
												strokeLinejoin="round"
											>
												<line
													x1="18"
													y1="6"
													x2="6"
													y2="18"
												/>
												<line
													x1="6"
													y1="6"
													x2="18"
													y2="18"
												/>
											</svg>
										</button>
									</li>
								))}
							</ul>
						:	!isAddingMilestone && (
								<div
									onClick={() => setIsAddingMilestone(true)}
									className={`mt-2 pl-10 text-xs font-medium italic opacity-60 cursor-pointer hover:opacity-90 transition-opacity ${
										isDark ? "text-white" : "text-[#0f172a]"
									}`}
								>
									Click to add a key milestone or next step...
								</div>
							)
						}

						{isAddingMilestone && (
							<div className="mt-2.5 flex items-center gap-2">
								<input
									type="text"
									placeholder="e.g. Draft the key points before adding finishing touches"
									value={newMilestoneText}
									onChange={(e) =>
										setNewMilestoneText(e.target.value)
									}
									onKeyDown={(e) => {
										if (e.key === "Enter") {
											e.preventDefault();
											handleAddMilestone();
										} else if (e.key === "Escape") {
											setIsAddingMilestone(false);
											setNewMilestoneText("");
										}
									}}
									autoFocus
									className={`flex-1 bg-transparent text-xs font-medium focus:outline-none border-b py-1 ${
										isDark ?
											"text-white placeholder:text-[#64748b]"
										:	"text-[#0f172a] placeholder:text-slate-400"
									}`}
									style={{ borderColor: activeColor }}
								/>
								<button
									type="button"
									onClick={handleAddMilestone}
									disabled={!newMilestoneText.trim()}
									className="text-xs font-semibold px-2.5 py-1 rounded-lg transition-opacity disabled:opacity-40 cursor-pointer"
									style={{
										backgroundColor:
											isDark ?
												colors.containerDark
											:	colors.container,
										color: activeColor,
									}}
								>
									Add
								</button>
							</div>
						)}
					</div>
				</div>

				{/* RIGHT COLUMN: Intelligence & Metrics */}
				<div className="lg:col-span-5 flex flex-col gap-5">
					{/* 1. Blocked Distractions Card */}
					<div
						className={`rounded-2xl p-6 border transition-colors micro-card hover:shadow-md ${
							isDark ?
								"bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
							:	"bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
						}`}
					>
						<div className="flex items-center justify-between mb-2">
							<h3
								className={`font-semibold text-sm ${isDark ? "text-white" : "text-[#0f172a]"}`}
							>
								Paused Websites
							</h3>
						</div>
						<p
							className={`text-xs mb-4 ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
						>
							{mode === "focus" ?
								"Distracting sites are paused during your session so you stay in flow."
							:	"Break is active. Take a breath and let your attention recharge."
							}
						</p>

						<div className="flex flex-col gap-2.5">
							{recentBlocked.length === 0 ?
								<div
									className={`p-4 rounded-xl border text-center text-xs italic ${
										isDark ?
											"bg-[#0b0f17] border-[#1d2634] text-[#7e8c9f]"
										:	"bg-[#f8fafc] border-[#e2e8f0] text-[#64748b]"
									}`}
								>
									No distractions paused yet. Sites will
									appear here when visited during focus.
								</div>
							:	recentBlocked.map((item) => (
									<div
										key={item.id}
										className={`flex items-center justify-between p-2.5 rounded-lg border text-xs ${
											isDark ?
												"bg-[#0b0f17] border-[#1c2432] text-[#f1f5f9]"
											:	"bg-[#f8fafc] border-[#e2e8f0] text-[#0f172a]"
										}`}
									>
										<div className="flex items-center gap-2 font-mono">
											<span className="w-3.5 h-3.5 rounded border border-red-500/40 text-red-500 flex items-center justify-center">
												<svg
													className="w-2.5 h-2.5"
													viewBox="0 0 24 24"
													fill="none"
													stroke="currentColor"
													strokeWidth="2.5"
												>
													<line
														x1="18"
														y1="6"
														x2="6"
														y2="18"
													/>
													<line
														x1="6"
														y1="6"
														x2="18"
														y2="18"
													/>
												</svg>
											</span>
											<span
												className={
													isDark ? "text-[#f1f5f9]"
													:	"text-[#0f172a]"
												}
											>
												{item.domain}
											</span>
										</div>
										<span
											className={`text-[11px] ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
										>
											{item.timeAgo}
										</span>
									</div>
								))
							}
						</div>

						<Link
							href="/blocklist"
							className="mt-4 text-xs font-medium hover:underline flex items-center gap-1.5 w-max"
							style={{ color: activeColor }}
						>
							<span>Manage your Blocklist</span>
							<span>→</span>
						</Link>
					</div>

					{/* 2. Best Focus Hours Card */}
					<div
						className={`rounded-2xl border overflow-hidden transition-colors micro-card hover:shadow-md ${
							isDark ?
								"bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
							:	"bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
						}`}
					>
						<div className="h-32 w-full relative p-4 flex flex-col justify-end overflow-hidden group">
							<img
								src="https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=800&q=80"
								alt="Morning workspace sunlight"
								className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
							/>
							<div
								className={`absolute inset-0 transition-opacity ${
									isDark ?
										"bg-gradient-to-t from-[#101620] via-[#101620]/75 to-black/30"
									:	"bg-gradient-to-t from-white via-white/80 to-black/20"
								}`}
							/>
							<div
								className="relative z-10 flex items-center gap-2"
								style={{ color: activeColor }}
							>
								<div
									className="w-6 h-6 rounded-md flex items-center justify-center backdrop-blur-md"
									style={{
										backgroundColor:
											isDark ?
												"rgba(16, 22, 32, 0.85)"
											:	"rgba(255, 255, 255, 0.85)",
										borderColor: activeBorder,
									}}
								>
									<svg
										className="w-3.5 h-3.5"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="2.5"
									>
										<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
									</svg>
								</div>
								<h4
									className={`font-bold text-sm tracking-tight ${isDark ? "text-white" : "text-[#0f172a]"}`}
								>
									Most Active Hours
								</h4>
							</div>
						</div>

						<div className="p-5 flex flex-col gap-3">
							{stats.peakWindow ?
								<p
									className={`text-xs leading-relaxed ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
								>
									Most of your focus sessions are between{" "}
									<span
										className={
											isDark ?
												"text-white font-medium"
											:	"text-[#0f172a] font-semibold"
										}
									>
										{stats.peakWindow.start} -{" "}
										{stats.peakWindow.end}
									</span>
									. {stats.peakWindow.description}
								</p>
							:	<p
									className={`text-xs leading-relaxed ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
								>
									Complete at least 3 focus sessions to
									identify your most active focus window.
								</p>
							}

							<div
								className={`flex items-center justify-between pt-2 border-t text-xs ${
									isDark ?
										"border-[#1d2634] text-[#7e8c9f]"
									:	"border-[#e2e8f0] text-[#64748b]"
								}`}
							>
								<span>
									{stats.peakWindow ?
										stats.peakWindow.confidenceText
									:	"Insights appear as you build your routine"
									}
								</span>
								<Link
									href="/statistics"
									className="hover:underline font-medium"
									style={{ color: activeColor }}
								>
									View stats
								</Link>
							</div>
						</div>
					</div>

					{/* 3. Weekly Focus Hours Card */}
					<div
						className={`rounded-2xl p-6 border transition-colors micro-card hover:shadow-md ${
							isDark ?
								"bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
							:	"bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
						}`}
					>
						<div className="flex items-center justify-between mb-4">
							<div>
								<h3
									className={`font-semibold text-sm ${isDark ? "text-white" : "text-[#0f172a]"}`}
								>
									Weekly Focus Hours
								</h3>
								<p
									className={`text-xs ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
								>
									Daily focus • {stats.weekDateRange}
								</p>
							</div>
							<span
								className="text-xs font-semibold"
								style={{ color: activeColor }}
							>
								{stats.weeklyFocusHours}h Total
							</span>
						</div>

						{/* Velocity Bar Chart */}
						<div className="flex items-end justify-between gap-2 h-28 pt-4 pb-1">
							{stats.daysThisWeek.map((col, idx) => {
								const maxHour = Math.max(
									4,
									...stats.daysThisWeek.map((d) => d.hours),
								);
								const heightPercent =
									col.hours > 0 ?
										Math.min(
											100,
											Math.round(
												(col.hours / maxHour) * 100,
											),
										)
									:	6;
								return (
									<div
										key={idx}
										className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group"
									>
										{col.hours > 0 && (
											<span
												className="text-[10px] font-bold"
												style={{
													color:
														col.isToday ?
															activeColor
														:	undefined,
												}}
											>
												{col.hours}h
											</span>
										)}
										<div
											className={`w-full rounded-t-md transition-all duration-300 group-hover:scale-y-[1.04] origin-bottom ${
												col.isToday ?
													col.hours > 0 ?
														""
													:	"bg-[#cbd5e1]/60 dark:bg-[#1f2b3c]/80"
												: col.hours > 0 ?
													"bg-[#cbd5e1] dark:bg-[#1f2b3c]"
												:	"bg-[#f1f5f9] dark:bg-[#141b24]"
											}`}
											style={{
												height: `${heightPercent}%`,
												backgroundColor:
													(
														col.isToday &&
														col.hours > 0
													) ?
														activeColor
													:	undefined,
											}}
											title={`${col.fullDate}: ${col.hours > 0 ? `${col.hours}h focus time` : "No sessions logged"}`}
										/>
										<div className="flex flex-col items-center mt-0.5 text-center">
											<span
												className={`text-[11px] leading-none transition-colors ${
													col.isToday ? "font-bold"
													: isDark ? "text-[#f1f5f9]"
													: "text-[#0f172a]"
												}`}
												style={
													col.isToday ?
														{ color: activeColor }
													:	undefined
												}
											>
												{col.shortDay}
											</span>
											<span
												className={`text-[9.5px] mt-0.5 leading-none transition-colors ${
													col.isToday ? "font-bold"
													: isDark ? "text-[#7e8c9f]"
													: "text-[#94a3b8]"
												}`}
												style={
													col.isToday ?
														{ color: activeColor }
													:	undefined
												}
											>
												{col.dayNumber}
											</span>
										</div>
									</div>
								);
							})}
						</div>
					</div>
				</div>
			</div>

			{/* Bottom Metric Cards */}
			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
				<div
					className={`p-4 sm:p-5 rounded-2xl border transition-colors micro-card hover:shadow-md ${
						isDark ?
							"bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
						:	"bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
					}`}
				>
					<div className="flex items-center justify-between mb-1.5">
						<span
							className={`text-xs font-semibold uppercase tracking-wider ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
						>
							TOTAL SESSIONS
						</span>
						<span
							className="text-xs font-semibold"
							style={{ color: activeColor }}
						>
							{stats.completedCount} finished
						</span>
					</div>
					<div
						className={`text-2xl sm:text-3xl font-semibold tracking-tight ${isDark ? "text-white" : "text-[#0f172a]"}`}
					>
						{stats.totalCount}
					</div>
					<p
						className={`text-xs mt-1.5 ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
					>
						{stats.totalCount > 0 ?
							`${stats.completedCount} of ${stats.totalCount} sessions completed (${stats.completionRate})`
						:	"Completed focus sessions will be tallied here"}
					</p>
				</div>

				<div
					className={`p-4 sm:p-5 rounded-2xl border transition-colors micro-card hover:shadow-md ${
						isDark ?
							"bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
						:	"bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
					}`}
				>
					<div className="flex items-center justify-between mb-1.5">
						<span
							className={`text-xs font-semibold uppercase tracking-wider ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
						>
							DISTRACTIONS AVOIDED
						</span>
						<span className="text-xs font-semibold text-emerald-500 dark:text-emerald-400">
							{stats.distractionFreeRate} In Flow
						</span>
					</div>
					<div
						className={`text-2xl sm:text-3xl font-semibold tracking-tight ${isDark ? "text-white" : "text-[#0f172a]"}`}
					>
						{totalDeflections}
					</div>
					<p
						className={`text-xs mt-1.5 ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
					>
						Distractions blocked so you could stay in the zone
					</p>
				</div>

				<div
					className={`p-4 sm:p-5 rounded-2xl border transition-colors micro-card hover:shadow-md sm:col-span-2 lg:col-span-1 ${
						isDark ?
							"bg-[#101620] border-[#1d2634] text-[#f1f5f9]"
						:	"bg-white border-[#e2e8f0] text-[#0f172a] shadow-sm"
					}`}
				>
					<div className="flex items-center justify-between mb-1.5">
						<span
							className={`text-xs font-semibold uppercase tracking-wider ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
						>
							CURRENT STREAK
						</span>
						<span className="text-xs font-semibold text-amber-500 dark:text-amber-400 flex items-center gap-1">
							<svg
								className="w-3.5 h-3.5 fill-current"
								viewBox="0 0 24 24"
							>
								<path d="M12 23c-4.97 0-9-4.03-9-9 0-3.3 1.83-6.23 4.54-7.79.46-.26 1.05.02 1.13.55.22 1.45.92 2.76 1.95 3.73.18.17.47.14.61-.07.72-1.09 1.16-2.4 1.16-3.8 0-1.74-.69-3.31-1.81-4.47-.38-.4-.14-1.06.39-1.12 3.84-.44 7.6 1.81 8.89 5.48C20.47 9.07 21 11.47 21 14c0 4.97-4.03 9-9 9z" />
							</svg>
							<span>
								{stats.currentStreak}{" "}
								{stats.currentStreak === 1 ? "Day" : "Days"}
							</span>
						</span>
					</div>
					<div
						className={`text-2xl sm:text-3xl font-semibold tracking-tight ${isDark ? "text-white" : "text-[#0f172a]"}`}
					>
						{stats.currentStreak}{" "}
						{stats.currentStreak === 1 ? "Day" : "Days"}
					</div>
					<p
						className={`text-xs mt-1.5 ${isDark ? "text-[#7e8c9f]" : "text-[#64748b]"}`}
					>
						{stats.currentStreak > 0 ?
							"You're building an amazing daily habit!"
						:	"Complete a focus session today to start your streak!"}
					</p>
				</div>
			</div>

			{/* Real-Time Cognitive Load, Flow State, Accountability Ghost & Loss Aversion Vault */}
			<div className="flex flex-col gap-4">
				<FocusTelemetryStrip />
				<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
					<AccountabilityGhost />
					<LossAversionVault />
				</div>
			</div>
		</main>
	);
}
