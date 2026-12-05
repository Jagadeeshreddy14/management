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
  | "sync:manage";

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
  ],
  cashier: [
    "dashboard:view",
    "pos:bill",
    "pos:discount",
    "pos:return",
    "products:view",
    "inventory:view",
    "sync:manage",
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
  accountant: ["dashboard:view", "products:view", "inventory:view", "audit:view", "settings:view"],
  delivery_person: ["dashboard:view"],
  customer: [],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function getRoleLabel(role: UserRole): string {
  const labels: Record<UserRole, string> = {
    super_admin: "Super Admin",
    shop_owner: "Shop Owner",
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

export function isOwnerOrAdmin(role: UserRole): boolean {
  return role === "super_admin" || role === "shop_owner";
}
