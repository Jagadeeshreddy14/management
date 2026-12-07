"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Boxes,
  RotateCcw,
  Users,
  Settings,
  Wifi,
  WifiOff,
  RefreshCw,
  Store,
  LogOut,
  Menu,
  X,
  Download,
  Truck,
  ShoppingBag,
  ScanBarcode,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import {
  canAccessRoute,
  getDefaultRouteForRole,
  getRoleLabel,
  hasPermission,
  type Permission,
} from "@/lib/rbac";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: Permission;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, permission: "dashboard:view" },
  { href: "/pos", label: "POS Billing", icon: ShoppingCart, permission: "pos:bill" },
  { href: "/scan", label: "Express Scan", icon: ScanBarcode, permission: "pos:bill" },
  { href: "/pos/returns", label: "Returns", icon: RotateCcw, permission: "pos:return" },
  { href: "/products", label: "Products", icon: Package, permission: "products:view" },
  { href: "/inventory", label: "Inventory", icon: Boxes, permission: "inventory:view" },
  { href: "/delivery", label: "Delivery", icon: Truck, permission: "delivery:view" },
  { href: "/shop", label: "Online Shop", icon: ShoppingBag, permission: "storefront:view" },
  { href: "/stores", label: "Stores", icon: Store, permission: "settings:view" },
  { href: "/staff", label: "Staff", icon: Users, permission: "staff:view" },
  { href: "/settings", label: "Settings", icon: Settings, permission: "settings:view" },
];

