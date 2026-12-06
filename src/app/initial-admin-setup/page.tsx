"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/lib/client/session-store";

export default function InitialAdminSetupPage() {
  const router = useRouter();
  const refreshSession = useAppStore((state) => state.refreshSession);
  const [setupRequired, setSetupRequired] = useState(false);
  const [setupChecked, setSetupChecked] = useState(false);
  const [setupCheckFailed, setSetupCheckFailed] = useState(false);
  const [setupKey, setSetupKey] = useState("");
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
      .then((response) =>
        response.ok ? response.json() : Promise.reject(new Error("Setup check failed"))
      )
      .then((data) => {
        if (active) setSetupRequired(Boolean(data.setupRequired));
      })
      .catch(() => {
        if (active) setSetupCheckFailed(true);
      })
      .finally(() => {
        if (active) setSetupChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/bootstrap-admin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-bootstrap-key": setupKey,
        },
        body: JSON.stringify({
          name,
          email,
          phone,
          password,
          businessName,
          businessAddress,
          businessCity,
          businessState,
          businessPincode,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.details?.join(", ") || data.error || "Admin setup failed.");
        return;
      }

      setSetupKey("");
      await refreshSession();
      router.replace("/");
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-700">KiranaPro</p>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">One-time Admin initialization</h1>
        <p className="mt-2 text-sm text-slate-600">
          This protected setup is only for a new workspace. Customer registration remains the only public signup.
        </p>

        {!setupChecked ? (
          <p role="status" className="mt-6 text-sm text-slate-600">Checking workspace setup…</p>
        ) : setupCheckFailed ? (
          <p role="alert" className="mt-6 text-sm text-red-700">
            Could not check workspace setup. Please try again later.
          </p>
        ) : !setupRequired ? (
          <div className="mt-6">
            <p role="status" className="text-sm text-slate-700">
              This workspace is already initialized. Admin accounts cannot be created through this setup again.
            </p>
            <Link href="/login" className="mt-4 inline-block text-sm font-semibold text-teal-700 hover:underline">
              Go to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="bootstrap-key" className="mb-1 block text-sm font-semibold text-slate-700">
                One-time setup key
              </label>
              <input
                id="bootstrap-key"
                type="password"
                autoComplete="off"
                required
                value={setupKey}
                onChange={(event) => setSetupKey(event.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
              />
              <p className="mt-1 text-xs text-slate-500">
                Use the ADMIN_BOOTSTRAP_KEY configured in your Render environment.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="admin-name" className="mb-1 block text-sm font-semibold text-slate-700">Admin name</label>
                <input id="admin-name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
              <div>
                <label htmlFor="admin-email" className="mb-1 block text-sm font-semibold text-slate-700">Admin email</label>
                <input id="admin-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
              <div>
                <label htmlFor="admin-phone" className="mb-1 block text-sm font-semibold text-slate-700">Admin mobile</label>
                <input id="admin-phone" type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" required value={phone} onChange={(event) => setPhone(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
              <div>
                <label htmlFor="admin-password" className="mb-1 block text-sm font-semibold text-slate-700">Admin password</label>
                <input id="admin-password" type="password" autoComplete="new-password" minLength={6} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="business-name" className="mb-1 block text-sm font-semibold text-slate-700">Shop / business name</label>
                <input id="business-name" required minLength={2} maxLength={120} value={businessName} onChange={(event) => setBusinessName(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="business-address" className="mb-1 block text-sm font-semibold text-slate-700">Business address</label>
                <input id="business-address" required minLength={5} maxLength={240} value={businessAddress} onChange={(event) => setBusinessAddress(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
              <div>
                <label htmlFor="business-city" className="mb-1 block text-sm font-semibold text-slate-700">City</label>
                <input id="business-city" required minLength={2} maxLength={80} value={businessCity} onChange={(event) => setBusinessCity(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
              <div>
                <label htmlFor="business-state" className="mb-1 block text-sm font-semibold text-slate-700">State</label>
                <input id="business-state" required minLength={2} maxLength={80} value={businessState} onChange={(event) => setBusinessState(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
              <div>
                <label htmlFor="business-pincode" className="mb-1 block text-sm font-semibold text-slate-700">6-digit PIN code</label>
                <input id="business-pincode" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={businessPincode} onChange={(event) => setBusinessPincode(event.target.value.replace(/\D/g, "").slice(0, 6))} className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600" />
              </div>
            </div>

            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? "Initializing…" : "Create initial Admin"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
