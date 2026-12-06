"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  signInWithPopup,
} from "firebase/auth";
import { Store, ArrowRight, KeyRound } from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { getFirebaseClient } from "@/lib/firebase/client";
import { getDefaultRouteForRole } from "@/lib/rbac";

function getGoogleSignInErrorMessage(error: unknown): string {
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : "";

  switch (code) {
    case "auth/unauthorized-domain":
      return "This domain is not authorized for Google sign-in. Contact the administrator.";
    case "auth/operation-not-allowed":
      return "Google sign-in is not enabled for this app. Contact the administrator.";
    case "auth/network-request-failed":
      return "Could not reach Google sign-in. Check your connection and try again.";
    case "auth/popup-blocked":
      return "Allow pop-ups for this site, then try Google sign-in again.";
    case "auth/account-exists-with-different-credential":
      return "This email already uses another sign-in method. Sign in with that method first.";
    case "auth/redirect-cancelled-by-user":
    case "auth/popup-closed-by-user":
      return "Google sign-in was cancelled.";
    default:
      return "Google sign-in could not be completed. Please try again.";
  }
}

export default function LoginPage() {
  const router = useRouter();
  const refreshSession = useAppStore((s) => s.refreshSession);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);

  const completeGoogleSignIn = useCallback(async (idToken: string) => {
    try {
      const res = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Google sign-in failed");
        return;
      }
      await refreshSession();
      router.replace(getDefaultRouteForRole(data.user.role));
    } catch {
      setError("Network error while completing Google sign-in.");
    }
  }, [refreshSession, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || googleSubmitting) return;
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed");
        return;
      }
      await refreshSession();
      router.replace(getDefaultRouteForRole(data.user.role));
    } catch {
      setError("Network error while signing in");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError("");
    if (submitting || googleSubmitting) return;

    let firebaseClient: ReturnType<typeof getFirebaseClient>;
    try {
      firebaseClient = getFirebaseClient();
    } catch {
      setError("Google sign-in could not be initialized. Check the Firebase configuration.");
      return;
    }
    if (!firebaseClient) {
      setError("Google sign-in is not configured for this app.");
      return;
    }

    setGoogleSubmitting(true);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      const result = await signInWithPopup(firebaseClient.auth, provider);
      await completeGoogleSignIn(await result.user.getIdToken());
    } catch (signInError) {
      setError(getGoogleSignInErrorMessage(signInError));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(440px,0.92fr)]">
      <aside className="relative hidden min-h-screen flex-col justify-between overflow-hidden bg-[#173b2b] px-12 py-10 text-white lg:flex xl:px-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-28 -bottom-36 h-[34rem] w-[34rem] rounded-full border border-white/10 bg-[radial-gradient(circle_at_35%_35%,rgba(220,235,221,0.16),transparent_64%)]"
        />
        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e5f0df] text-[#184d32]">
            <Store className="h-5 w-5" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight">
            KiranaPro
          </span>
        </div>

        <div className="relative max-w-2xl pb-10">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#c2d7c5]">
            Neighborhood commerce, made better
          </p>
          <h2 className="mt-5 max-w-xl font-display text-5xl font-bold leading-[1.08] tracking-tight xl:text-6xl">
            Everyday essentials. A little easier.
          </h2>
          <p className="mt-5 max-w-lg text-base leading-7 text-white/75">
            Shop your local store or keep your retail operations moving from one
            connected workspace.
          </p>
          <div className="mt-9 flex flex-wrap gap-2">
            {["Local stores", "Fresh picks", "Reliable delivery"].map((item) => (
              <span
                key={item}
                className="rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/85"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <p className="relative text-xs text-white/55">
          Thoughtfully built for neighborhood retail.
        </p>
      </aside>

      <main className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-6 lg:px-10">
        <div className="w-full max-w-[440px]">
          <div className="mb-8 lg:hidden">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-800 text-white">
                <Store className="h-5 w-5" />
              </span>
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                KiranaPro
              </span>
            </div>
          </div>

          <div className="mb-6">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-700">
              Welcome back
            </p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900">
              Sign in to continue
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Use your account credentials to open your KiranaPro workspace.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Email or 10-Digit Mobile Number
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                  placeholder="email@kiranapro.in or 9845011223"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <Link
                    href="/forgot-password"
                    className="text-xs font-semibold text-teal-700 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                  placeholder="••••••••"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || googleSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-800 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-900 disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                {submitting ? "Signing In…" : "Sign In"}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3 text-[11px] font-semibold text-slate-400">
              <span className="h-px flex-1 bg-slate-200" />
              or continue with
              <span className="h-px flex-1 bg-slate-200" />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={submitting || googleSubmitting}
              className="flex w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span
                aria-hidden="true"
                className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 bg-white font-bold text-blue-600"
              >
                G
              </span>
              {googleSubmitting ? "Connecting to Google…" : "Continue with Google"}
            </button>
          </div>

          <p className="mt-6 text-center text-xs text-slate-600">
            New customer?{" "}
            <Link
              href="/register"
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
            >
              Register account <ArrowRight className="h-3 w-3" />
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
