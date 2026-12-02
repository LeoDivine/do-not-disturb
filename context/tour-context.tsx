"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  PLATFORM_TOUR_STEPS,
  PlatformTourStep,
  hasSeenPlatformTour,
  setPlatformTourSeen,
  resetPlatformTour as resetStoreTour,
  TOUR_EVENT,
} from "../lib/tour/tour-store";

export const START_TOUR_EVENT = "dnd-start-tour";

interface TourContextType {
  isOpen: boolean;
  currentStepIndex: number;
  currentStep: PlatformTourStep;
  totalSteps: number;
  hasSeenTour: boolean;
  startTour: (initialStep?: number) => void;
  closeTour: () => void;
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (index: number) => void;
  resetTourStatus: () => void;
}

const TourContext = createContext<TourContextType | null>(null);

export function TourProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [hasSeenTour, setHasSeenTour] = useState<boolean>(true); // default true before hydration

  // Check localStorage upon mounting
  useEffect(() => {
    const seen = hasSeenPlatformTour();
    setHasSeenTour(seen);

    // If first-time user, not on blocked page, and on desktop view, trigger tour gently
    const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
    if (!seen && pathname !== "/blocked" && !isMobile) {
      const timer = setTimeout(() => {
        if (typeof window !== "undefined" && window.innerWidth >= 768) {
          setIsOpen(true);
          // Mark as seen as soon as it is shown so reloading/navigating won't re-trigger it
          setPlatformTourSeen(true);
          setHasSeenTour(true);
        }
      }, 700);
      return () => clearTimeout(timer);
    }
  }, [pathname]);

  // Sync state when storage changes or when custom events fire, and close if resized to mobile
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "dnd_platform_tour_seen") {
        setHasSeenTour(e.newValue === "true");
      }
    };

    const handleTourEvent = (e: CustomEvent<{ seen: boolean }>) => {
      if (e.detail) {
        setHasSeenTour(e.detail.seen);
      }
    };

    const handleStartTourExternal = (e: CustomEvent<{ step?: number }>) => {
      if (typeof window !== "undefined" && window.innerWidth < 768) return;
      const step = e.detail?.step ?? 0;
      setCurrentStepIndex(step);
      setIsOpen(true);
    };

    const handleResize = () => {
      if (typeof window !== "undefined" && window.innerWidth < 768) {
        setIsOpen(false);
      }
    };

    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("resize", handleResize);
    window.addEventListener(TOUR_EVENT as any, handleTourEvent);
    window.addEventListener(START_TOUR_EVENT as any, handleStartTourExternal);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener(TOUR_EVENT as any, handleTourEvent);
      window.removeEventListener(START_TOUR_EVENT as any, handleStartTourExternal);
    };
  }, []);

  const startTour = useCallback((initialStep: number = 0) => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      return;
    }
    setCurrentStepIndex(
      Math.max(0, Math.min(initialStep, PLATFORM_TOUR_STEPS.length - 1))
    );
    setIsOpen(true);
  }, []);

  const closeTour = useCallback(() => {
    setIsOpen(false);
    setPlatformTourSeen(true);
    setHasSeenTour(true);
  }, []);

  const nextStep = useCallback(() => {
    if (currentStepIndex < PLATFORM_TOUR_STEPS.length - 1) {
      setCurrentStepIndex((prev) => Math.min(prev + 1, PLATFORM_TOUR_STEPS.length - 1));
    } else {
      // Reached the end of the tour
      closeTour();
    }
  }, [currentStepIndex, closeTour]);

  const prevStep = useCallback(() => {
    setCurrentStepIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goToStep = useCallback((index: number) => {
    if (index >= 0 && index < PLATFORM_TOUR_STEPS.length) {
      setCurrentStepIndex(index);
    }
  }, []);

  const resetTourStatus = useCallback(() => {
    resetStoreTour();
    setHasSeenTour(false);
  }, []);

  const currentStep = PLATFORM_TOUR_STEPS[currentStepIndex] || PLATFORM_TOUR_STEPS[0];

  return (
    <TourContext.Provider
      value={{
        isOpen,
        currentStepIndex,
        currentStep,
        totalSteps: PLATFORM_TOUR_STEPS.length,
        hasSeenTour,
        startTour,
        closeTour,
        nextStep,
        prevStep,
        goToStep,
        resetTourStatus,
      }}
    >
      {children}
    </TourContext.Provider>
  );
}

export function useTour() {
  const context = useContext(TourContext);
  if (!context) {
    throw new Error("useTour must be used within a TourProvider");
  }
  return context;
}
