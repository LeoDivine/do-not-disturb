"use client";

import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import {
  StorageMode,
  SyncState,
  SyncPayload,
} from "../lib/sync/sync-types";
import {
  gatherLocalState,
  applyStateToDevice,
  exportDataAsJSON,
  importDataFromJSON,
  clearAllLocalDeviceData,
} from "../lib/sync/sync-service";
import { promptGoogleSignIn } from "../lib/auth/google-client";
import { signIn, signOut, getSession } from "next-auth/react";

interface UserProfile {
  id: string;
  email: string | null;
  name: string | null;
  avatarUrl?: string | null;
  emailVerified?: boolean;
}

interface SyncContextType {
  user: UserProfile | null;
  storageMode: StorageMode;
  syncState: SyncState;
  lastSyncedAt: string | null;
  isModalOpen: boolean;
  openSyncModal: () => void;
  closeSyncModal: () => void;
  syncNow: () => Promise<boolean>;
  login: (email: string, password: string, mergeLocal?: boolean) => Promise<{ success: boolean; error?: string }>;
  loginWithGoogle: () => Promise<{ success: boolean; error?: string }>;
  register: (email: string, password: string, name?: string) => Promise<{ success: boolean; error?: string }>;
  logout: (clearLocalDevice?: boolean, everywhere?: boolean) => Promise<void>;
  resendVerificationEmail: () => Promise<{ success: boolean; error?: string }>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; error?: string }>;
  deleteAccount: (confirmEmail: string) => Promise<{ success: boolean; error?: string }>;
  /** Result of opening an email verification link, shown once in the sync modal. */
  verificationNotice: "verified" | "invalid" | null;
  exportBackup: () => void;
  importBackup: (file: File) => Promise<boolean>;
}

const SyncContext = createContext<SyncContextType | undefined>(undefined);

