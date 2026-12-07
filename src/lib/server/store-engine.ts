import crypto from "node:crypto";
import type {
  AuditLog,
  Business,
  DeliveryOrder,
  DeliveryOrderStatus,
  Product,
  ReturnRecord,
  SafeUser,
  SaleLineItem,
  SaleRecord,
  StockBatch,
  StockMovement,
  StoreBranch,
  StoreInventory,
  UserAccount,
  UserRole,
} from "@/types/domain";
import type { DatabaseState } from "@/lib/server/seed";
import { calculateBillTotals, calculateLineAmounts } from "@/lib/money";
import { HttpError, hashPassword, toSafeUser, verifyPassword } from "@/lib/server/auth";
import {
  getDeliveryRadiusKm,
  getDistanceKm,
  isDeliveryLocationServiceable,
} from "@/lib/delivery-coverage";
import {
  calculateCouponDiscountPaise,
  getStorefrontCoupons,
} from "@/lib/storefront-promotions";
import { getRoleLabel, hasPermission } from "@/lib/rbac";
import { verifyPaymentProofToken } from "@/lib/server/payments";

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

export function appendAudit(
  state: DatabaseState,
  params: {
    businessId: string;
    storeId?: string;
    user: Pick<SafeUser, "id" | "name" | "role">;
    action: string;
    entity: string;
    entityId?: string;
    details: string;
  }
): void {
  const entry: AuditLog = {
    id: uid("aud"),
    businessId: params.businessId,
    storeId: params.storeId,
    userId: params.user.id,
    userName: params.user.name,
    userRole: params.user.role,
    action: params.action,
    entity: params.entity,
    entityId: params.entityId,
    details: params.details,
    createdAt: new Date().toISOString(),
  };
  state.auditLogs.unshift(entry);
  if (state.auditLogs.length > 500) {
    state.auditLogs = state.auditLogs.slice(0, 500);
  }
}

export function authenticateUser(
  state: DatabaseState,
  identifier: string,
  password: string,
  expectedRole?: UserRole
): SafeUser {
  const clean = identifier.trim().toLowerCase();
  const user = state.users.find(
    (u) => u.email.toLowerCase() === clean || u.phone === identifier.trim()
  );
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new HttpError(401, "Invalid email/mobile or password");
  }
  if (expectedRole && user.role !== expectedRole) {
    throw new HttpError(
      403,
      `Role mismatch: this account is registered as ${getRoleLabel(user.role)}, not ${getRoleLabel(expectedRole)}`
    );
  }
  if (user.status === "pending_approval") {
    throw new HttpError(403, "Your account is awaiting shop owner approval");
  }
  if (user.status === "disabled") {
    throw new HttpError(403, "This account has been disabled by the owner");
  }
  user.lastLoginAt = new Date().toISOString();
  appendAudit(state, {
    businessId: user.businessId,
    storeId: user.defaultStoreId,
    user,
    action: "USER_LOGIN",
    entity: "user",
    entityId: user.id,
    details: `${user.name} (${user.role}) logged in`,
  });
  return toSafeUser(user);
}

export function authenticateGoogleUser(
  state: DatabaseState,
  email: string
): UserAccount {
  const cleanEmail = email.trim().toLowerCase();
  const user = state.users.find(
    (candidate) => candidate.email.trim().toLowerCase() === cleanEmail
  );
  if (!user) {
    throw new HttpError(
      401,
      "No KiranaPro account is linked to this Google email. Register first."
    );
  }
  if (user.status === "pending_approval") {
    throw new HttpError(403, "Your account is awaiting shop owner approval");
  }
  if (user.status === "disabled") {
    throw new HttpError(403, "This account has been disabled by the owner");
  }

  user.lastLoginAt = new Date().toISOString();
  appendAudit(state, {
    businessId: user.businessId,
    storeId: user.defaultStoreId,
    user,
    action: "USER_LOGIN",
    entity: "user",
    entityId: user.id,
    details: `${user.name} (${user.role}) logged in with Google`,
  });
  return user;
}

