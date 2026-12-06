"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Store, ArrowRight, KeyRound } from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { getDefaultRouteForRole } from "@/lib/rbac";
import type { UserRole } from "@/types/domain";

const LOGIN_ROLES: Array<{ value: "shop_owner" | "customer"; label: string }> = [
  { value: "shop_owner", label: "Admin" },
  { value: "customer", label: "Customer" },
];

const DEMO_ACCOUNTS: Array<{
  id: string;
  label: string;
  name: string;
  badge: string;
}> = [
  { id: "usr_owner_1", label: "Admin", name: "Rajesh Sharma", badge: "All management portals" },
  { id: "usr_customer_1", label: "Customer", name: "Ramesh Kulkarni", badge: "Online shop" },
];

export default function LoginPage() {
  const router = useRouter();
  const refreshSession = useAppStore((s) => s.refreshSession);
  const demoAppUrl = process.env.NEXT_PUBLIC_DEMO_APP_URL;
  const [selectedRole, setSelectedRole] = useState<UserRole>("shop_owner");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleRolePresetChange = (role: UserRole) => {
    setSelectedRole(role);
    setError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier,
          password,
          expectedRole: selectedRole,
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

  const handleDemoLogin = useCallback(async (demoUserId: string) => {
    setError("");
    setSubmitting(true);
    try {
      if (demoAppUrl && process.env.NODE_ENV === "production") {
        let destination: URL;
        try {
          destination = new URL("/login", demoAppUrl);
        } catch {
          setError("The demo app URL is invalid. Please contact the administrator.");
          return;
        }
        if (destination.origin === window.location.origin) {
          setError("The demo workspace must use a separate deployment.");
          return;
        }
        destination.searchParams.set("demoUserId", demoUserId);
        window.location.assign(destination.toString());
        return;
      }

      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoUserId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Demo login failed");
        return;
      }
      await refreshSession();
      router.replace(getDefaultRouteForRole(data.user.role));
    } catch {
      setError("Network error while starting the demo workspace");
    } finally {
      setSubmitting(false);
    }
  }, [demoAppUrl, refreshSession, router]);

  useEffect(() => {
    const demoUserId = new URLSearchParams(window.location.search).get("demoUserId");
    if (demoUserId) void handleDemoLogin(demoUserId);
  }, [handleDemoLogin]);

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-lg space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-700 text-xl font-bold text-white shadow-md">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
            Sign In — KiranaPro
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Admin management workspace &amp; Customer storefront
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                {error}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Sign in as
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {LOGIN_ROLES.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => handleRolePresetChange(r.value)}
                    className={`rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                      selectedRole === r.value
                        ? "border-teal-700 bg-teal-700 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Email or 10-Digit Mobile Number
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                placeholder="email@kiranapro.in or 9845011223"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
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
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                placeholder="••••••••"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              {submitting ? "Signing In…" : "Sign In"}
            </button>
          </form>
          {(process.env.NODE_ENV !== "production" || demoAppUrl) && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Demo logins · Password: Kirana@123
              </div>
              <div className="grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((account) => (
                  <button
                    key={account.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemoLogin(account.id)}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-left transition hover:border-teal-500 hover:bg-teal-50/40 disabled:opacity-50"
                  >
                    <span className="block text-xs font-bold text-slate-800">{account.label}</span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {account.name} · {account.badge}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-xs text-slate-600">
          New admin or customer?{" "}
          <Link
            href="/register"
            className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
          >
            Register account <ArrowRight className="h-3 w-3" />
          </Link>
        </p>
      </div>
    </div>
  );
}
