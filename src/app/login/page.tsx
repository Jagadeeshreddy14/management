"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, Store, ArrowRight, KeyRound } from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";

const DEMO_ACCOUNTS = [
  { id: "usr_owner_1", label: "Shop Owner", name: "Rajesh Sharma", email: "owner@kiranapro.in" },
  { id: "usr_manager_1", label: "Store Manager", name: "Priya Nair", email: "manager@kiranapro.in" },
  { id: "usr_cashier_1", label: "Cashier (POS)", name: "Karthik Gowda", email: "cashier@kiranapro.in" },
  { id: "usr_inv_1", label: "Inventory Staff", name: "Suresh Verma", email: "inventory@kiranapro.in" },
];

export default function LoginPage() {
  const router = useRouter();
  const refreshSession = useAppStore((s) => s.refreshSession);
  const [email, setEmail] = useState("owner@kiranapro.in");
  const [password, setPassword] = useState("Kirana@123");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in failed");
        return;
      }
      await refreshSession();
      router.replace(data.user?.role === "cashier" ? "/pos" : "/");
    } catch {
      setError("Network error while signing in");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (demoUserId: string) => {
    setError("");
    setSubmitting(true);
    try {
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
      router.replace(data.user?.role === "cashier" ? "/pos" : "/");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-700 text-xl font-bold text-white shadow-md">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
            Sign in to KiranaPro
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Unified Kirana ERP, Barcode POS &amp; Multi-Branch Operations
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
                placeholder="owner@kiranapro.in"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Password
              </label>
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
              {submitting ? "Signing in…" : "Sign In"}
            </button>
          </form>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
              Quick Role Switcher (Demo Store)
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoLogin(acc.id)}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-left transition hover:border-teal-500 hover:bg-teal-50/40"
                >
                  <div className="text-xs font-bold text-slate-800">{acc.label}</div>
                  <div className="truncate text-[11px] text-slate-500">{acc.name}</div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-slate-600">
          New store owner or staff member?{" "}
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