export function registerUserAccount(
  state: DatabaseState,
  input: {
    name: string;
    email: string;
    phone: string;
    password: string;
    role: UserRole;
    businessName?: string;
    businessAddress?: string;
    businessCity?: string;
    businessState?: string;
    businessPincode?: string;
    vehicleNumber?: string;
    storeId?: string;
  }
): SafeUser {
  const exists = state.users.some(
    (u) => u.email.toLowerCase() === input.email.trim().toLowerCase()
  );
  if (exists) {
    throw new HttpError(409, "An account with this email already exists");
  }
  if (state.businesses.length === 0 && input.role !== "shop_owner") {
    throw new HttpError(400, "Create the first shop owner account to set up this website");
  }

  const now = new Date().toISOString();

  if (input.role === "shop_owner") {
    const businessAddress = input.businessAddress?.trim();
    const businessCity = input.businessCity?.trim();
    const businessState = input.businessState?.trim();
    const businessPincode = input.businessPincode?.trim();
    if (
      !businessAddress ||
      !businessCity ||
      !businessState ||
      !businessPincode ||
      !/^\d{6}$/.test(businessPincode)
    ) {
      throw new HttpError(400, "Enter the business address, city, state, and 6-digit PIN code");
    }

    const businessId = uid("biz");
    const storeId = uid("store");
    const biz: Business = {
      id: businessId,
      name: input.businessName || `${input.name}'s Kirana Store`,
      address: businessAddress,
      city: businessCity,
      state: businessState,
      pincode: businessPincode,
      phone: input.phone,
      email: input.email,
      taxPricingMode: "inclusive",
      invoicePrefix: "KP",
      nextInvoiceSequence: 1001,
      defaultPaperSize: "80mm",
      receiptFooter: "Thank you for shopping with us!",
      createdAt: now,
      updatedAt: now,
    };
    const branch: StoreBranch = {
      id: storeId,
      businessId,
      name: "Main Branch",
      code: "MAIN-01",
      address: biz.address,
      phone: input.phone,
      operatingHours: "06:30 - 22:30",
      isPrimary: true,
      isActive: true,
      acceptsOrders: true,
      onlineOrderingEnabled: true,
      deliverySettings: {
        radiusKm: 20,
        minOrderAmountPaise: 19900,
        baseDeliveryFeePaise: 2000,
        perKmFeePaise: 200,
        freeDeliveryAbovePaise: 50000,
      },
      restrictDeliveryToZipcodes: true,
      serviceableZipcodes: [
        {
          code: biz.pincode,
          areaName: `${biz.city}, ${biz.state}`,
          deliveryChargePaise: 2500,
          isActive: true,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    const owner: UserAccount = {
      id: uid("usr"),
      businessId,
      storeIds: [storeId],
      defaultStoreId: storeId,
      name: input.name,
      email: input.email.trim().toLowerCase(),
      phone: input.phone,
      role: "shop_owner",
      status: "active",
      passwordHash: hashPassword(input.password),
      approvedBy: "self_registration",
      approvedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    state.businesses.push(biz);
    state.stores.push(branch);
    state.users.push(owner);
    appendAudit(state, {
      businessId,
      storeId,
      user: owner,
      action: "OWNER_REGISTERED",
      entity: "business",
      entityId: businessId,
      details: `New shop "${biz.name}" registered by ${owner.name}`,
    });
    return toSafeUser(owner);
  }

  // Staff / delivery / customer registrations attach to the first available business.
  const targetBiz = state.businesses[0];
  if (!targetBiz) {
    throw new HttpError(400, "No active business found");
  }
  const bizStores = state.stores.filter((s) => s.businessId === targetBiz.id);
  const storeId =
    input.storeId && bizStores.some((s) => s.id === input.storeId)
      ? input.storeId
      : bizStores[0]?.id || "";

  const isCustomer = input.role === "customer";
  const newUser: UserAccount = {
    id: uid("usr"),
    businessId: targetBiz.id,
    storeIds: storeId ? [storeId] : [],
    defaultStoreId: storeId,
    name: input.name,
    email: input.email.trim().toLowerCase(),
    phone: input.phone,
    role: input.role,
    status: isCustomer ? "active" : "pending_approval",
    vehicleNumber:
      input.role === "delivery_person" ? input.vehicleNumber?.trim() || undefined : undefined,
    passwordHash: hashPassword(input.password),
    createdAt: now,
    updatedAt: now,
  };
  state.users.push(newUser);
  if (isCustomer) {
    state.customers.push({
      id: newUser.id,
      businessId: targetBiz.id,
      name: newUser.name,
      phone: newUser.phone,
      email: newUser.email,
      creditLimitPaise: 200000,
      outstandingUdhaarPaise: 0,
      loyaltyPoints: 0,
      totalPurchasesPaise: 0,
      createdAt: now,
    });
  }
  appendAudit(state, {
    businessId: targetBiz.id,
    storeId,
    user: newUser,
    action: "STAFF_REGISTERED",
    entity: "user",
    entityId: newUser.id,
    details: `${newUser.name} registered as ${newUser.role} (${newUser.status})`,
  });
  return toSafeUser(newUser);
}

export function upsertProductInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    id?: string;
    name: string;
    sku: string;
    barcode: string;
    categoryId: string;
    brand: string;
    purchasePricePaise: number;
    sellingPricePaise: number;
    wholesalePricePaise: number;
    mrpPaise: number;
    gstRatePercent: number;
    hsnCode: string;
    unit: Product["unit"];
    minStock: number;
    imageUrl?: string;
    isActive: boolean;
    trackBatches: boolean;
    discountPercent: number;
    variants: Array<{
      id?: string;
      label: string;
      packSize: string;
      sku: string;
      barcode: string;
      purchasePricePaise: number;
      sellingPricePaise: number;
      wholesalePricePaise: number;
      mrpPaise: number;
    }>;
    openingStock?: number;
    storeId?: string;
    batchNo?: string;
    mfgDate?: string;
    expiryDate?: string;
  }
): Product {
  const now = new Date().toISOString();
  const category = state.categories.find(
    (c) => c.id === input.categoryId && c.businessId === user.businessId
  );
  const categoryName = category?.name || "General Groceries";

  // Check duplicate SKU/barcode within business
  const conflict = state.products.find(
    (p) =>
      p.businessId === user.businessId &&
      !p.deletedAt &&
      p.id !== input.id &&
      (p.sku.toLowerCase() === input.sku.toLowerCase() || p.barcode === input.barcode)
  );
  if (conflict) {
    throw new HttpError(409, `Duplicate SKU or barcode already used by "${conflict.name}"`);
  }

  if (input.id) {
    const existing = state.products.find(
      (p) => p.id === input.id && p.businessId === user.businessId && !p.deletedAt
    );
    if (!existing) throw new HttpError(404, "Product not found");

    if (
      existing.sellingPricePaise !== input.sellingPricePaise ||
      existing.mrpPaise !== input.mrpPaise
    ) {
      existing.priceHistory.unshift({
        id: uid("ph"),
        changedAt: now,
        changedBy: user.name,
        oldSellingPricePaise: existing.sellingPricePaise,
        newSellingPricePaise: input.sellingPricePaise,
        oldMrpPaise: existing.mrpPaise,
        newMrpPaise: input.mrpPaise,
      });
    }

    existing.name = input.name;
    existing.sku = input.sku;
    existing.barcode = input.barcode;
    existing.categoryId = input.categoryId;
    existing.categoryName = categoryName;
    existing.brand = input.brand;
    existing.purchasePricePaise = input.purchasePricePaise;
    existing.sellingPricePaise = input.sellingPricePaise;
    existing.wholesalePricePaise = input.wholesalePricePaise;
    existing.mrpPaise = input.mrpPaise;
    existing.gstRatePercent = input.gstRatePercent;
    existing.hsnCode = input.hsnCode;
    existing.unit = input.unit;
    existing.minStock = input.minStock;
    existing.imageUrl = input.imageUrl;
    existing.isActive = input.isActive;
    existing.trackBatches = input.trackBatches;
    existing.discountPercent = input.discountPercent;
    existing.variants = input.variants.map((v) => ({
      ...v,
      id: v.id || uid("var"),
    }));
    existing.updatedAt = now;

    appendAudit(state, {
      businessId: user.businessId,
      user,
      action: "PRODUCT_UPDATED",
      entity: "product",
      entityId: existing.id,
      details: `Updated product ${existing.name} (${existing.sku})`,
    });
    return existing;
  }

  const product: Product = {
    id: uid("prod"),
    businessId: user.businessId,
    name: input.name,
    sku: input.sku,
    barcode: input.barcode,
    categoryId: input.categoryId,
    categoryName,
    brand: input.brand,
    purchasePricePaise: input.purchasePricePaise,
    sellingPricePaise: input.sellingPricePaise,
    wholesalePricePaise: input.wholesalePricePaise,
    mrpPaise: input.mrpPaise,
    gstRatePercent: input.gstRatePercent,
    hsnCode: input.hsnCode,
    unit: input.unit,
    minStock: input.minStock,
    imageUrl: input.imageUrl,
    isActive: input.isActive,
    trackBatches: input.trackBatches,
    discountPercent: input.discountPercent,
    variants: input.variants.map((v) => ({ ...v, id: v.id || uid("var") })),
    priceHistory: [],
    createdAt: now,
    updatedAt: now,
  };
  state.products.push(product);

  const bizStores = state.stores.filter((s) => s.businessId === user.businessId);
  const targetStoreId = input.storeId || user.defaultStoreId || bizStores[0]?.id;

  for (const s of bizStores) {
    const qty = s.id === targetStoreId ? input.openingStock ?? 0 : 0;
    const inv: StoreInventory = {
      id: uid("inv"),
      businessId: user.businessId,
      storeId: s.id,
      productId: product.id,
      quantity: qty,
      reservedQuantity: 0,
      updatedAt: now,
    };
    state.inventory.push(inv);

    if (qty > 0) {
      let batchId: string | undefined;
      let batchNo: string | undefined;
      if (product.trackBatches || input.batchNo || input.expiryDate) {
        batchId = uid("batch");
        batchNo = input.batchNo || `OP-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}`;
        state.batches.push({
          id: batchId,
          businessId: user.businessId,
          storeId: s.id,
          productId: product.id,
          batchNo,
          mfgDate: input.mfgDate,
          expiryDate: input.expiryDate,
          quantity: qty,
          purchasePricePaise: product.purchasePricePaise,
          receivedAt: now,
        });
      }
      state.movements.unshift({
        id: uid("mov"),
        businessId: user.businessId,
        storeId: s.id,
        productId: product.id,
        productName: product.name,
        batchId,
        batchNo,
        movementType: "opening",
        quantityDelta: qty,
        balanceAfter: qty,
        reason: "Opening stock on product creation",
        performedBy: user.name,
        createdAt: now,
      });
    }
  }

  appendAudit(state, {
    businessId: user.businessId,
    storeId: targetStoreId,
    user,
    action: "PRODUCT_CREATED",
    entity: "product",
    entityId: product.id,
    details: `Added product ${product.name} (${product.sku})`,
  });

  return product;
}

function getOrCreateInventoryRecord(
  state: DatabaseState,
  businessId: string,
  storeId: string,
  productId: string
): StoreInventory {
  let record = state.inventory.find(
    (i) => i.businessId === businessId && i.storeId === storeId && i.productId === productId
  );
  if (!record) {
    record = {
      id: uid("inv"),
      businessId,
      storeId,
      productId,
      quantity: 0,
      reservedQuantity: 0,
      updatedAt: new Date().toISOString(),
    };
    state.inventory.push(record);
  }
  return record;
}

/**
 * Sorts batches using FEFO (First Expiry, First Out). Batches without expiry go last, sorted by receivedAt.
 */
export function sortBatchesFefo(batches: StockBatch[]): StockBatch[] {
  return [...batches].sort((a, b) => {
    if (a.expiryDate && b.expiryDate) {
      const diff = a.expiryDate.localeCompare(b.expiryDate);
      if (diff !== 0) return diff;
    } else if (a.expiryDate && !b.expiryDate) {
      return -1;
    } else if (!a.expiryDate && b.expiryDate) {
      return 1;
    }
    return a.receivedAt.localeCompare(b.receivedAt);
  });
}

export function adjustStockInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    storeId: string;
    productId: string;
    movementType: "opening" | "purchase" | "adjustment_in" | "adjustment_out" | "damaged" | "expired";
    quantity: number;
    reason: string;
    batchNo?: string;
    mfgDate?: string;
    expiryDate?: string;
    purchasePricePaise?: number;
  }
): StoreInventory {
  const product = state.products.find(
    (p) => p.id === input.productId && p.businessId === user.businessId && !p.deletedAt
  );
  if (!product) throw new HttpError(404, "Product not found");

  const store = state.stores.find(
    (s) => s.id === input.storeId && s.businessId === user.businessId
  );
  if (!store) throw new HttpError(404, "Store branch not found");

  const now = new Date().toISOString();
  const inv = getOrCreateInventoryRecord(state, user.businessId, input.storeId, input.productId);
  const isInbound =
    input.movementType === "opening" ||
    input.movementType === "purchase" ||
    input.movementType === "adjustment_in";

  if (!isInbound && inv.quantity < input.quantity) {
    throw new HttpError(
      400,
      `Insufficient stock for ${product.name} at ${store.name}. Available: ${inv.quantity}`
    );
  }

  let batchId: string | undefined;
  let batchNo: string | undefined = input.batchNo;

  if (isInbound) {
    inv.quantity += input.quantity;
    if (product.trackBatches || input.batchNo || input.expiryDate) {
      batchId = uid("batch");
      batchNo = input.batchNo || `BAT-${now.slice(2, 10).replace(/-/g, "")}`;
      state.batches.push({
        id: batchId,
        businessId: user.businessId,
        storeId: input.storeId,
        productId: product.id,
        batchNo,
        mfgDate: input.mfgDate,
        expiryDate: input.expiryDate,
        quantity: input.quantity,
        purchasePricePaise: input.purchasePricePaise ?? product.purchasePricePaise,
        receivedAt: now,
      });
    }
  } else {
    inv.quantity -= input.quantity;
    // Deduct from FEFO batches if batches exist
    let remaining = input.quantity;
    const availableBatches = sortBatchesFefo(
      state.batches.filter(
        (b) =>
          b.businessId === user.businessId &&
          b.storeId === input.storeId &&
          b.productId === product.id &&
          b.quantity > 0
      )
    );
    for (const batch of availableBatches) {
      if (remaining <= 0) break;
      const take = Math.min(batch.quantity, remaining);
      batch.quantity -= take;
      remaining -= take;
      batchId = batch.id;
      batchNo = batch.batchNo;
    }
  }

  inv.updatedAt = now;

  state.movements.unshift({
    id: uid("mov"),
    businessId: user.businessId,
    storeId: input.storeId,
    productId: product.id,
    productName: product.name,
    batchId,
    batchNo,
    movementType: input.movementType,
    quantityDelta: isInbound ? input.quantity : -input.quantity,
    balanceAfter: inv.quantity,
    reason: input.reason,
    performedBy: user.name,
    createdAt: now,
  });

  appendAudit(state, {
    businessId: user.businessId,
    storeId: input.storeId,
    user,
    action: "STOCK_ADJUSTED",
    entity: "inventory",
    entityId: inv.id,
    details: `${input.movementType} ${isInbound ? "+" : "-"}${input.quantity} ${product.unit} of ${product.name}: ${input.reason}`,
  });

  return inv;
}

