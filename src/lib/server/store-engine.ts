import crypto from "node:crypto";
import type {
  AuditLog,
  Business,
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
import { hasPermission } from "@/lib/rbac";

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
  email: string,
  password: string
): SafeUser {
  const user = state.users.find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new HttpError(401, "Invalid email or password");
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

export function registerUserAccount(
  state: DatabaseState,
  input: {
    name: string;
    email: string;
    phone: string;
    password: string;
    role: UserRole;
    businessName?: string;
    storeId?: string;
  }
): SafeUser {
  const exists = state.users.some(
    (u) => u.email.toLowerCase() === input.email.trim().toLowerCase()
  );
  if (exists) {
    throw new HttpError(409, "An account with this email already exists");
  }

  const now = new Date().toISOString();

  if (input.role === "shop_owner") {
    const businessId = uid("biz");
    const storeId = uid("store");
    const biz: Business = {
      id: businessId,
      name: input.businessName || `${input.name}'s Kirana Store`,
      address: "Main Market Road",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560001",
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
      isPrimary: true,
      isActive: true,
      onlineOrderingEnabled: true,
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

  // Staff / Delivery / Customer registration attached to primary demo business unless specified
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
    passwordHash: hashPassword(input.password),
    createdAt: now,
    updatedAt: now,
  };
  state.users.push(newUser);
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
