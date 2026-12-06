import type { UserRole } from "@/types/domain";

export type Permission =
  | "dashboard:view"
  | "pos:bill"
  | "pos:discount"
  | "pos:return"
  | "products:view"
  | "products:write"
  | "inventory:view"
  | "inventory:adjust"
  | "inventory:transfer"
  | "staff:view"
  | "staff:manage"
  | "settings:view"
  | "settings:manage"
  | "audit:view"
  | "sync:manage"
  | "delivery:view"
  | "delivery:assign"
  | "delivery:execute"
  | "storefront:view"
  | "storefront:order";

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  super_admin: [
    "dashboard:view",
    "pos:bill",
    "pos:discount",
    "pos:return",
    "products:view",
    "products:write",
    "inventory:view",
    "inventory:adjust",
    "inventory:transfer",
    "staff:view",
    "staff:manage",
    "settings:view",
    "settings:manage",
    "audit:view",
    "sync:manage",
    "delivery:view",
    "delivery:assign",
    "delivery:execute",
    "storefront:view",
  ],
  shop_owner: [
    "dashboard:view",
    "pos:bill",
    "pos:discount",
    "pos:return",
    "products:view",
    "products:write",
    "inventory:view",
    "inventory:adjust",
    "inventory:transfer",
    "staff:view",
    "staff:manage",
    "settings:view",
    "settings:manage",
    "audit:view",
    "sync:manage",
    "delivery:view",
    "delivery:assign",
    "delivery:execute",
    "storefront:view",
  ],
  store_manager: [
    "dashboard:view",
    "pos:bill",
    "pos:discount",
    "pos:return",
    "products:view",
    "products:write",
    "inventory:view",
    "inventory:adjust",
    "inventory:transfer",
    "staff:view",
    "settings:view",
    "sync:manage",
    "delivery:view",
    "delivery:assign",
    "storefront:view",
  ],
  cashier: [
    "dashboard:view",
    "pos:bill",
    "pos:discount",
    "pos:return",
    "products:view",
    "inventory:view",
    "sync:manage",
    "delivery:view",
  ],
  inventory_staff: [
    "dashboard:view",
    "products:view",
    "products:write",
    "inventory:view",
    "inventory:adjust",
    "inventory:transfer",
  ],
  purchase_staff: ["dashboard:view", "products:view", "inventory:view"],
  accountant: [
    "dashboard:view",
    "products:view",
    "inventory:view",
    "audit:view",
    "settings:view",
    "delivery:view",
  ],
  delivery_person: ["delivery:view", "delivery:execute"],
  customer: ["storefront:view", "storefront:order"],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function isPortalLoginRole(
  role: UserRole | undefined
): role is "shop_owner" | "customer" {
  return role === "shop_owner" || role === "customer";
}

export function getRoleLabel(role: UserRole): string {
  const labels: Record<UserRole, string> = {
    super_admin: "Super Admin",
    shop_owner: "Admin",
    store_manager: "Store Manager",
    cashier: "Cashier",
    inventory_staff: "Inventory Staff",
    purchase_staff: "Purchase Staff",
    accountant: "Accountant",
    delivery_person: "Delivery Person",
    customer: "Customer",
  };
  return labels[role] ?? role;
}

export function getDefaultRouteForRole(role: UserRole): string {
  switch (role) {
    case "cashier":
      return "/pos";
    case "inventory_staff":
      return "/inventory";
    case "purchase_staff":
      return "/products";
    case "delivery_person":
      return "/delivery";
    case "customer":
      return "/shop";
    case "super_admin":
    case "shop_owner":
    case "store_manager":
    case "accountant":
    default:
      return "/";
  }
}

export function canAccessRoute(role: UserRole, pathname: string): boolean {
  if (
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/initial-admin-setup"
  ) return true;
  if (pathname === "/") return hasPermission(role, "dashboard:view");
  if (pathname.startsWith("/pos/returns")) return hasPermission(role, "pos:return");
  if (pathname.startsWith("/pos")) return hasPermission(role, "pos:bill");
  if (pathname.startsWith("/scan")) return hasPermission(role, "pos:bill");
  if (pathname.startsWith("/products")) return hasPermission(role, "products:view");
  if (pathname.startsWith("/inventory")) return hasPermission(role, "inventory:view");
  if (pathname.startsWith("/staff")) return hasPermission(role, "staff:view");
  if (pathname.startsWith("/stores")) return hasPermission(role, "settings:view") || hasPermission(role, "staff:view");
  if (pathname.startsWith("/settings")) return hasPermission(role, "settings:view");
  if (pathname.startsWith("/delivery")) return hasPermission(role, "delivery:view");
  if (pathname.startsWith("/shop")) return hasPermission(role, "storefront:view");
  return true;
}

export function isOwnerOrAdmin(role: UserRole): boolean {
  return role === "super_admin" || role === "shop_owner";
}