export function transferStockBetweenBranches(
  state: DatabaseState,
  user: SafeUser,
  input: {
    fromStoreId: string;
    toStoreId: string;
    productId: string;
    quantity: number;
    reason: string;
  }
): { from: StoreInventory; to: StoreInventory } {
  if (input.fromStoreId === input.toStoreId) {
    throw new HttpError(400, "Source and destination branches must be different");
  }
  const product = state.products.find(
    (p) => p.id === input.productId && p.businessId === user.businessId && !p.deletedAt
  );
  if (!product) throw new HttpError(404, "Product not found");

  const fromStore = state.stores.find(
    (s) => s.id === input.fromStoreId && s.businessId === user.businessId
  );
  const toStore = state.stores.find(
    (s) => s.id === input.toStoreId && s.businessId === user.businessId
  );
  if (!fromStore || !toStore) throw new HttpError(404, "Branch not found");

  const fromInv = getOrCreateInventoryRecord(state, user.businessId, input.fromStoreId, product.id);
  const toInv = getOrCreateInventoryRecord(state, user.businessId, input.toStoreId, product.id);

  if (fromInv.quantity < input.quantity) {
    throw new HttpError(
      400,
      `Insufficient stock in ${fromStore.name}. Available: ${fromInv.quantity}`
    );
  }

  const now = new Date().toISOString();
  fromInv.quantity -= input.quantity;
  fromInv.updatedAt = now;
  toInv.quantity += input.quantity;
  toInv.updatedAt = now;

  // Transfer FEFO batches if present
  let remaining = input.quantity;
  const srcBatches = sortBatchesFefo(
    state.batches.filter(
      (b) =>
        b.businessId === user.businessId &&
        b.storeId === input.fromStoreId &&
        b.productId === product.id &&
        b.quantity > 0
    )
  );
  for (const b of srcBatches) {
    if (remaining <= 0) break;
    const take = Math.min(b.quantity, remaining);
    b.quantity -= take;
    remaining -= take;
    state.batches.push({
      id: uid("batch"),
      businessId: user.businessId,
      storeId: input.toStoreId,
      productId: product.id,
      batchNo: b.batchNo,
      mfgDate: b.mfgDate,
      expiryDate: b.expiryDate,
      quantity: take,
      purchasePricePaise: b.purchasePricePaise,
      receivedAt: now,
    });
  }

  state.movements.unshift(
    {
      id: uid("mov"),
      businessId: user.businessId,
      storeId: input.fromStoreId,
      productId: product.id,
      productName: product.name,
      movementType: "transfer_out",
      quantityDelta: -input.quantity,
      balanceAfter: fromInv.quantity,
      reason: `Transfer to ${toStore.name}: ${input.reason}`,
      performedBy: user.name,
      createdAt: now,
    },
    {
      id: uid("mov"),
      businessId: user.businessId,
      storeId: input.toStoreId,
      productId: product.id,
      productName: product.name,
      movementType: "transfer_in",
      quantityDelta: input.quantity,
      balanceAfter: toInv.quantity,
      reason: `Transfer from ${fromStore.name}: ${input.reason}`,
      performedBy: user.name,
      createdAt: now,
    }
  );

  appendAudit(state, {
    businessId: user.businessId,
    storeId: input.fromStoreId,
    user,
    action: "STOCK_TRANSFERRED",
    entity: "inventory",
    entityId: product.id,
    details: `Transferred ${input.quantity} ${product.unit} of ${product.name} from ${fromStore.code} to ${toStore.code}`,
  });

  return { from: fromInv, to: toInv };
}

export function createSaleInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    idempotencyKey: string;
    storeId: string;
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
    isInterState: boolean;
    billDiscountPercent: number;
    billDiscountPaise: number;
    status: "completed" | "held" | "cancelled" | "failed";
    offlineCreated: boolean;
    deviceId?: string;
    notes?: string;
    items: Array<{
      productId: string;
      variantId?: string;
      quantity: number;
      discountPercent: number;
    }>;
    payments: Array<{
      method: "cash" | "upi" | "card" | "bank_transfer" | "udhaar" | "prepaid_online";
      amountPaise: number;
      reference?: string;
      status: "success" | "pending" | "failed";
    }>;
  }
): { sale: SaleRecord; duplicate: boolean } {
  // 1. Idempotency check (prevents duplicate offline sync / double clicks)
  const existingSale = state.sales.find(
    (s) => s.businessId === user.businessId && s.idempotencyKey === input.idempotencyKey
  );
  if (existingSale) {
    return { sale: existingSale, duplicate: true };
  }

  const business = state.businesses.find((b) => b.id === user.businessId);
  if (!business) throw new HttpError(404, "Business not found");

  const store = state.stores.find(
    (s) => s.id === input.storeId && s.businessId === user.businessId
  );
  if (!store) throw new HttpError(404, "Store branch not found");

  if ((input.billDiscountPercent > 0 || input.billDiscountPaise > 0) && !hasPermission(user.role, "pos:discount")) {
    throw new HttpError(403, "Role not authorized to apply discounts");
  }

  const now = new Date().toISOString();
  const lineItems: SaleLineItem[] = [];
  const conflictNotes: string[] = [];

  for (const reqItem of input.items) {
    const product = state.products.find(
      (p) => p.id === reqItem.productId && p.businessId === user.businessId && !p.deletedAt
    );
    if (!product) {
      throw new HttpError(404, `Product ${reqItem.productId} not found`);
    }
    const variant = reqItem.variantId
      ? product.variants.find((v) => v.id === reqItem.variantId)
      : undefined;

    const unitPricePaise = variant ? variant.sellingPricePaise : product.sellingPricePaise;
    const mrpPaise = variant ? variant.mrpPaise : product.mrpPaise;
    const sku = variant ? variant.sku : product.sku;
    const barcode = variant ? variant.barcode : product.barcode;
    const itemLabel = variant ? `${product.name} (${variant.label})` : product.name;
    const effectiveDiscount = reqItem.discountPercent || product.discountPercent || 0;

    const lineCalc = calculateLineAmounts({
      unitPricePaise,
      quantity: reqItem.quantity,
      itemDiscountPercent: effectiveDiscount,
      gstRatePercent: product.gstRatePercent,
      taxPricingMode: business.taxPricingMode,
      isInterState: input.isInterState,
    });

    lineItems.push({
      id: uid("sitem"),
      productId: product.id,
      variantId: variant?.id,
      productName: itemLabel,
      sku,
      barcode,
      hsnCode: product.hsnCode,
      unit: product.unit,
      quantity: reqItem.quantity,
      mrpPaise,
      unitPricePaise,
      discountPercent: effectiveDiscount,
      discountPaise: lineCalc.discountPaise,
      gstRatePercent: product.gstRatePercent,
      taxableValuePaise: lineCalc.taxableValuePaise,
      cgstPaise: lineCalc.cgstPaise,
      sgstPaise: lineCalc.sgstPaise,
      igstPaise: lineCalc.igstPaise,
      lineTotalPaise: lineCalc.lineTotalPaise,
      batchDeductions: [],
    });
  }

  const totals = calculateBillTotals(
    lineItems,
    input.billDiscountPercent,
    input.billDiscountPaise
  );

  // Payment validation for completed sales
  const hasFailedPayment = input.payments.some((p) => p.status === "failed");
  let finalStatus: SaleRecord["status"] = input.status;
  if (finalStatus === "completed" && hasFailedPayment) {
    const validSum = input.payments
      .filter((p) => p.status === "success")
      .reduce((acc, p) => acc + p.amountPaise, 0);
    if (validSum < totals.grandTotalPaise) {
      finalStatus = "failed";
    }
  }

  const successfulPayments = input.payments.filter((p) => p.status === "success");
  const paidAmountPaise = successfulPayments
    .filter((p) => p.method !== "udhaar")
    .reduce((acc, p) => acc + p.amountPaise, 0);
  const udhaarAmountPaise = successfulPayments
    .filter((p) => p.method === "udhaar")
    .reduce((acc, p) => acc + p.amountPaise, 0);

  if (finalStatus === "completed") {
    const totalSettled = paidAmountPaise + udhaarAmountPaise;
    if (totalSettled < totals.grandTotalPaise) {
      throw new HttpError(
        400,
        `Payment total (${totalSettled}) is less than grand total (${totals.grandTotalPaise})`
      );
    }
  }

  const seq = business.nextInvoiceSequence;
  business.nextInvoiceSequence += 1;
  const invoiceNumber =
    finalStatus === "held"
      ? `HOLD-${store.code}-${seq}`
      : `${business.invoicePrefix}-${store.code}-${seq}`;

  const saleId = uid("sale");

  // BUSINESS RULE: Deduct inventory EXACTLY ONCE and ONLY for completed sales.
  // Cancelled, failed, and held bills must NOT deduct stock.
  if (finalStatus === "completed") {
    for (const line of lineItems) {
      const inv = getOrCreateInventoryRecord(state, user.businessId, store.id, line.productId);
      if (inv.quantity < line.quantity) {
        if (!input.offlineCreated) {
          throw new HttpError(
            400,
            `Insufficient stock for "${line.productName}". Available: ${inv.quantity}, Requested: ${line.quantity}`
          );
        }
        conflictNotes.push(
          `${line.productName}: sold ${line.quantity} offline while server had ${inv.quantity} in stock`
        );
      }

      inv.quantity -= line.quantity;
      inv.updatedAt = now;

      // FEFO batch deduction
      let remaining = line.quantity;
      const fefoBatches = sortBatchesFefo(
        state.batches.filter(
          (b) =>
            b.businessId === user.businessId &&
            b.storeId === store.id &&
            b.productId === line.productId &&
            b.quantity > 0
        )
      );
      for (const batch of fefoBatches) {
        if (remaining <= 0) break;
        const take = Math.min(batch.quantity, remaining);
        batch.quantity -= take;
        remaining -= take;
        line.batchDeductions.push({
          batchId: batch.id,
          batchNo: batch.batchNo,
          quantity: take,
        });
      }

      state.movements.unshift({
        id: uid("mov"),
        businessId: user.businessId,
        storeId: store.id,
        productId: line.productId,
        productName: line.productName,
        batchId: line.batchDeductions[0]?.batchId,
        batchNo: line.batchDeductions[0]?.batchNo,
        movementType: "sale",
        quantityDelta: -line.quantity,
        balanceAfter: inv.quantity,
        referenceId: saleId,
        reason: input.offlineCreated
          ? `Offline Sync POS Invoice ${invoiceNumber}`
          : `POS Invoice ${invoiceNumber}`,
        performedBy: user.name,
        createdAt: now,
      });
    }

    // Update customer Udhaar & loyalty if customer matched
    if (input.customerId) {
      const customer = state.customers.find(
        (c) => c.id === input.customerId && c.businessId === user.businessId
      );
      if (customer) {
        customer.totalPurchasesPaise += totals.grandTotalPaise;
        customer.outstandingUdhaarPaise += udhaarAmountPaise;
        customer.loyaltyPoints += Math.floor(totals.grandTotalPaise / 10000);
      }
    }
  }

  const sale: SaleRecord = {
    id: saleId,
    businessId: user.businessId,
    storeId: store.id,
    invoiceNumber,
    idempotencyKey: input.idempotencyKey,
    cashierId: user.id,
    cashierName: user.name,
    customerId: input.customerId,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    isInterState: input.isInterState,
    taxPricingMode: business.taxPricingMode,
    items: lineItems,
    subtotalPaise: totals.subtotalPaise,
    itemDiscountPaise: totals.itemDiscountPaise,
    billDiscountPercent: input.billDiscountPercent,
    billDiscountPaise: totals.billDiscountPaise,
    taxableTotalPaise: totals.taxableTotalPaise,
    cgstTotalPaise: totals.cgstTotalPaise,
    sgstTotalPaise: totals.sgstTotalPaise,
    igstTotalPaise: totals.igstTotalPaise,
    totalTaxPaise: totals.totalTaxPaise,
    roundOffPaise: totals.roundOffPaise,
    grandTotalPaise: totals.grandTotalPaise,
    payments: input.payments.map((p) => ({
      ...p,
      id: uid("pay"),
      paidAt: now,
    })),
    paidAmountPaise,
    udhaarAmountPaise,
    status: finalStatus,
    offlineCreated: input.offlineCreated,
    deviceId: input.deviceId,
    syncConflict:
      conflictNotes.length > 0
        ? {
            hasConflict: true,
            reason: conflictNotes.join("; "),
            resolved: false,
          }
        : undefined,
    notes: input.notes,
    createdAt: now,
    updatedAt: now,
  };

  state.sales.unshift(sale);

  appendAudit(state, {
    businessId: user.businessId,
    storeId: store.id,
    user,
    action:
      finalStatus === "completed"
        ? conflictNotes.length > 0
          ? "OFFLINE_SALE_CONFLICT"
          : "SALE_COMPLETED"
        : `SALE_${finalStatus.toUpperCase()}`,
    entity: "sale",
    entityId: sale.id,
    details: `${invoiceNumber} (${finalStatus}) - Total ₹${(totals.grandTotalPaise / 100).toFixed(2)}${
      conflictNotes.length > 0 ? ` [CONFLICT: ${conflictNotes.join("; ")}]` : ""
    }`,
  });

  return { sale, duplicate: false };
}