export function SyncProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const userRef = useRef<UserProfile | null>(null);
  const [syncState, setSyncState] = useState<SyncState>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [hasCheckedAuth, setHasCheckedAuth] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState<"verified" | "invalid" | null>(null);

  // Arriving from an email verification link (?verified=1|0): show the result once
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verified = params.get("verified");
    if (verified !== "1" && verified !== "0") return;
    params.delete("verified");
    const cleanSearch = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${window.location.hash}`
    );
    // Deferred so the state update doesn't run synchronously inside the effect
    queueMicrotask(() => {
      setVerificationNotice(verified === "1" ? "verified" : "invalid");
      setIsModalOpen(true);
    });
  }, []);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const storageMode: StorageMode = user ? "cloud" : "local";

  useEffect(() => {
    if (typeof window === "undefined" || !hasCheckedAuth) return;
    const payload = {
      user: user
        ? {
            id: user.id,
            email: user.email,
            name: user.name,
            avatarUrl: user.avatarUrl || null,
          }
        : null,
      storageMode,
      syncState,
      lastSyncedAt,
    };
    try {
      localStorage.setItem("dnd_sync_profile", JSON.stringify(payload));
    } catch {}
    window.dispatchEvent(new CustomEvent("dnd-sync-state-updated", { detail: payload }));
  }, [user, storageMode, syncState, lastSyncedAt, hasCheckedAuth]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.source === "dnd-extension" && event.data?.type === "DND_AUTH_LOGOUT") {
        if (event.data?.clearLocalDevice) {
          clearAllLocalDeviceData();
        }
        setUser(null);
        userRef.current = null;
        setSyncState("idle");
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const pullCloudData = useCallback(async () => {
    try {
      setSyncState("syncing");
      const res = await fetch("/api/sync");
      if (res.ok) {
        const json = await res.json();
        if (json.data) {
          applyStateToDevice(json.data);
          const now = new Date().toISOString();
          setLastSyncedAt(now);
          setSyncState("synced");
          return true;
        }
      }
      setSyncState("error");
      return false;
    } catch {
      setSyncState("offline");
      return false;
    }
  }, []);

  const syncNow = useCallback(async (): Promise<boolean> => {
    if (!userRef.current) return false;
    setSyncState("syncing");
    try {
      const local = gatherLocalState();
      // Push local state and receive latest consolidated state in one single roundtrip
      const pushRes = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(local),
      });

      if (!pushRes.ok) {
        setSyncState("error");
        return false;
      }

      const json = await pushRes.json();
      if (json.data) {
        applyStateToDevice(json.data);
        const now = json.syncedAt || new Date().toISOString();
        setLastSyncedAt(now);
        setSyncState("synced");
        return true;
      }

      // Fallback to separate pull if response didn't include data
      const pullSuccess = await pullCloudData();
      return pullSuccess;
    } catch {
      setSyncState("error");
      return false;
    }
  }, [pullCloudData]);

  // Check auth status on mount and handle redirect auth callbacks
  useEffect(() => {
    // Push before pulling: the server recomputes XP and streaks from stored
    // sessions, so sessions finished on this device must reach it first. This
    // also merges guest data after returning from the Google redirect.
    const syncAfterAuth = () => syncNow();

    async function checkAuth() {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data.authenticated && data.user) {
            setUser(data.user);
            userRef.current = data.user;
            // Auto sync on mount if authenticated
            syncAfterAuth();
            return;
          }
        }

        // The server rejected the session (revoked, expired, or issued before
        // server-side sessions existed): drop any leftover Auth.js cookie
        if (res.ok) {
          const session = await getSession();
          if (session?.user) {
            await signOut({ redirect: false }).catch(() => {});
          }
        }

        // If opened from extension New Tab with ?sync=1 while signed out, prompt login modal immediately
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          if (params.get("sync") === "1" || params.get("login") === "1") {
            setIsModalOpen(true);
            params.delete("sync");
            params.delete("login");
            const cleanSearch = params.toString();
            const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${window.location.hash}`;
            window.history.replaceState({}, "", cleanUrl);
          }
        }
      } catch (err) {
        console.warn("Could not check auth status", err);
      } finally {
        setHasCheckedAuth(true);
      }
    }
    checkAuth();

    if (typeof window !== "undefined" && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      if (params.has("auth") || params.has("auth_error")) {
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, "", cleanUrl);
      }
    }
  }, [pullCloudData, syncNow]);

  // Listen for browser online and offline events
  useEffect(() => {
    const handleOnline = () => {
      if (userRef.current) {
        syncNow();
      } else {
        setSyncState("idle");
      }
    };

    const handleOffline = () => {
      setSyncState("offline");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncState("offline");
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [syncNow]);

  const login = async (
    email: string,
    password: string,
    mergeLocal = true
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      setSyncState("syncing");

      // 1. Authenticate via Auth.js Credentials provider
      const signInRes = await signIn("credentials", {
        redirect: false,
        email,
        password,
      });

      if (signInRes?.error) {
        setSyncState("idle");
        return { success: false, error: "Invalid email or password." };
      }

      // 2. Fetch authenticated user profile
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          setUser(data.user);
          userRef.current = data.user;

          if (mergeLocal) {
            await syncNow();
          } else {
            await pullCloudData();
          }
          return { success: true };
        }
      }

      setSyncState("idle");
      return { success: false, error: "Unable to retrieve session." };
    } catch {
      setSyncState("error");
      return { success: false, error: "Network error occurred." };
    }
  };

  const loginWithGoogle = async (): Promise<{ success: boolean; error?: string }> => {
    try {
      setSyncState("syncing");

      // Try Auth.js Google Provider first if configured for OAuth redirect
      const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
      if (!clientId) {
        // Trigger Auth.js standard signIn
        await signIn("google", { callbackUrl: "/?auth=success" });
        return { success: true };
      }

      // If GIS popup token client is active, handle via popup and establish session
      let accessToken: string;
      try {
        ({ accessToken } = await promptGoogleSignIn());
      } catch (popupErr) {
        const message = popupErr instanceof Error ? popupErr.message : "";
        // The user closed or cancelled the popup: respect that instead of redirecting
        if (/cancel|closed/i.test(message)) {
          setSyncState("idle");
          return { success: false, error: message };
        }
        // Popup blocked or GIS failed to load: fall back to the Auth.js redirect
        await signIn("google", { callbackUrl: "/?auth=success" });
        return { success: true };
      }

      const res = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken }),
      });

      const data = await res.json();
      if (!res.ok) {
        setSyncState("idle");
        return { success: false, error: data.error || "Failed to sign in with Google." };
      }

      setUser(data.user);
      userRef.current = data.user;

      // Push this device's guest data and receive the merged cloud state
      await syncNow();
      return { success: true };
    } catch (err: any) {
      setSyncState("idle");
      const errorMsg = err?.message || "Failed to sign in with Google.";
      return { success: false, error: errorMsg };
    }
  };

  const register = async (
    email: string,
    password: string,
    name?: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      setSyncState("syncing");
      const initialPayload = { settings: gatherLocalState().settings };

      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, name, initialPayload }),
      });

      const data = await res.json();
      if (!res.ok) {
        setSyncState("idle");
        return { success: false, error: data.error || "Failed to register." };
      }

      // Automatically sign in via Auth.js
      await signIn("credentials", {
        redirect: false,
        email,
        password,
      });

      setUser(data.user);
      userRef.current = data.user;

      // Copy this device's guest data into the new account
      await syncNow();
      return { success: true };
    } catch {
      setSyncState("error");
      return { success: false, error: "Network error occurred." };
    }
  };

  const logout = async (clearLocalDevice = false, everywhere = false) => {
    try {
      // Revoke the server session first, while the session cookies still identify it
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: everywhere }),
      });
      await signOut({ redirect: false });
    } catch (e) {
      console.warn("Logout error:", e);
    }
    if (clearLocalDevice) {
      clearAllLocalDeviceData();
    }
    setUser(null);
    userRef.current = null;
    setSyncState("idle");
  };

  const requestPasswordReset = async (email: string) => {
    try {
      const res = await fetch("/api/auth/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      return res.ok ? { success: true } : { success: false, error: data.error || "Could not send the email." };
    } catch {
      return { success: false, error: "Network error occurred." };
    }
  };

  /** Deletes the cloud account, then clears this device and signs out. */
  const deleteAccount = async (confirmEmail: string) => {
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || "Could not delete your account." };
    } catch {
      return { success: false, error: "Network error occurred." };
    }
    await signOut({ redirect: false }).catch(() => {});
    clearAllLocalDeviceData();
    setUser(null);
    userRef.current = null;
    setSyncState("idle");
    return { success: true };
  };

  const resendVerificationEmail = async () => {
    try {
      const res = await fetch("/api/auth/verify-email", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || "Could not send the email." };
      if (data.alreadyVerified && userRef.current) {
        const verified = { ...userRef.current, emailVerified: true };
        userRef.current = verified;
        setUser(verified);
      }
      return { success: true };
    } catch {
      return { success: false, error: "Network error occurred." };
    }
  };

  return (
    <SyncContext.Provider
      value={{
        user,
        storageMode,
        syncState,
        lastSyncedAt,
        isModalOpen,
        openSyncModal: () => setIsModalOpen(true),
        closeSyncModal: () => setIsModalOpen(false),
        syncNow,
        login,
        loginWithGoogle,
        register,
        logout,
        resendVerificationEmail,
        requestPasswordReset,
        deleteAccount,
        verificationNotice,
        exportBackup: exportDataAsJSON,
        importBackup: importDataFromJSON,
      }}
    >
      {children}
    </SyncContext.Provider>
  );
}

export function useSync() {
  const context = useContext(SyncContext);
  if (!context) {
    throw new Error("useSync must be used within a SyncProvider");
  }
  return context;
}
