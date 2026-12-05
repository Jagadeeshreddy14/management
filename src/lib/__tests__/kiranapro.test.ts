import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { calculateBillTotals, calculateLineAmounts } from "@/lib/money";
import { assertAuthorized, toSafeUser } from "@/lib/server/auth";
import { createSeedDatabaseState } from "@/lib/server/seed";
import {
  authenticateUser,
  createOnlineDeliveryOrderInState,
  createSaleInState,
  manageBranchZipcodeInState,
  processReturnInState,
  registerUserAccount,
  transferStockBetweenBranches,
  updateDeliveryLiveLocationInState,
  updateDeliveryOrderInState,
} from "@/lib/server/store-engine";
import { canAccessRoute, getDefaultRouteForRole } from "@/lib/rbac";

describe("KiranaPro GST & Precision Money Calculations", () => {
  it("computes tax-inclusive CGST/SGST accurately in integer paise", () => {
    const line = calculateLineAmounts({
      unitPricePaise: 10500,
      quantity: 2,
      itemDiscountPercent: 0,
      gstRatePercent: 5,
      taxPricingMode: "inclusive",
      isInterState: false,
    });
    assert.equal(line.lineTotalPaise, 21000);
    assert.equal(line.taxableValuePaise, 20000);
    assert.equal(line.totalTaxPaise, 1000);
    assert.equal(line.cgstPaise, 500);
    assert.equal(line.sgstPaise, 500);
    assert.equal(line.igstPaise, 0);
  });

  it("computes tax-exclusive IGST with bill-level discount", () => {
    const line = calculateLineAmounts({
      unitPricePaise: 10000,
      quantity: 2,
      itemDiscountPercent: 10,
      gstRatePercent: 18,
      taxPricingMode: "exclusive",
      isInterState: true,
    });
    assert.equal(line.taxableValuePaise, 18000);
    assert.equal(line.igstPaise, 3240);
    assert.equal(line.lineTotalPaise, 21240);

    const totals = calculateBillTotals(
      [{ ...line, quantity: 2, unitPricePaise: 10000 }],
      0,
      240
    );
    assert.equal(totals.billDiscountPaise, 240);
    assert.equal(totals.grandTotalPaise, 21000);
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

    const initialMilk = getMilkStock();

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
    assert.equal(getMilkStock(), initialMilk);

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
    assert.equal(failedSale.sale.status, "failed");
    assert.equal(getMilkStock(), initialMilk);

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
    assert.equal(completed.duplicate, false);
    assert.equal(getMilkStock(), initialMilk - 15);
    assert.equal(state.batches.find((b) => b.id === "batch_milk_1")!.quantity, 0);
    assert.equal(state.batches.find((b) => b.id === "batch_milk_2")!.quantity, 27);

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
    assert.equal(retry.duplicate, true);
    assert.equal(retry.sale.id, completed.sale.id);
    assert.equal(getMilkStock(), initialMilk - 15);
  });

  it("flags stock conflict on offline sync when server stock is lower than offline sale qty", () => {
    const state = createSeedDatabaseState();
    const cashier = toSafeUser(state.users.find((u) => u.id === "usr_cashier_1")!);
    const storeId = "store_indiranagar";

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

    assert.equal(synced.sale.syncConflict?.hasConflict, true);
    assert.equal(synced.sale.syncConflict?.resolved, false);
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

    assert.equal(ret.totalRefundPaise, 14500);
    assert.equal(sale.status, "partial_return");
    const stockAfter = state.inventory.find(
      (i) => i.storeId === sale.storeId && i.productId === "prod_fortune_oil"
    )!.quantity;
    assert.equal(stockAfter, stockBefore + 1);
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

    assert.equal(res.from.quantity, 13);
    assert.equal(res.to.quantity, 15);
  });
});