export function processReturnInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    saleId: string;
    storeId: string;
    returnType: "full" | "partial" | "exchange";
    refundMethod: "cash" | "upi" | "card" | "bank_transfer" | "udhaar" | "prepaid_online";
    reason: string;
    items: Array<{
      saleItemId: string;
      quantity: number;
      restockAfterInspection: boolean;
    }>;
  }
): ReturnRecord {
  const sale = state.sales.find(
    (s) => s.id === input.saleId && s.businessId === user.businessId
  );
  if (!sale) throw new HttpError(404, "Original sale invoice not found");
  if (sale.status === "cancelled" || sale.status === "failed" || sale.status === "held") {
    throw new HttpError(400, "Cannot process return for a non-completed invoice");
  }

  const priorReturns = state.returns.filter((r) => r.saleId === sale.id);
  const returnedQtyByItem = new Map<string, number>();
  for (const r of priorReturns) {
    for (const ri of r.items) {
      returnedQtyByItem.set(
        ri.saleItemId,
        (returnedQtyByItem.get(ri.saleItemId) ?? 0) + ri.quantity
      );
    }
  }

  const now = new Date().toISOString();
  const returnItems: ReturnRecord["items"] = [];
  let totalRefundPaise = 0;

  for (const reqItem of input.items) {
    const saleItem = sale.items.find((si) => si.id === reqItem.saleItemId);
    if (!saleItem) {
      throw new HttpError(404, `Sale item ${reqItem.saleItemId} not found on invoice`);
    }
    const alreadyReturned = returnedQtyByItem.get(saleItem.id) ?? 0;
    if (alreadyReturned + reqItem.quantity > saleItem.quantity) {
      throw new HttpError(
        400,
        `Return quantity exceeds sold quantity for ${saleItem.productName}`
      );
    }

    const perUnitNetPaise = Math.round(saleItem.lineTotalPaise / saleItem.quantity);
    const refundAmountPaise = Math.round(perUnitNetPaise * reqItem.quantity);
    totalRefundPaise += refundAmountPaise;

    returnItems.push({
      saleItemId: saleItem.id,
      productId: saleItem.productId,
      productName: saleItem.productName,
      quantity: reqItem.quantity,
      unitPricePaise: perUnitNetPaise,
      refundAmountPaise,
      restockAfterInspection: reqItem.restockAfterInspection,
    });

    if (reqItem.restockAfterInspection) {
      const inv = getOrCreateInventoryRecord(
        state,
        user.businessId,
        sale.storeId,
        saleItem.productId
      );
      inv.quantity += reqItem.quantity;
      inv.updatedAt = now;

      state.movements.unshift({
        id: uid("mov"),
        businessId: user.businessId,
        storeId: sale.storeId,
        productId: saleItem.productId,
        productName: saleItem.productName,
        movementType: "return_restock",
        quantityDelta: reqItem.quantity,
        balanceAfter: inv.quantity,
        referenceId: sale.id,
        reason: `Customer return restock (${sale.invoiceNumber}): ${input.reason}`,
        performedBy: user.name,
        createdAt: now,
      });
    }
  }

  // Update sale status
  const allReturned = sale.items.every((si) => {
    const prev = returnedQtyByItem.get(si.id) ?? 0;
    const curr = input.items.find((i) => i.saleItemId === si.id)?.quantity ?? 0;
    return prev + curr >= si.quantity;
  });
  sale.status = allReturned ? "returned" : "partial_return";
  sale.updatedAt = now;

  if (input.refundMethod === "udhaar" && sale.customerId) {
    const customer = state.customers.find((c) => c.id === sale.customerId);
    if (customer) {
      customer.outstandingUdhaarPaise = Math.max(
        0,
        customer.outstandingUdhaarPaise - totalRefundPaise
      );
    }
  }

  const returnRecord: ReturnRecord = {
    id: uid("ret"),
    businessId: user.businessId,
    storeId: sale.storeId,
    saleId: sale.id,
    invoiceNumber: sale.invoiceNumber,
    returnNumber: `RET-${sale.invoiceNumber.replace(/^KP-/, "")}-${priorReturns.length + 1}`,
    returnType: input.returnType,
    items: returnItems,
    totalRefundPaise,
    refundMethod: input.refundMethod,
    reason: input.reason,
    processedBy: user.name,
    createdAt: now,
  };

  state.returns.unshift(returnRecord);

  appendAudit(state, {
    businessId: user.businessId,
    storeId: sale.storeId,
    user,
    action: "SALE_RETURN_PROCESSED",
    entity: "return",
    entityId: returnRecord.id,
    details: `Return ${returnRecord.returnNumber} for ${sale.invoiceNumber} - Refund ₹${(totalRefundPaise / 100).toFixed(2)}`,
  });

  return returnRecord;
}

export function calculateOnlineOrderQuoteInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    storeId: string;
    deliveryZipcode?: string;
    customerLocation?: { latitude: number; longitude: number };
    couponCode?: string;
    items: Array<{ productId: string; quantity: number }>;
  }
) {
  const store = state.stores.find(
    (s) => s.id === input.storeId && s.businessId === user.businessId && s.isActive
  );
  if (!store) throw new HttpError(404, "Store branch not found");
  if (!store.acceptsOrders || !store.onlineOrderingEnabled) {
    throw new HttpError(400, `${store.name} is currently not accepting online orders`);
  }

  const cleanZip = (input.deliveryZipcode ?? "").trim();
  const storeLocation =
    store.latitude !== undefined && store.longitude !== undefined
      ? { latitude: store.latitude, longitude: store.longitude }
      : undefined;
  const isServiceable = isDeliveryLocationServiceable({
    storeLocation,
    customerLocation: input.customerLocation,
    radiusKm: store.deliverySettings?.radiusKm,
  });
  if (!isServiceable) {
    if (!storeLocation) {
      throw new HttpError(
        400,
        `Delivery is unavailable because ${store.name} has no map location configured. Contact the store.`
      );
    }
    const distanceKm = getDistanceKm(storeLocation, input.customerLocation);
    if (distanceKm === null) {
      throw new HttpError(
        400,
        "Detect your location or set it on the map to check delivery coverage."
      );
    }
    throw new HttpError(
      400,
      `Delivery location is ${distanceKm.toFixed(1)} km from ${store.name}, outside its ${getDeliveryRadiusKm(store.deliverySettings?.radiusKm)} km delivery radius`
    );
  }

  const pricedItems: Array<{
    product: Product;
    quantity: number;
    lineTotalPaise: number;
  }> = [];
  let subtotalPaise = 0;

  for (const reqItem of input.items) {
    const product = state.products.find(
      (p) =>
        p.id === reqItem.productId &&
        p.businessId === user.businessId &&
        !p.deletedAt &&
        p.isActive
    );
    if (!product) throw new HttpError(404, `Product ${reqItem.productId} not found`);

    const inv = getOrCreateInventoryRecord(state, user.businessId, store.id, product.id);
    if (inv.quantity < reqItem.quantity) {
      throw new HttpError(
        400,
        `Insufficient stock for ${product.name}. Available: ${inv.quantity}`
      );
    }

    const lineTotalPaise = product.sellingPricePaise * reqItem.quantity;
    subtotalPaise += lineTotalPaise;
    pricedItems.push({ product, quantity: reqItem.quantity, lineTotalPaise });
  }

  const cleanCoupon = (input.couponCode || "").trim().toUpperCase();
  let discountPaise = 0;
  let appliedCoupon: string | undefined;

  if (cleanCoupon) {
    const business = state.businesses.find(
      (candidate) => candidate.id === user.businessId
    );
    const coupon = getStorefrontCoupons(business).find(
      (candidate) => candidate.code.toUpperCase() === cleanCoupon
    );
    if (!coupon || !coupon.isActive) {
      throw new HttpError(400, `Coupon "${cleanCoupon}" is invalid or inactive.`);
    }

    const calculatedDiscount = calculateCouponDiscountPaise(
      coupon,
      subtotalPaise
    );
    if (calculatedDiscount === null) {
      throw new HttpError(
        400,
        `Coupon ${coupon.code} requires a minimum order of ₹${(coupon.minOrderAmountPaise / 100).toFixed(2)}`
      );
    }
    discountPaise = calculatedDiscount;
    appliedCoupon = coupon.code;
  }

  const netSubtotalPaise = Math.max(0, subtotalPaise - discountPaise);
  const minOrderPaise = store.deliverySettings?.minOrderAmountPaise ?? 0;
  if (subtotalPaise < minOrderPaise) {
    throw new HttpError(
      400,
      `Minimum order amount for ${store.name} is ₹${(minOrderPaise / 100).toFixed(0)}`
    );
  }
  const baseDeliveryCharge =
    store.deliverySettings?.baseDeliveryFeePaise ?? 2500;
  const freeAbove = store.deliverySettings?.freeDeliveryAbovePaise ?? 50000;
  const deliveryChargePaise =
    netSubtotalPaise >= freeAbove ? 0 : baseDeliveryCharge;
  const grandTotalPaise = netSubtotalPaise + deliveryChargePaise;

  return {
    store,
    cleanZip,
    pricedItems,
    subtotalPaise,
    discountPaise,
    appliedCoupon,
    deliveryChargePaise,
    grandTotalPaise,
  };
}

export function createOnlineDeliveryOrderInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    storeId: string;
    deliveryAddress: string;
    deliveryZipcode?: string;
    invoiceEmail?: string;
    customerLocation?: { latitude: number; longitude: number };
    deliveryInstructions?: string;
    couponCode?: string;
    paymentMethod: "cod" | "upi_on_delivery" | "prepaid_online";
    onlinePayment?: {
      provider: "razorpay" | "phonepe" | "upi_qr";
      paymentOrderId?: string;
      transactionId: string;
      proofToken: string;
    };
    items: Array<{ productId: string; quantity: number }>;
  }
): DeliveryOrder {
  const quote = calculateOnlineOrderQuoteInState(state, user, input);
  const {
    store,
    cleanZip,
    pricedItems,
    subtotalPaise,
    discountPaise,
    appliedCoupon,
    deliveryChargePaise,
    grandTotalPaise,
  } = quote;

  if (input.paymentMethod === "prepaid_online") {
    if (!input.onlinePayment) {
      throw new HttpError(400, "Complete online payment before placing order");
    }
    const validProof = verifyPaymentProofToken(input.onlinePayment.proofToken, {
      businessId: user.businessId,
      userId: user.id,
      amountPaise: grandTotalPaise,
      provider: input.onlinePayment.provider,
      paymentOrderId: input.onlinePayment.paymentOrderId,
      transactionId: input.onlinePayment.transactionId,
    });
    if (!validProof) {
      throw new HttpError(400, "Online payment verification failed or expired. Please retry payment.");
    }
  }

  const now = new Date().toISOString();
  const orderItems: DeliveryOrder["items"] = [];

  for (const { product, quantity, lineTotalPaise } of pricedItems) {
    const inv = getOrCreateInventoryRecord(state, user.businessId, store.id, product.id);
    inv.quantity -= quantity;
    inv.updatedAt = now;

    orderItems.push({
      productId: product.id,
      productName: product.name,
      unit: product.unit,
      quantity,
      unitPricePaise: product.sellingPricePaise,
      lineTotalPaise,
    });

    state.movements.unshift({
      id: uid("mov"),
      businessId: user.businessId,
      storeId: store.id,
      productId: product.id,
      productName: product.name,
      movementType: "sale",
      quantityDelta: -quantity,
      balanceAfter: inv.quantity,
      reason: `Online order placed by ${user.name}`,
      performedBy: user.name,
      createdAt: now,
    });
  }

  const otp =
    input.paymentMethod === "prepaid_online"
      ? String(crypto.randomInt(1000, 10000))
      : "";
  const seq = 500 + state.deliveryOrders.length + 1;
  const isPaidOnline = input.paymentMethod === "prepaid_online" && Boolean(input.onlinePayment);

  const order: DeliveryOrder = {
    id: uid("ord"),
    orderNumber: `ORD-${store.code.split("-")[0]}-${seq}`,
    businessId: user.businessId,
    storeId: store.id,
    customerId: user.id,
    customerName: user.name,
    customerPhone: user.phone,
    invoiceEmail: input.invoiceEmail?.trim().toLowerCase() || user.email,
    deliveryAddress: input.deliveryAddress,
    deliveryZipcode: cleanZip,
    customerLocation: input.customerLocation,
    deliveryInstructions: input.deliveryInstructions,
    items: orderItems,
    subtotalPaise,
    discountPaise: discountPaise > 0 ? discountPaise : undefined,
    couponCode: appliedCoupon,
    deliveryChargePaise,
    grandTotalPaise,
    paymentMethod: input.paymentMethod,
    paymentCollected: isPaidOnline,
    collectedMethod: isPaidOnline ? "upi" : undefined,
    paymentProvider: isPaidOnline ? input.onlinePayment?.provider : undefined,
    paymentOrderId: isPaidOnline ? input.onlinePayment?.paymentOrderId : undefined,
    paymentTransactionId: isPaidOnline ? input.onlinePayment?.transactionId : undefined,
    paidAt: isPaidOnline ? now : undefined,
    deliveryOtp: otp,
    otpVerified: false,
    status: "placed",
    deliveryEarningPaise: 3500,
    statusHistory: [
      {
        status: "placed",
        note: isPaidOnline
          ? `Order placed & paid (${input.onlinePayment?.transactionId}) within ${store.name} delivery radius`
          : `Order placed within ${store.name} delivery radius`,
        updatedBy: user.name,
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  state.deliveryOrders.unshift(order);

  appendAudit(state, {
    businessId: user.businessId,
    storeId: store.id,
    user,
    action: "ONLINE_ORDER_PLACED",
    entity: "delivery_order",
    entityId: order.id,
    details: `${order.orderNumber} placed within ${store.name} delivery radius by ${user.name} (₹${(grandTotalPaise / 100).toFixed(2)})`,
  });

  return order;
}

export function manageBranchZipcodeInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    storeId: string;
    action: "add" | "remove" | "toggle_active" | "set_restriction";
    code?: string;
    areaName?: string;
    deliveryChargePaise?: number;
    restrictDeliveryToZipcodes?: boolean;
  }
): StoreBranch {
  if (!hasPermission(user.role, "settings:manage")) {
    throw new HttpError(403, "Only shop owner or admin can manage delivery zipcodes");
  }

  const branch = state.stores.find(
    (s) => s.id === input.storeId && s.businessId === user.businessId
  );
  if (!branch) throw new HttpError(404, "Store branch not found");

  const now = new Date().toISOString();

  if (input.action === "set_restriction") {
    branch.restrictDeliveryToZipcodes = Boolean(input.restrictDeliveryToZipcodes);
  } else if (input.action === "add") {
    const code = (input.code || "").trim();
    if (!/^\d{5,6}$/.test(code)) {
      throw new HttpError(400, "Zipcode/pincode must be 5 or 6 digits");
    }
    const existing = branch.serviceableZipcodes.find((z) => z.code === code);
    if (existing) {
      existing.areaName = (input.areaName || existing.areaName).trim();
      existing.deliveryChargePaise =
        input.deliveryChargePaise ?? existing.deliveryChargePaise ?? 2500;
      existing.isActive = true;
    } else {
      branch.serviceableZipcodes.push({
        code,
        areaName: (input.areaName || "Local Area").trim(),
        deliveryChargePaise: input.deliveryChargePaise ?? 2500,
        isActive: true,
      });
    }
  } else if (input.action === "toggle_active") {
    const code = (input.code || "").trim();
    const target = branch.serviceableZipcodes.find((z) => z.code === code);
    if (!target) throw new HttpError(404, "Zipcode not found");
    target.isActive = !target.isActive;
  } else if (input.action === "remove") {
    const code = (input.code || "").trim();
    branch.serviceableZipcodes = branch.serviceableZipcodes.filter(
      (z) => z.code !== code
    );
  }

  branch.updatedAt = now;
  appendAudit(state, {
    businessId: user.businessId,
    storeId: branch.id,
    user,
    action: "DELIVERY_ZIPCODE_UPDATED",
    entity: "store",
    entityId: branch.id,
    details: `${input.action} zipcode ${input.code || ""} on ${branch.name}`,
  });

  return branch;
}

export function updateDeliveryLiveLocationInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    orderId: string;
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
  }
): DeliveryOrder {
  const order = state.deliveryOrders.find(
    (o) => o.id === input.orderId && o.businessId === user.businessId
  );
  if (!order) throw new HttpError(404, "Delivery order not found");
  if (user.role === "delivery_person" && order.deliveryPersonId !== user.id) {
    throw new HttpError(403, "Not assigned to this order");
  }
  if (
    order.status === "delivered" ||
    order.status === "cancelled" ||
    order.status === "failed"
  ) {
    throw new HttpError(400, "Tracking is stopped once delivery session ends");
  }

  const now = new Date().toISOString();
  order.liveLocation = {
    latitude: input.latitude,
    longitude: input.longitude,
    accuracyMeters: input.accuracyMeters,
    updatedAt: now,
  };
  order.updatedAt = now;
  const distanceToCustomerKm = getDistanceKm(
    order.liveLocation,
    order.customerLocation
  );
  if (
    user.role === "delivery_person" &&
    order.deliveryPersonId === user.id &&
    order.status === "out_for_delivery" &&
    !order.arrivalNotifiedAt &&
    distanceToCustomerKm !== null &&
    distanceToCustomerKm <= 0.01 &&
    (input.accuracyMeters === undefined || input.accuracyMeters <= 10)
  ) {
    order.arrivalNotifiedAt = now;
    order.statusHistory.push({
      status: "out_for_delivery",
      note: "Delivery partner entered the 10 m customer arrival zone",
      updatedBy: user.name,
      timestamp: now,
    });
  }
  return order;
}

