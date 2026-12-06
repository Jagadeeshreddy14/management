"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Store, UserPlus } from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { getDefaultRouteForRole } from "@/lib/rbac";
import type { UserRole } from "@/types/domain";

export default function RegisterPage() {
  const router = useRouter();
  const refreshSession = useAppStore((s) => s.refreshSession);
  const [role, setRole] = useState<UserRole>("shop_owner");
  const [setupRequired, setSetupRequired] = useState(false);
  const [setupChecked, setSetupChecked] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [businessCity, setBusinessCity] = useState("");
  const [businessState, setBusinessState] = useState("");
  const [businessPincode, setBusinessPincode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/register", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Setup check failed"))))
      .then((data) => {
        if (!active) return;
        const firstOwnerSetup = Boolean(data.setupRequired);
        setSetupRequired(firstOwnerSetup);
        setRole(firstOwnerSetup ? "shop_owner" : "customer");
      })
      .catch(() => {
        if (active) setRole("customer");
      })
      .finally(() => {
        if (active) setSetupChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          phone,
          password,
          role,
          businessName: role === "shop_owner" ? businessName : undefined,
          businessAddress: role === "shop_owner" ? businessAddress : undefined,
          businessCity: role === "shop_owner" ? businessCity : undefined,
          businessState: role === "shop_owner" ? businessState : undefined,
          businessPincode: role === "shop_owner" ? businessPincode : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.details?.join(", ") || data.error || "Registration failed");
        return;
      }

      await refreshSession();
      router.replace(getDefaultRouteForRole(data.user.role));
    } catch {
      setError("Network error during registration");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-md">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-2xl font-bold text-slate-900">
            {setupRequired ? "Set Up Your Business" : "Create KiranaPro Account"}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {setupRequired
              ? "Create the first Admin account to get your workspace started."
              : "Create a Customer account to shop online."}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-3.5">
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Account Type
                </label>
                <div className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
                  {!setupChecked
                    ? "Checking setup…"
                    : setupRequired
                    ? "Admin (first account)"
                    : "Customer"}
                </div>
              </div>

              {role === "shop_owner" && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Shop / Business Name</label>
                    <input type="text" required minLength={2} value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Business name" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Business Address</label>
                    <input type="text" required minLength={5} value={businessAddress} onChange={(e) => setBusinessAddress(e.target.value)} placeholder="Street address" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600" />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input type="text" required minLength={2} value={businessCity} onChange={(e) => setBusinessCity(e.target.value)} placeholder="City" aria-label="Business city" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600" />
                    <input type="text" required minLength={2} value={businessState} onChange={(e) => setBusinessState(e.target.value)} placeholder="State" aria-label="Business state" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600" />
                    <input type="text" required inputMode="numeric" maxLength={6} pattern="[0-9]{6}" value={businessPincode} onChange={(e) => setBusinessPincode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit PIN" aria-label="Business PIN code" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono outline-none focus:border-teal-600" />
                  </div>
                </>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Mobile (10 digits)
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@shop.in"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Password (min 6 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>

              <button
                type="submit"
                disabled={!setupChecked || submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" />
                {submitting ? "Creating…" : "Create Account"}
              </button>
          </form>
        </div>

        <p className="text-center text-xs text-slate-600">
          Already registered?{" "}
          <Link href="/login" className="font-semibold text-teal-700 hover:underline">
            Sign in here
          </Link>
        </p>
      </div>
    </div>
  );
}