const MOBILE_NAV_HREFS = ["/", "/pos", "/inventory", "/delivery"];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    business,
    branches,
    activeStoreId,
    loading,
    isOnline,
    pendingSyncCount,
    lastSyncMessage,
    setActiveStoreId,
    setOnline,
    refreshSession,
    refreshQueueCount,
    runAutoSync,
    logout,
  } = useAppStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<Event & { prompt?: () => Promise<void> } | null>(null);

  const isAuthPage =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/initial-admin-setup";
  const isPublicShopPage = pathname === "/shop";

  useEffect(() => {
    refreshSession();
    refreshQueueCount();

    if ("serviceWorker" in navigator) {
      if (process.env.NODE_ENV === "production") {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
      } else {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => regs.forEach((r) => r.unregister()))
          .catch(() => {});
      }
    }

    const handleOnline = () => {
      setOnline(true);
      runAutoSync();
    };
    const handleOffline = () => setOnline(false);

    const handleInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as Event & { prompt?: () => Promise<void> });
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
    };
  }, [refreshSession, refreshQueueCount, setOnline, runAutoSync]);

  useEffect(() => {
    if (!loading && !user && !isAuthPage && !isPublicShopPage) {
      router.replace(pathname === "/" ? "/shop" : "/login");
      return;
    }
    if (!loading && user && !isAuthPage && !canAccessRoute(user.role, pathname)) {
      router.replace(getDefaultRouteForRole(user.role));
    }
  }, [loading, user, isAuthPage, isPublicShopPage, pathname, router]);

  if (isAuthPage) {
    return (
      <div key={pathname} className="kp-page-enter min-h-screen">
        {children}
      </div>
    );
  }

  if (!user && isPublicShopPage) {
    return (
      <div key={pathname} className="min-h-screen bg-[#f7f6ef] text-[#202820]">
        {children}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-teal-700 border-t-transparent" />
          <p className="text-sm font-medium text-slate-600">Loading KiranaPro workspace…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-teal-700 border-t-transparent" />
          <p className="text-sm font-medium text-slate-600">Loading KiranaPro workspace…</p>
        </div>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => hasPermission(user.role, item.permission));
  const activeNavHref = visibleNav
    .filter((item) =>
      item.href === "/"
        ? pathname === "/"
        : pathname === item.href || pathname.startsWith(`${item.href}/`)
    )
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const mobileNavItems = visibleNav.filter((item) => MOBILE_NAV_HREFS.includes(item.href));
  const accessibleBranches =
    user.role === "shop_owner" || user.role === "super_admin"
      ? branches
      : branches.filter((b) => user.storeIds.includes(b.id));

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await runAutoSync();
    } finally {
      setSyncing(false);
    }
  };

  // Keep the customer storefront navigation separate from the Admin workspace.
  if (user.role === "customer") {
    return (
      <div key={pathname} className="min-h-screen bg-[#f7f6ef] text-[#202820]">
        {children}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 lg:flex-row">
      {/* Desktop / Laptop Sidebar (1024px+) */}
      <aside
        className={`no-print sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[#294a37] bg-[#173b2b] text-white transition-[width] duration-200 lg:flex ${
          sidebarCollapsed ? "lg:w-[76px]" : "lg:w-64"
        }`}
      >
        <div className={`flex h-16 items-center gap-3 border-b border-white/10 ${sidebarCollapsed ? "justify-center px-2" : "px-5"}`}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e5f0df] font-bold text-[#184d32] shadow-sm">
            K
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">
                {business?.name || "KiranaPro"}
              </div>
              <div className="text-[11px] font-medium text-[#c2d7c5]">
                Everyday retail, in control
              </div>
            </div>
          )}
        </div>

        <nav aria-label="Primary navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = item.href === activeNavHref;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={sidebarCollapsed ? item.label : undefined}
                className={`kp-nav-link flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-[#f3f4e9] text-[#173b2b] shadow-sm"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {!sidebarCollapsed && <span>{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className={`rounded-xl border border-white/10 bg-white/5 p-3 ${sidebarCollapsed ? "flex justify-center" : ""}`}>
            {!sidebarCollapsed && (
              <>
                <div className="truncate text-xs font-semibold text-white">{user.name}</div>
                <div className="text-[11px] text-[#c2d7c5]">{getRoleLabel(user.role)}</div>
              </>
            )}
            <button
              type="button"
              title={sidebarCollapsed ? "Sign out" : undefined}
              aria-label={sidebarCollapsed ? "Sign out" : undefined}
              onClick={async () => {
                await logout();
                router.replace("/login");
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg border border-white/20 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/10 ${
                sidebarCollapsed ? "" : "mt-2.5 w-full"
              }`}
            >
              <LogOut className="h-3.5 w-3.5" />
              {!sidebarCollapsed && "Sign Out"}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
        {/* Top Utility Header */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-slate-200 bg-[#fffefa]/95 px-3 backdrop-blur-xs sm:px-5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-expanded={mobileMenuOpen}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!sidebarCollapsed}
              className="hidden rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 lg:inline-flex"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-700 text-xs font-bold text-white">
                K
              </span>
              <span className="max-w-[140px] truncate text-sm font-bold text-slate-900">
                {business?.name || "KiranaPro"}
              </span>
            </div>

            {/* Multi-branch switcher */}
            {accessibleBranches.length > 0 && (
              <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 sm:flex">
                <Store className="h-3.5 w-3.5 text-teal-700" />
                <select
                  value={activeStoreId}
                  onChange={(e) => setActiveStoreId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 outline-none"
                  aria-label="Select store branch"
                >
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {installPrompt?.prompt && (
              <button
                type="button"
                onClick={() => installPrompt.prompt?.()}
                className="hidden items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 sm:inline-flex"
              >
                <Download className="h-3.5 w-3.5" />
                Install App
              </button>
            )}

            {/* Offline / Sync status pill */}
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncing || !isOnline}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                !isOnline
                  ? "bg-amber-100 text-amber-800"
                  : pendingSyncCount > 0
                  ? "bg-blue-100 text-blue-800 hover:bg-blue-200"
                  : "bg-emerald-50 text-emerald-700"
              }`}
              title={
                isOnline
                  ? pendingSyncCount > 0
                    ? "Click to sync offline bills now"
                    : "Online & synced"
                  : "Offline mode: bills saved locally"
              }
            >
              {!isOnline ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : pendingSyncCount > 0 ? (
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              ) : (
                <Wifi className="h-3.5 w-3.5" />
              )}
              <span>
                {!isOnline
                  ? "Offline"
                  : pendingSyncCount > 0
                  ? `Sync (${pendingSyncCount})`
                  : "Online"}
              </span>
            </button>

            {hasPermission(user.role, "pos:bill") && pathname !== "/pos" && (
              <Link
                href="/pos"
                className="kp-action inline-flex items-center gap-1.5 rounded-lg bg-teal-800 px-3 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-900"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Bill</span>
                <span className="sm:hidden">POS</span>
              </Link>
            )}
          </div>
        </header>

        {lastSyncMessage && (
          <div className="no-print border-b border-blue-200 bg-blue-50 px-4 py-2 text-xs font-medium text-blue-800">
            {lastSyncMessage}
          </div>
        )}

        <main
          key={pathname}
          className="kp-page-enter mx-auto w-full max-w-[1440px] flex-1 p-3 sm:p-5"
        >
          {children}
        </main>
      </div>

      {/* Mobile / Tablet Slide-over Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="kp-modal-enter relative z-10 flex w-72 max-w-[82vw] flex-col bg-[#173b2b] text-white shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
              <span className="font-bold text-white">{business?.name || "KiranaPro"}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-white/75 hover:bg-white/10 hover:text-white"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {accessibleBranches.length > 0 && (
              <div className="border-b border-white/10 p-3">
                <label className="mb-1 block text-[11px] font-semibold uppercase text-[#c2d7c5]">
                  Active Branch
                </label>
                <select
                  value={activeStoreId}
                  onChange={(e) => setActiveStoreId(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800"
                >
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <nav aria-label="Primary navigation" className="flex-1 space-y-1 overflow-y-auto p-3">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = item.href === activeNavHref;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`kp-nav-link flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                      active
                        ? "bg-[#f3f4e9] text-[#173b2b]"
                        : "text-white/75 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-white/10 p-3">
              <div className="mb-2 text-xs font-semibold text-white">
                {user.name} · {getRoleLabel(user.role)}
              </div>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  setMobileMenuOpen(false);
                  router.replace("/login");
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation (320-1023px) */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex h-15 items-center justify-around border-t border-slate-200 bg-[#fffefa] lg:hidden">
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = item.href === activeNavHref;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`kp-nav-link flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-semibold ${
                active ? "text-teal-700" : "text-slate-500"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{item.label.split(" ")[0]}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-expanded={mobileMenuOpen}
          aria-label="Open all navigation links"
          className="flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-semibold text-slate-500 hover:text-teal-700"
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