export function getOrCreateCustomerProfileForUser(
  state: DatabaseState,
  user: SafeUser
) {
  let profile = state.customers.find(
    (c) =>
      c.businessId === user.businessId &&
      (c.id === user.id || c.phone === user.phone || c.email === user.email)
  );
  if (!profile) {
    profile = {
      id: user.id,
      businessId: user.businessId,
      name: user.name,
      phone: user.phone,
      email: user.email,
      creditLimitPaise: 200000,
      outstandingUdhaarPaise: 0,
      loyaltyPoints: 0,
      totalPurchasesPaise: 0,
      savedAddresses: [],
      wishlistProductIds: [],
      subscriptions: [],
      createdAt: new Date().toISOString(),
    };
    state.customers.push(profile);
  }
  if (!profile.savedAddresses) profile.savedAddresses = [];
  if (!profile.wishlistProductIds) profile.wishlistProductIds = [];
  if (!profile.subscriptions) profile.subscriptions = [];
  return profile;
}

export function createStoreBranchInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    name: string;
    code: string;
    address: string;
    phone: string;
    latitude?: number;
    longitude?: number;
    operatingHours?: string;
    managerId?: string;
    onlineOrderingEnabled?: boolean;
    acceptsOrders?: boolean;
    deliverySettings?: {
      radiusKm: number;
      minOrderAmountPaise: number;
      baseDeliveryFeePaise: number;
      perKmFeePaise: number;
      freeDeliveryAbovePaise: number;
    };
  }
): StoreBranch {
  if (!hasPermission(user.role, "settings:manage")) {
    throw new HttpError(403, "Only shop owner or admin can create store branches");
  }
  const cleanCode = input.code.trim().toUpperCase();
  const dup = state.stores.some(
    (s) => s.businessId === user.businessId && s.code.toLowerCase() === cleanCode.toLowerCase()
  );
  if (dup) {
    throw new HttpError(409, `Store code "${cleanCode}" already exists`);
  }

  const manager = input.managerId
    ? state.users.find(
        (u) => u.id === input.managerId && u.businessId === user.businessId
      )
    : undefined;

  const now = new Date().toISOString();
  const accepts = input.acceptsOrders ?? input.onlineOrderingEnabled ?? true;
  const newStore: StoreBranch = {
    id: uid("store"),
    businessId: user.businessId,
    name: input.name.trim(),
    code: cleanCode,
    address: input.address.trim(),
    phone: input.phone.trim(),
    latitude: input.latitude ?? 12.9716,
    longitude: input.longitude ?? 77.5946,
    operatingHours: input.operatingHours?.trim() || "07:00 - 22:00",
    managerId: manager?.id,
    managerName: manager?.name,
    isPrimary: false,
    isActive: true,
    acceptsOrders: accepts,
    onlineOrderingEnabled: accepts,
    deliverySettings: input.deliverySettings ?? {
      radiusKm: 20,
      minOrderAmountPaise: 19900,
      baseDeliveryFeePaise: 2000,
      perKmFeePaise: 200,
      freeDeliveryAbovePaise: 50000,
    },
    restrictDeliveryToZipcodes: false,
    serviceableZipcodes: [],
    createdAt: now,
    updatedAt: now,
  };
  state.stores.push(newStore);

  // Initialize zero store-specific inventory rows for all central catalog products
  const bizProducts = state.products.filter(
    (p) => p.businessId === user.businessId && !p.deletedAt
  );
  for (const p of bizProducts) {
    state.inventory.push({
      id: uid("inv"),
      businessId: user.businessId,
      storeId: newStore.id,
      productId: p.id,
      quantity: 0,
      reservedQuantity: 0,
      updatedAt: now,
    });
  }

  const owner = state.users.find((u) => u.id === user.id);
  if (owner && !owner.storeIds.includes(newStore.id)) {
    owner.storeIds.push(newStore.id);
  }
  if (manager && !manager.storeIds.includes(newStore.id)) {
    manager.storeIds.push(newStore.id);
  }

  appendAudit(state, {
    businessId: user.businessId,
    storeId: newStore.id,
    user,
    action: "STORE_CREATED",
    entity: "store",
    entityId: newStore.id,
    details: `Created store ${newStore.name} (${newStore.code}, radius ${newStore.deliverySettings.radiusKm} km)`,
  });

  return newStore;
}

export function updateStoreBranchInState(
  state: DatabaseState,
  user: SafeUser,
  storeId: string,
  input: {
    name?: string;
    address?: string;
    phone?: string;
    latitude?: number;
    longitude?: number;
    operatingHours?: string;
    managerId?: string;
  }
): StoreBranch {
  if (!hasPermission(user.role, "settings:manage")) {
    throw new HttpError(403, "Only shop owner or admin can update store settings");
  }
  const branch = state.stores.find(
    (s) => s.id === storeId && s.businessId === user.businessId
  );
  if (!branch) throw new HttpError(404, "Store branch not found");

  if (input.name !== undefined) branch.name = input.name.trim();
  if (input.address !== undefined) branch.address = input.address.trim();
  if (input.phone !== undefined) branch.phone = input.phone.trim();
  if (input.latitude !== undefined) branch.latitude = input.latitude;
  if (input.longitude !== undefined) branch.longitude = input.longitude;
  if (input.operatingHours !== undefined) branch.operatingHours = input.operatingHours.trim();

  if (input.managerId !== undefined) {
    if (input.managerId === "") {
      branch.managerId = undefined;
      branch.managerName = undefined;
    } else {
      const mgr = state.users.find(
        (u) => u.id === input.managerId && u.businessId === user.businessId
      );
      if (!mgr) throw new HttpError(404, "Assigned manager not found");
      branch.managerId = mgr.id;
      branch.managerName = mgr.name;
      if (!mgr.storeIds.includes(branch.id)) {
        mgr.storeIds.push(branch.id);
      }
    }
  }

  branch.updatedAt = new Date().toISOString();
  appendAudit(state, {
    businessId: user.businessId,
    storeId: branch.id,
    user,
    action: "STORE_UPDATED",
    entity: "store",
    entityId: branch.id,
    details: `Updated store details for ${branch.name} (${branch.code})`,
  });
  return branch;
}

export function toggleStoreBranchStatusInState(
  state: DatabaseState,
  user: SafeUser,
  storeId: string,
  input: { isActive?: boolean; acceptsOrders?: boolean }
): StoreBranch {
  if (!hasPermission(user.role, "settings:manage")) {
    throw new HttpError(403, "Only shop owner or admin can change store status");
  }
  const branch = state.stores.find(
    (s) => s.id === storeId && s.businessId === user.businessId
  );
  if (!branch) throw new HttpError(404, "Store branch not found");

  if (typeof input.isActive === "boolean") {
    branch.isActive = input.isActive;
    if (!input.isActive) {
      branch.acceptsOrders = false;
      branch.onlineOrderingEnabled = false;
    }
  }
  if (typeof input.acceptsOrders === "boolean") {
    branch.acceptsOrders = branch.isActive ? input.acceptsOrders : false;
    branch.onlineOrderingEnabled = branch.acceptsOrders;
  }

  branch.updatedAt = new Date().toISOString();
  appendAudit(state, {
    businessId: user.businessId,
    storeId: branch.id,
    user,
    action: "STORE_STATUS_CHANGED",
    entity: "store",
    entityId: branch.id,
    details: `${branch.code} status -> active:${branch.isActive}, acceptsOrders:${branch.acceptsOrders}`,
  });
  return branch;
}

