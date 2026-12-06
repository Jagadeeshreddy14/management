"use client";

import { useEffect, useState } from "react";
import { Shield, CheckCircle2, Ban, UserCheck, Activity } from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { getRoleLabel, hasPermission } from "@/lib/rbac";
import type { AuditLog, SafeUser, StoreBranch, UserRole } from "@/types/domain";

export default function StaffPage() {
  const { user } = useAppStore();
  const [staff, setStaff] = useState<SafeUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [branches, setBranches] = useState<StoreBranch[]>([]);
  const [message, setMessage] = useState("");

  const canManage = user ? hasPermission(user.role, "staff:manage") : false;

  const loadStaff = async () => {
    const res = await fetch("/api/staff", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setStaff(data.staff ?? []);
      setAuditLogs(data.auditLogs ?? []);
      setBranches(data.branches ?? []);
    }
  };

  useEffect(() => {
    loadStaff();
  }, []);

  const handleAction = async (
    userId: string,
    action: "approve" | "disable" | "enable" | "update_role",
    role?: UserRole
  ) => {
    setMessage("");
    const res = await fetch("/api/staff/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, action, role }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error || "Action failed");
      return;
    }
    setMessage(`Updated ${data.user.name} (${data.user.status}).`);
    await loadStaff();
  };

  const pendingStaff = staff.filter((s) => s.status === "pending_approval");
  const activeOrDisabled = staff.filter((s) => s.status !== "pending_approval");

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-teal-700">
          People &amp; access
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Staff, Roles &amp; Approvals
        </h1>
        <p className="mt-1 text-xs text-slate-500 sm:text-sm">
          Approve newly registered staff, assign branch roles &amp; inspect activity logs
        </p>
      </div>

      {message && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">
          {message}
        </div>
      )}

      {/* Pending Approvals */}
      {pendingStaff.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/70 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-amber-900">
            <UserCheck className="h-4 w-4" />
            Pending Owner Approvals ({pendingStaff.length})
          </div>
          <div className="space-y-2">
            {pendingStaff.map((s) => (
              <div
                key={s.id}
                className="kp-motion-card flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white p-3 text-xs"
              >
                <div>
                  <div className="font-bold text-slate-900">
                    {s.name} · {getRoleLabel(s.role)}
                  </div>
                  <div className="text-slate-500">
                    {s.email} · {s.phone}
                  </div>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleAction(s.id, "approve")}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction(s.id, "disable")}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700"
                    >
                      <Ban className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Staff Directory */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <Shield className="h-4 w-4 text-teal-700" />
          <h2 className="text-sm font-bold text-slate-900">Team Members</h2>
        </div>

        <div className="space-y-2.5">
          {activeOrDisabled.map((member) => (
            <div
              key={member.id}
              className="kp-motion-card flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900">{member.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      member.status === "active"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-700"
                    }`}
                  >
                    {member.status}
                  </span>
                </div>
                <div className="mt-0.5 text-slate-500">
                  {member.email} · {member.phone} · Branches:{" "}
                  {member.storeIds
                    .map((id) => branches.find((b) => b.id === id)?.code || id)
                    .join(", ")}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canManage ? (
                  <>
                    <select
                      value={member.role}
                      disabled={member.id === user?.id}
                      onChange={(e) =>
                        handleAction(
                          member.id,
                          "update_role",
                          e.target.value as UserRole
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                    >
                      <option value="shop_owner">Shop Owner</option>
                      <option value="store_manager">Store Manager</option>
                      <option value="cashier">Cashier</option>
                      <option value="inventory_staff">Inventory Staff</option>
                      <option value="purchase_staff">Purchase Staff</option>
                      <option value="accountant">Accountant</option>
                      <option value="delivery_person">Delivery Person</option>
                    </select>

                    {member.id !== user?.id && (
                      <button
                        type="button"
                        onClick={() =>
                          handleAction(
                            member.id,
                            member.status === "active" ? "disable" : "enable"
                          )
                        }
                        className={`rounded-lg px-3 py-1.5 font-semibold ${
                          member.status === "active"
                            ? "border border-rose-200 bg-rose-50 text-rose-700"
                            : "bg-emerald-600 text-white"
                        }`}
                      >
                        {member.status === "active" ? "Disable" : "Enable"}
                      </button>
                    )}
                  </>
                ) : (
                  <span className="rounded-lg bg-white px-2.5 py-1 font-semibold text-slate-700 ring-1 ring-slate-200">
                    {getRoleLabel(member.role)}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Audit Logs */}
      {auditLogs.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center gap-2">
            <Activity className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-bold text-slate-900">
              Login &amp; Activity Audit Logs
            </h2>
          </div>
          <div className="max-h-72 space-y-1.5 overflow-y-auto text-xs">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="kp-motion-card flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
              >
                <div>
                  <span className="font-bold text-slate-800">{log.action}</span> ·{" "}
                  <span className="text-slate-700">{log.details}</span>
                </div>
                <span className="text-[11px] text-slate-500">
                  {log.userName} · {new Date(log.createdAt).toLocaleString("en-IN")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