describe("KiranaPro RBAC & Account Security", () => {
  it("blocks pending/disabled accounts from login and prevents staff from accessing owner settings", () => {
    const state = createSeedDatabaseState();
    assert.throws(
      () => authenticateUser(state, "anitha.new@kiranapro.in", "Kirana@123"),
      /awaiting shop owner approval/
    );

    const reg = registerUserAccount(state, {
      name: "New Cashier",
      email: "newcashier@kiranapro.in",
      phone: "9845099111",
      password: "Password@1",
      role: "cashier",
    });
    assert.equal(reg.status, "pending_approval");

    const cashier = toSafeUser(state.users.find((u) => u.id === "usr_cashier_1")!);
    assert.throws(
      () => assertAuthorized(cashier, "settings:manage"),
      /Permission denied/
    );
    assert.throws(
      () => assertAuthorized(cashier, "staff:manage"),
      /Permission denied/
    );

    const owner = toSafeUser(state.users.find((u) => u.id === "usr_owner_1")!);
    assert.equal(assertAuthorized(owner, "settings:manage").id, owner.id);
  });

  it("enforces role-based login (email or mobile + expectedRole), route guards, customer orders, and OTP delivery", () => {
    const state = createSeedDatabaseState();

    // Role mismatch rejected
    assert.throws(
      () => authenticateUser(state, "customer@kiranapro.in", "Kirana@123", "cashier"),
      /Role mismatch/
    );

    // Mobile login works for delivery person and customer
    const rider = authenticateUser(state, "9845066778", "Kirana@123", "delivery_person");
    assert.equal(rider.role, "delivery_person");
    assert.equal(getDefaultRouteForRole(rider.role), "/delivery");
    assert.equal(canAccessRoute(rider.role, "/delivery"), true);
    assert.equal(canAccessRoute(rider.role, "/settings"), false);

    const customer = authenticateUser(state, "9900112233", "Kirana@123", "customer");
    assert.equal(customer.role, "customer");
    assert.equal(getDefaultRouteForRole(customer.role), "/shop");
    assert.equal(canAccessRoute(customer.role, "/shop"), true);
    assert.equal(canAccessRoute(customer.role, "/pos"), false);

    // Pending delivery person cannot sign in until approved
    const pendingRider = registerUserAccount(state, {
      name: "New Rider",
      email: "rider.pending@kiranapro.in",
      phone: "9845077889",
      password: "Password@1",
      role: "delivery_person",
      vehicleNumber: "KA-01-AB-1234",
    });
    assert.equal(pendingRider.status, "pending_approval");
    assert.throws(
      () => authenticateUser(state, "rider.pending@kiranapro.in", "Password@1", "delivery_person"),
      /awaiting shop owner approval/
    );

    // Unserviceable zipcode rejected when restrictDeliveryToZipcodes is active
    assert.throws(
      () =>
        createOnlineDeliveryOrderInState(state, customer, {
          storeId: "store_indiranagar",
          deliveryAddress: "99, Outer Ring Road",
          deliveryZipcode: "560099",
          paymentMethod: "cod",
          items: [{ productId: "prod_tata_tea", quantity: 1 }],
        }),
      /Delivery is not available in zipcode 560099/
    );

    // Non-owner staff cannot add delivery zipcodes
    const cashier = toSafeUser(state.users.find((u) => u.id === "usr_cashier_1")!);
    assert.throws(
      () =>
        manageBranchZipcodeInState(state, cashier, {
          storeId: "store_indiranagar",
          action: "add",
          code: "560099",
          areaName: "Marathahalli",
        }),
      /Only shop owner or admin/
    );

    // Owner adds zipcode 560099 -> order now succeeds
    const owner = toSafeUser(state.users.find((u) => u.id === "usr_owner_1")!);
    manageBranchZipcodeInState(state, owner, {
      storeId: "store_indiranagar",
      action: "add",
      code: "560099",
      areaName: "Marathahalli",
      deliveryChargePaise: 3000,
    });

    // Customer places online order -> Owner assigns rider -> Rider shares live GPS -> Verifies OTP
    const order = createOnlineDeliveryOrderInState(state, customer, {
      storeId: "store_indiranagar",
      deliveryAddress: "14, 7th Cross, Indiranagar",
      deliveryZipcode: "560099",
      customerLocation: { latitude: 12.9716, longitude: 77.5946 },
      paymentMethod: "cod",
      items: [{ productId: "prod_tata_tea", quantity: 1 }],
    });
    assert.equal(order.status, "placed");
    assert.equal(order.deliveryOtp.length, 4);
    assert.equal(order.deliveryZipcode, "560099");

    const assigned = updateDeliveryOrderInState(state, owner, {
      orderId: order.id,
      action: "assign",
      deliveryPersonId: rider.id,
    });
    assert.equal(assigned.status, "assigned");

    updateDeliveryOrderInState(state, rider, { orderId: order.id, action: "accept" });
    const tracked = updateDeliveryLiveLocationInState(state, rider, {
      orderId: order.id,
      latitude: 12.975,
      longitude: 77.61,
      accuracyMeters: 12,
    });
    assert.equal(tracked.liveLocation?.latitude, 12.975);

    assert.throws(
      () =>
        updateDeliveryOrderInState(state, rider, {
          orderId: order.id,
          action: "deliver",
          otp: "0000",
        }),
      /Invalid 4-digit customer delivery OTP/
    );

    const delivered = updateDeliveryOrderInState(state, rider, {
      orderId: order.id,
      action: "deliver",
      otp: order.deliveryOtp,
      collectedMethod: "cash",
    });
    assert.equal(delivered.status, "delivered");
    assert.equal(delivered.otpVerified, true);
    assert.equal(delivered.paymentCollected, true);

    // Live GPS tracking stops once delivered
    assert.throws(
      () =>
        updateDeliveryLiveLocationInState(state, rider, {
          orderId: order.id,
          latitude: 12.98,
          longitude: 77.62,
        }),
      /Tracking is stopped/
    );
  });
});