export function deleteStoreBranchInState(
  state: DatabaseState,
  user: SafeUser,
  storeId: string
): StoreBranch {
  if (!hasPermission(user.role, "settings:manage")) {
    throw new HttpError(403, "Only shop owner or admin can delete stores");
  }
  const businessStores = state.stores.filter((s) => s.businessId === user.businessId);
  const branch = businessStores.find((s) => s.id === storeId);
  if (!branch) throw new HttpError(404, "Store branch not found");
  if (businessStores.length <= 1) {
    throw new HttpError(400, "Cannot delete the only remaining store");
  }
  if (branch.isPrimary) {
    throw new HttpError(400, "Primary main store cannot be deleted; pause or deactivate it instead");
  }

  const hasActiveOrders = state.deliveryOrders.some(
    (o) =>
      o.businessId === user.businessId &&
      o.storeId === storeId &&
      o.status !== "delivered" &&
      o.status !== "cancelled"
  );
  if (hasActiveOrders) {
    throw new HttpError(
      409,
      "Cannot delete store while active delivery orders are in progress"
    );
  }

  state.stores = state.stores.filter(
    (s) => !(s.id === storeId && s.businessId === user.businessId)
  );
  state.inventory = state.inventory.filter(
    (i) => !(i.storeId === storeId && i.businessId === user.businessId)
  );
  state.batches = state.batches.filter(
    (b) => !(b.storeId === storeId && b.businessId === user.businessId)
  );

  const fallbackStoreId =
    state.stores.find((s) => s.businessId === user.businessId && s.isPrimary)?.id ??
    state.stores.find((s) => s.businessId === user.businessId)?.id ??
    "";

  for (const u of state.users) {
    if (u.businessId !== user.businessId) continue;
    u.storeIds = u.storeIds.filter((id) => id !== storeId);
    if (u.defaultStoreId === storeId && fallbackStoreId) {
      u.defaultStoreId = fallbackStoreId;
    }
  }

  appendAudit(state, {
    businessId: user.businessId,
    storeId: fallbackStoreId || storeId,
    user,
    action: "STORE_DELETED",
    entity: "store",
    entityId: branch.id,
    details: `Deleted store branch ${branch.name} (${branch.code})`,
  });

  return branch;
}

export function updateStoreDeliverySettingsInState(
  state: DatabaseState,
  user: SafeUser,
  storeId: string,
  settings: {
    radiusKm: number;
    minOrderAmountPaise: number;
    baseDeliveryFeePaise: number;
    perKmFeePaise: number;
    freeDeliveryAbovePaise: number;
  }
): StoreBranch {
  if (!hasPermission(user.role, "settings:manage")) {
    throw new HttpError(403, "Only shop owner or admin can configure delivery radius and fees");
  }
  const branch = state.stores.find(
    (s) => s.id === storeId && s.businessId === user.businessId
  );
  if (!branch) throw new HttpError(404, "Store branch not found");

  branch.deliverySettings = { ...settings };
  branch.updatedAt = new Date().toISOString();

  appendAudit(state, {
    businessId: user.businessId,
    storeId: branch.id,
    user,
    action: "STORE_DELIVERY_SETTINGS_UPDATED",
    entity: "store",
    entityId: branch.id,
    details: `${branch.code} delivery settings -> radius ${settings.radiusKm} km, base ₹${(
      settings.baseDeliveryFeePaise / 100
    ).toFixed(0)}, perKm ₹${(settings.perKmFeePaise / 100).toFixed(0)}`,
  });
  return branch;
}

export function updateCustomerAccountInState(
  state: DatabaseState,
  user: SafeUser,
  input:
    | { action: "update_profile"; name: string }
    | {
        action: "add_address";
        label: "Home" | "Work" | "Other";
        address: string;
        zipcode?: string;
        latitude?: number;
        longitude?: number;
      }
    | {
        action: "update_address";
        addressId: string;
        label: "Home" | "Work" | "Other";
        address: string;
        zipcode?: string;
        latitude?: number;
        longitude?: number;
      }
    | { action: "remove_address"; addressId: string }
    | { action: "toggle_wishlist"; productId: string }
    | {
        action: "create_subscription";
        storeId: string;
        productId: string;
        quantity: number;
        frequency: "daily" | "weekly" | "monthly";
        deliveryAddress: string;
        deliveryZipcode?: string;
        customerLocation?: { latitude: number; longitude: number };
        onlinePayment: {
          provider: "razorpay" | "phonepe";
          paymentOrderId?: string;
          transactionId: string;
          proofToken: string;
        };
      }
    | {
        action: "update_subscription";
        subscriptionId: string;
        mode: "pause" | "resume" | "skip_next" | "update_qty";
        quantity?: number;
      }
) {
  const profile = getOrCreateCustomerProfileForUser(state, user);
  const now = new Date().toISOString();

  if (input.action === "update_profile") {
    const account = state.users.find(
      (candidate) =>
        candidate.id === user.id && candidate.businessId === user.businessId
    );
    if (!account || account.role !== "customer") {
      throw new HttpError(404, "Customer account not found");
    }
    account.name = input.name.trim();
    account.updatedAt = now;
    profile.name = account.name;
  } else if (
    input.action === "add_address" ||
    input.action === "update_address"
  ) {
    const zipcode = (input.zipcode ?? "").trim();
    if (zipcode && !/^\d{5,6}$/.test(zipcode)) {
      throw new HttpError(400, "Postal code must contain 5 or 6 digits");
    }
    if (input.action === "update_address") {
      const address = profile.savedAddresses!.find(
        (saved) => saved.id === input.addressId
      );
      if (!address) throw new HttpError(404, "Saved address not found");
      Object.assign(address, {
        label: input.label,
        address: input.address.trim(),
        zipcode,
        latitude: input.latitude,
        longitude: input.longitude,
      });
    } else {
      profile.savedAddresses!.push({
        id: uid("addr"),
        label: input.label,
        address: input.address.trim(),
        zipcode,
        latitude: input.latitude,
        longitude: input.longitude,
      });
    }
  } else if (input.action === "remove_address") {
    profile.savedAddresses = profile.savedAddresses!.filter(
      (a) => a.id !== input.addressId
    );
  } else if (input.action === "toggle_wishlist") {
    const exists = profile.wishlistProductIds!.includes(input.productId);
    profile.wishlistProductIds = exists
      ? profile.wishlistProductIds!.filter((id) => id !== input.productId)
      : [...profile.wishlistProductIds!, input.productId];
  } else if (input.action === "create_subscription") {
    const store = state.stores.find(
      (branch) =>
        branch.id === input.storeId &&
        branch.businessId === user.businessId &&
        branch.isActive &&
        branch.acceptsOrders
    );
    if (!store) throw new HttpError(404, "Subscription store is unavailable");
    const isServiceable = isDeliveryLocationServiceable({
      storeLocation:
        store.latitude !== undefined && store.longitude !== undefined
          ? { latitude: store.latitude, longitude: store.longitude }
          : undefined,
      customerLocation: input.customerLocation,
      radiusKm: store.deliverySettings?.radiusKm,
    });
    if (!isServiceable) {
      const storeLocation =
        store.latitude !== undefined && store.longitude !== undefined
          ? { latitude: store.latitude, longitude: store.longitude }
          : undefined;
      if (!storeLocation) {
        throw new HttpError(
          400,
          `Delivery is unavailable because ${store.name} has no map location configured. Contact the store.`
        );
      }
      const distanceKm = getDistanceKm(storeLocation, input.customerLocation);
      if (distanceKm === null) {
        throw new HttpError(
          400,
          "Detect your location or set it on the map to check delivery coverage."
        );
      }
      throw new HttpError(
        400,
        `Delivery location is ${distanceKm.toFixed(1)} km from ${store.name}, outside its ${getDeliveryRadiusKm(store.deliverySettings?.radiusKm)} km delivery radius`
      );
    }

    const product = state.products.find(
      (p) =>
        p.id === input.productId &&
        p.businessId === user.businessId &&
        p.isActive &&
        !p.deletedAt
    );
    if (!product) throw new HttpError(404, "Product not found");
    const quantity = Math.max(1, input.quantity);
    const amountPaise = product.sellingPricePaise * quantity;
    const validPayment =
      Number.isSafeInteger(amountPaise) &&
      amountPaise > 0 &&
      verifyPaymentProofToken(input.onlinePayment.proofToken, {
        businessId: user.businessId,
        userId: user.id,
        amountPaise,
        provider: input.onlinePayment.provider,
        paymentOrderId: input.onlinePayment.paymentOrderId,
        transactionId: input.onlinePayment.transactionId,
      });
    if (!validPayment) {
      throw new HttpError(400, "Subscription payment could not be verified. Please retry checkout.");
    }

    const intervalDays = input.frequency === "daily" ? 1 : input.frequency === "weekly" ? 7 : 30;
    const nextDelivery = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    profile.subscriptions!.unshift({
      id: uid("sub"),
      storeId: input.storeId,
      productId: product.id,
      productName: product.name,
      unit: product.unit,
      unitPricePaise: product.sellingPricePaise,
      quantity,
      frequency: input.frequency,
      status: "active",
      nextDeliveryDate: nextDelivery,
      skippedDates: [],
      deliveryAddress: input.deliveryAddress.trim(),
      deliveryZipcode: (input.deliveryZipcode ?? "").trim(),
      customerLocation: input.customerLocation,
      initialPaymentAmountPaise: amountPaise,
      paymentProvider: input.onlinePayment.provider,
      paymentOrderId: input.onlinePayment.paymentOrderId,
      paymentTransactionId: input.onlinePayment.transactionId,
      createdAt: now,
    });
  } else if (input.action === "update_subscription") {
    const sub = profile.subscriptions!.find((s) => s.id === input.subscriptionId);
    if (!sub) throw new HttpError(404, "Subscription not found");
    if (input.mode === "pause") sub.status = "paused";
    else if (input.mode === "resume") sub.status = "active";
    else if (input.mode === "update_qty" && input.quantity) {
      sub.quantity = Math.max(1, input.quantity);
    } else if (input.mode === "skip_next") {
      sub.skippedDates.push(sub.nextDeliveryDate);
      const stepDays =
        sub.frequency === "daily" ? 1 : sub.frequency === "weekly" ? 7 : 30;
      const next = new Date(
        new Date(sub.nextDeliveryDate).getTime() + stepDays * 24 * 60 * 60 * 1000
      );
      sub.nextDeliveryDate = next.toISOString().slice(0, 10);
    }
  }

  return profile;
}

