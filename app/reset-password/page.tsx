"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";

function ResetPasswordForm() {
  const token = useSearchParams().get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("The passwords don't match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not reset your password.");
        return;
      }

      // Sign straight in with the new password; the home page then syncs
      const signInRes = await signIn("credentials", {
        email: data.email,
        password,
        redirect: false,
      });
      if (signInRes?.error) {
        setDone(true);
        return;
      }
      // Full reload on purpose: the root SyncProvider only checks the session on mount
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
    } catch {
      setError("Network error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!token) {
    return (
      <p className="text-sm text-slate-600 dark:text-slate-400">
        This page needs the link from your reset email. Request a new one from the sign-in window.
      </p>
    );
  }

  if (done) {
    return (
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Your password has been changed. <Link href="/?login=1" className="underline font-semibold">Sign in</Link> with
        your new password.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
        New password
        <input
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#1e2a3b] bg-white dark:bg-[#131b27] text-sm"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
        Confirm new password
        <input
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#1e2a3b] bg-white dark:bg-[#131b27] text-sm"
        />
      </label>
      {error && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={isSubmitting}
        className="mt-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
      >
        {isSubmitting ? "Saving..." : "Set new password"}
      </button>
      <p className="text-[11px] text-slate-400 dark:text-slate-500">
        Changing your password signs you out on every other device.
      </p>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="max-w-sm w-full mx-auto px-4 py-16 flex flex-col gap-6 text-[#0f172a] dark:text-[#f8fafc]">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Choose a new password</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">At least 8 characters.</p>
      </div>
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </main>
  );
}
