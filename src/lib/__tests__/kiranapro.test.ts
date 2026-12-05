import { describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { calculateBillTotals, calculateLineAmounts } from "@/lib/money";
import { assertAuthorized, toSafeUser } from "@/lib/server/auth";
import { createSeedDatabaseState } from "@/lib/server/seed";
import {
  authenticateUser,
  createSaleInState,
  processReturnInState,
  registerUserAccount,
  transferStockBetweenBranches,
} from "@/lib/server/store-engine";

describe("KiranaPro GST & Precision Money Calculations", () => {
  it("computes tax-inclusive CGST/SGST accurately in integer paise", () => {
    const line = calculateLineAmounts({
      unitPricePaise: 10500, // ₹105.00 inclusive of 5% GST
      quantity: 2,
      itemDiscountPercent: 0,
      gstRatePercent: 5,
      taxPricingMode: "inclusive",
      isInterState: false,
    });
    expect(line.lineTotalPaise).toBe(21000);
    expect(line.taxableValuePaise).toBe(20000);
    expect(line.totalTaxPaise).toBe(1000);
    expect(line.cgstPaise).toBe(500);
    expect(line.sgstPaise).toBe(500);
    expect(line.igstPaise).toBe(0);
  });

  it("computes tax-exclusive IGST with bill-level discount", () => {
    const line = calculateLineAmounts({
      unitPricePaise: 10000,
      quantity: 2,
      itemDiscountPercent: 10, // 18000 net
      gstRatePercent: 18,
      taxPricingMode: "exclusive",
      isInterState: true,
    });
    expect(line.taxableValuePaise).toBe(18000);
    expect(line.igstPaise).toBe(3240);
    expect(line.lineTotalPaise).toBe(21240);

    const totals = calculateBillTotals(
      [{ ...line, quantity: 2, unitPricePaise: 10000 }],
      0,
      240
    );
    expect(totals.billDiscountPaise).toBe(240);
    expect(totals.grandTotalPaise).toBe(21000);
  });
});

describe("KiranaPro POS, FEFO Inventory, Idempotency & Offline Conflicts", () => {
  it("deducts inventory exactly once via FEFO and skips stock deduction for held/failed/cancelled bills", () => {
    const state = createSeedDatabaseState();
    const cashier = toSafeUser(state.users.find((u) => u.id === "usr_cashier_1")!);
    const storeId = "store_indiranagar";

    const getMilkStock = () =>
      state.inventory.find((i) => i.storeId === storeId && i.productId === "prod_amul_milk")!
        .quantity;

    const initialMilk = getMilkStock(); // 42 (batch_milk_1 = 12 expiring sooner, batch_milk_2 = 30)

    // 1. Held bill must NOT deduct stock
    createSaleInState(state, cashier, {
      idempotencyKey: crypto.randomUUID(),
      storeId,
      isInterState: false,
      billDiscountPercent: 0,
      billDiscountPaise: 0,
      status: "held",
      offlineCreated: false,
      items: [{ productId: "prod_amul_milk", quantity: 5, discountPercent: 0 }],
      payments: [],
    });
    expect(getMilkStock()).toBe(initialMilk);

    // 2. Failed payment must NOT deduct stock
    const failedSale = createSaleInState(state, cashier, {
      idempotencyKey: crypto.randomUUID(),
      storeId,
      isInterState: false,
      billDiscountPercent: 0,
      billDiscountPaise: 0,
      status: "completed",
      offlineCreated: false,
      items: [{ productId: "prod_amul_milk", quantity: 5, discountPercent: 0 }],
      payments: [{ method: "upi", amountPaise: 36000, status: "failed" }],
    });
    expect(failedSale.sale.status).toBe("failed");
    expect(getMilkStock()).toBe(initialMilk);

    // 3. Completed sale deducts 15 units -> 12 from batch_milk_1 (earliest expiry), 3 from batch_milk_2
    const idemKey = crypto.randomUUID();
    const completed = createSaleInState(state, cashier, {
      idempotencyKey: idemKey,
      storeId,
      isInterState: false,
      billDiscountPercent: 0,
      billDiscountPaise: 0,
      status: "completed",
      offlineCreated: false,
      items: [{ productId: "prod_amul_milk", quantity: 15, discountPercent: 0 }],
      payments: [
        { method: "cash", amountPaise: 50000, status: "success" },
        { method: "upi", amountPaise: 58000, status: "success" },
      ],
    });
    expect(completed.duplicate).toBe(false);
    expect(getMilkStock()).toBe(initialMilk - 15);
    expect(state.batches.find((b) => b.id === "batch_milk_1")!.quantity).toBe(0);
    expect(state.batches.find((b) => b.id === "batch_milk_2")!.quantity).toBe(27);

    // 4. Re-submitting same idempotencyKey must NOT deduct again
    const retry = createSaleInState(state, cashier, {
      idempotencyKey: idemKey,
      storeId,
      isInterState: false,
      billDiscountPercent: 0,
      billDiscountPaise: 0,
      status: "completed",
      offlineCreated: true,
      items: [{ productId: "prod_amul_milk", quantity: 15, discountPercent: 0 }],
      payments: [{ method: "cash", amountPaise: 108000, status: "success" }],
    });
    expect(retry.duplicate).toBe(true);
    expect(retry.sale.id).toBe(completed.sale.id);
    expect(getMilkStock()).toBe(initialMilk - 15);
  });

  it("flags stock conflict on offline sync when server stock is lower than offline sale qty", () => {
    const state = createSeedDatabaseState();
    const cashier = toSafeUser(state.users.find((u) => u.id === "usr_cashier_1")!);
    const storeId = "store_indiranagar"; // Fortune oil has 9 units

    const synced = createSaleInState(state, cashier, {
      idempotencyKey: crypto.randomUUID(),
      storeId,
      isInterState: false,
      billDiscountPercent: 0,
      billDiscountPaise: 0,
      status: "completed",
      offlineCreated: true,
      deviceId: "dev_tablet_1",
      items: [{ productId: "prod_fortune_oil", quantity: 12, discountPercent: 0 }],
      payments: [{ method: "cash", amountPaise: 174000, status: "success" }],
    });

    expect(synced.sale.syncConflict?.hasConflict).toBe(true);
    expect(synced.sale.syncConflict?.resolved).toBe(false);
  });

  it("processes partial returns and restocks only when inspected & approved", () => {
    const state = createSeedDatabaseState();
    const cashier = toSafeUser(state.users.find((u) => u.id === "usr_cashier_1")!);
    const sale = state.sales.find((s) => s.id === "sale_seed_1001")!;
    const oilItem = sale.items.find((i) => i.productId === "prod_fortune_oil")!;
    const stockBefore = state.inventory.find(
      (i) => i.storeId === sale.storeId && i.productId === "prod_fortune_oil"
    )!.quantity;

    const ret = processReturnInState(state, cashier, {
      saleId: sale.id,
      storeId: sale.storeId,
      returnType: "partial",
      refundMethod: "cash",
      reason: "Seal intact",
      items: [{ saleItemId: oilItem.id, quantity: 1, restockAfterInspection: true }],
    });

    expect(ret.totalRefundPaise).toBe(14500);
    expect(sale.status).toBe("partial_return");
    const stockAfter = state.inventory.find(
      (i) => i.storeId === sale.storeId && i.productId === "prod_fortune_oil"
    )!.quantity;
    expect(stockAfter).toBe(stockBefore + 1);
  });

  it("transfers stock cleanly between branches", () => {
    const state = createSeedDatabaseState();
    const owner = toSafeUser(state.users.find((u) => u.id === "usr_owner_1")!);

    const res = transferStockBetweenBranches(state, owner, {
      fromStoreId: "store_indiranagar",
      toStoreId: "store_koramangala",
      productId: "prod_tata_tea",
      quantity: 5,
      reason: "Weekend demand",
    });

    expect(res.from.quantity).toBe(13);
    expect(res.to.quantity).toBe(15);
  });
});

describe("KiranaPro RBAC & Account Security", () => {
  it("blocks pending/disabled accounts from login and prevents staff from accessing owner settings", () => {
    const state = createSeedDatabaseState();
    expect(() => authenticateUser(state, "anitha.new@kiranapro.in", "Kirana@123")).toThrow(
      /awaiting shop owner approval/
    );

    const reg = registerUserAccount(state, {
      name: "New Cashier",
      email: "newcashier@kiranapro.in",
      phone: "9845099111",
      password: "Password@1",
      role: "cashier",
    });
    expect(reg.status).toBe("pending_approval");

    const cashier = toSafeUser(state.users.find((u) => u.id === "usr_cashier_1")!);
    expect(() => assertAuthorized(cashier, "settings:manage")).toThrow(/Permission denied/);
    expect(() => assertAuthorized(cashier, "staff:manage")).toThrow(/Permission denied/);

    const owner = toSafeUser(state.users.find((u) => u.id === "usr_owner_1")!);
    expect(assertAuthorized(owner, "settings:manage").id).toBe(owner.id);
  });
});