export function updateDeliveryOrderInState(
  state: DatabaseState,
  user: SafeUser,
  input: {
    orderId: string;
    action:
      | "assign"
      | "accept"
      | "reject"
      | "advance"
      | "pickup_proof"
      | "arrived"
      | "deliver"
      | "fail"
      | "cancel"
      | "rate";
    deliveryPersonId?: string;
    nextStatus?: DeliveryOrderStatus;
    otp?: string;
    collectedMethod?: "cash" | "upi";
    reason?: string;
    pickupProofImages?: string[];
    orderRating?: number;
    deliveryPersonRating?: number;
    feedback?: string;
  }
): DeliveryOrder {
  const order = state.deliveryOrders.find(
    (o) => o.id === input.orderId && o.businessId === user.businessId
  );
  if (!order) throw new HttpError(404, "Delivery order not found");

  const now = new Date().toISOString();

  if (input.action === "rate") {
    if (user.role !== "customer" || order.customerId !== user.id) {
      throw new HttpError(403, "Only the customer who placed this order can rate it");
    }
    if (order.status !== "delivered") {
      throw new HttpError(400, "You can rate an order after it is delivered");
    }
    const orderRating = input.orderRating;
    if (
      typeof orderRating !== "number" ||
      !Number.isInteger(orderRating) ||
      orderRating < 1 ||
      orderRating > 5
    ) {
      throw new HttpError(400, "Choose an order rating from 1 to 5 stars");
    }
    if (
      input.deliveryPersonRating !== undefined &&
      (!Number.isInteger(input.deliveryPersonRating) ||
        input.deliveryPersonRating < 1 ||
        input.deliveryPersonRating > 5)
    ) {
      throw new HttpError(400, "Choose a delivery person rating from 1 to 5 stars");
    }
    if (input.deliveryPersonRating !== undefined && !order.deliveryPersonId) {
      throw new HttpError(400, "This order has no assigned delivery person to rate");
    }
    order.customerRating = {
      orderRating,
      deliveryPersonRating: input.deliveryPersonRating,
      feedback: input.feedback?.trim() || undefined,
      ratedAt: now,
    };
    order.updatedAt = now;
    return order;
  }

  if (input.action === "assign") {
    if (!hasPermission(user.role, "delivery:assign")) {
      throw new HttpError(403, "Only Admin can assign delivery personnel");
    }
    const rider = state.users.find(
      (u) =>
        u.id === input.deliveryPersonId &&
        u.businessId === user.businessId &&
        u.role === "delivery_person" &&
        u.status === "active"
    );
    if (!rider) throw new HttpError(404, "Active delivery person not found");

    order.deliveryPersonId = rider.id;
    order.deliveryPersonName = rider.name;
    order.deliveryPersonPhone = rider.phone;
    order.vehicleNumber = rider.vehicleNumber;
    order.status = "assigned";
    order.updatedAt = now;
    order.statusHistory.push({
      status: "assigned",
      note: `Assigned to ${rider.name}`,
      updatedBy: user.name,
      timestamp: now,
    });
    return order;
  }

  if (input.action === "cancel") {
    const canCancel =
      (user.role === "customer" && order.customerId === user.id && order.status === "placed") ||
      hasPermission(user.role, "delivery:assign");
    if (!canCancel) {
      throw new HttpError(403, "Order cannot be cancelled at this stage");
    }
    order.status = "cancelled";
    order.failureReason = input.reason || "Cancelled";
    order.updatedAt = now;
    order.statusHistory.push({
      status: "cancelled",
      note: order.failureReason,
      updatedBy: user.name,
      timestamp: now,
    });
    // Restock items
    for (const item of order.items) {
      const inv = getOrCreateInventoryRecord(
        state,
        user.businessId,
        order.storeId,
        item.productId
      );
      inv.quantity += item.quantity;
      inv.updatedAt = now;
    }
    return order;
  }

  // Delivery execution actions (accept, reject, advance, deliver, fail)
  if (!hasPermission(user.role, "delivery:execute")) {
    throw new HttpError(403, "Permission denied for delivery execution");
  }
  if (user.role === "delivery_person" && order.deliveryPersonId !== user.id) {
    throw new HttpError(403, "This order is not assigned to you");
  }

  if (input.action === "accept") {
    order.status = "picked_up";
    order.statusHistory.push({
      status: "picked_up",
      note: "Accepted & picked up by rider",
      updatedBy: user.name,
      timestamp: now,
    });
  } else if (input.action === "reject") {
    order.status = "rejected";
    order.failureReason = input.reason || "Rider unavailable";
    order.deliveryPersonId = undefined;
    order.deliveryPersonName = undefined;
    order.statusHistory.push({
      status: "rejected",
      note: order.failureReason,
      updatedBy: user.name,
      timestamp: now,
    });
  } else if (input.action === "advance") {
    const next = input.nextStatus;
    if (order.status !== "picked_up" || next !== "out_for_delivery") {
      throw new HttpError(400, "A picked-up order can only advance to out for delivery");
    }
    if (!order.pickupProofImages?.length) {
      throw new HttpError(400, "Upload pickup photos before starting delivery");
    }
    order.status = next;
    order.statusHistory.push({
      status: next,
      note: `Status updated to ${next.replace(/_/g, " ")}`,
      updatedBy: user.name,
      timestamp: now,
    });
  } else if (input.action === "pickup_proof") {
    if (order.status !== "picked_up") {
      throw new HttpError(400, "Pickup photos can only be uploaded after pickup");
    }
    const images = input.pickupProofImages;
    if (
      !images?.length ||
      images.length > 3 ||
      images.some((image) => !image.startsWith("delivery-proofs/"))
    ) {
      throw new HttpError(400, "Upload between 1 and 3 valid pickup photos");
    }
    order.pickupProofImages = images;
    order.pickupProofUploadedAt = now;
  } else if (input.action === "arrived") {
    if (user.role !== "delivery_person") {
      throw new HttpError(403, "Only the assigned delivery person can notify arrival");
    }
    if (order.status !== "out_for_delivery") {
      throw new HttpError(400, "The order must be out for delivery before arrival can be reported");
    }
    if (order.arrivalNotifiedAt) {
      throw new HttpError(409, "The customer has already been notified that you arrived");
    }
    const distanceToCustomerKm = getDistanceKm(
      order.liveLocation,
      order.customerLocation
    );
    if (
      distanceToCustomerKm === null ||
      distanceToCustomerKm > 0.01 ||
      (order.liveLocation?.accuracyMeters !== undefined &&
        order.liveLocation.accuracyMeters > 10)
    ) {
      throw new HttpError(
        400,
        "You must be within 10 m of the customer with accurate GPS before notifying arrival"
      );
    }
    order.arrivalNotifiedAt = now;
    order.statusHistory.push({
      status: "out_for_delivery",
      note: "Delivery person arrived within the 10 m customer arrival zone",
      updatedBy: user.name,
      timestamp: now,
    });
  } else if (input.action === "deliver") {
    if (order.status !== "out_for_delivery") {
      throw new HttpError(400, "Start the delivery route before marking this order delivered");
    }
    if (
      order.paymentMethod === "prepaid_online" &&
      (!input.otp || input.otp.trim() !== order.deliveryOtp)
    ) {
      throw new HttpError(400, "Invalid 4-digit customer delivery OTP");
    }
    order.otpVerified = order.paymentMethod === "prepaid_online";
    order.status = "delivered";
    order.paymentCollected = true;
    if (order.paymentMethod !== "prepaid_online") {
      order.collectedMethod =
        input.collectedMethod || (order.paymentMethod === "upi_on_delivery" ? "upi" : "cash");
    }
    order.statusHistory.push({
      status: "delivered",
      note: `Delivered with OTP verification (${order.paymentCollected ? "Payment verified" : ""})`,
      updatedBy: user.name,
      timestamp: now,
    });
  } else if (input.action === "fail") {
    order.status = "failed";
    order.failureReason = input.reason || "Customer unreachable";
    order.statusHistory.push({
      status: "failed",
      note: order.failureReason,
      updatedBy: user.name,
      timestamp: now,
    });
  }

  order.updatedAt = now;
  appendAudit(state, {
    businessId: user.businessId,
    storeId: order.storeId,
    user,
    action: `DELIVERY_${input.action.toUpperCase()}`,
    entity: "delivery_order",
    entityId: order.id,
    details: `${order.orderNumber} -> ${order.status}`,
  });

  return order;
}
