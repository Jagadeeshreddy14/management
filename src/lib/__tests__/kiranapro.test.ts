import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { calculateBillTotals, calculateLineAmounts } from "@/lib/money";
import { assertAuthorized, toSafeUser, verifyPassword } from "@/lib/server/auth";
import { createEmptyDatabaseState, createSeedDatabaseState } from "@/lib/server/seed";
import {
  completePasswordReset,
  issuePasswordResetToken,
} from "@/lib/server/password-reset";
import {
  authenticateGoogleUser,
  authenticateUser,
  calculateOnlineOrderQuoteInState,
  createOnlineDeliveryOrderInState,
  createSaleInState,
  createStoreBranchInState,
  deleteStoreBranchInState,
  manageBranchZipcodeInState,
  processReturnInState,
  registerUserAccount,
  toggleStoreBranchStatusInState,
  transferStockBetweenBranches,
  updateCustomerAccountInState,
  updateDeliveryLiveLocationInState,
  updateDeliveryOrderInState,
  updateStoreBranchInState,
  updateStoreDeliverySettingsInState,
} from "@/lib/server/store-engine";
import {
  canAccessRoute,
  getDefaultRouteForRole,
  hasPermission,
} from "@/lib/rbac";
import { adminBootstrapSchema, registerSchema } from "@/lib/validation/schemas";
import { deliveryOrderToInvoiceSale } from "@/lib/invoice";
import {
  renderInvoiceEmailHtml,
  sendInvoiceEmail,
  sendOrderMilestoneEmail,
} from "@/lib/server/email";
import { getCategoryImageUrl, getProductImageUrl } from "@/lib/product-images";
import { generateQrMatrix } from "@/lib/qr";
import {
  buildCustomerWhatsAppAlertUrl,
  describeOrderMilestone,
} from "@/lib/notifications";
import { getFirestoreStateDocumentPath } from "@/lib/server/repository";
import { getApplicationOrigin } from "@/lib/server/application-origin";
import { registerSchema } from "@/lib/validation/schemas";
import { getCloudinaryClient } from "@/lib/server/cloudinary-client";
import { v2 as cloudinary } from "cloudinary";
import { NextRequest } from "next/server";
import { GET as searchLocation } from "@/app/api/location/search/route";
import {
  createPhonePeMerchantOrderId,
  signPaymentProofToken,
  verifyPhonePeMerchantOrderId,
  verifyRazorpayPaymentSignature,
} from "@/lib/server/payments";

describe("Demo workspace storage", () => {
  it("uses a separate Firestore document for demo data", () => {
    assert.equal(getFirestoreStateDocumentPath(false), "kiranapro_state/primary");
    assert.equal(getFirestoreStateDocumentPath(true), "kiranapro_state/demo");
  });
});

describe("Application origin", () => {
  it("uses the public production URL rather than an internal localhost request URL", () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousAppBaseUrl = process.env.APP_BASE_URL;
    const previousRenderUrl = process.env.RENDER_EXTERNAL_URL;
    process.env.NODE_ENV = "production";
    delete process.env.APP_BASE_URL;
    delete process.env.RENDER_EXTERNAL_URL;

    try {
      assert.equal(
        getApplicationOrigin("http://localhost:10000"),
        "https://management-5a38.onrender.com"
      );
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousAppBaseUrl === undefined) delete process.env.APP_BASE_URL;
      else process.env.APP_BASE_URL = previousAppBaseUrl;
      if (previousRenderUrl === undefined) delete process.env.RENDER_EXTERNAL_URL;
      else process.env.RENDER_EXTERNAL_URL = previousRenderUrl;
    }
  });
});

describe("Cloudinary delivery photo configuration", () => {
  it("supports the standard CLOUDINARY_URL deployment variable", () => {
    const previousUrl = process.env.CLOUDINARY_URL;
    const previousCloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const previousApiKey = process.env.CLOUDINARY_API_KEY;
    const previousApiSecret = process.env.CLOUDINARY_API_SECRET;
    process.env.CLOUDINARY_URL =
      "cloudinary://test-api-key:test-api-secret@test-cloud";
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    try {
      const client = getCloudinaryClient();
      assert.equal(client?.config().cloud_name, "test-cloud");
    } finally {
      if (previousUrl === undefined) delete process.env.CLOUDINARY_URL;
      else process.env.CLOUDINARY_URL = previousUrl;
      if (previousCloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
      else process.env.CLOUDINARY_CLOUD_NAME = previousCloudName;
      if (previousApiKey === undefined) delete process.env.CLOUDINARY_API_KEY;
      else process.env.CLOUDINARY_API_KEY = previousApiKey;
      if (previousApiSecret === undefined) delete process.env.CLOUDINARY_API_SECRET;
      else process.env.CLOUDINARY_API_SECRET = previousApiSecret;
      cloudinary.config(true);
    }
  });
});

describe("Fresh workspace bootstrap", () => {
  it("starts empty and creates the first owner using submitted business details", () => {
    const state = createEmptyDatabaseState();
    assert.equal(state.businesses.length, 0);
    assert.equal(state.products.length, 0);
    assert.equal(state.users.length, 0);

    assert.throws(
      () =>
        registerUserAccount(state, {
          name: "Customer Name",
          email: "customer@example.test",
          phone: "9876543210",
          password: "secure-pass",
          role: "customer",
        }),
      /Create the first shop owner account/
    );

    const owner = registerUserAccount(state, {
      name: "New Owner",
      email: "owner@example.test",
      phone: "9876543210",
      password: "secure-pass",
      role: "shop_owner",
      businessName: "Fresh Market",
      businessAddress: "25 Market Street",
      businessCity: "Pune",
      businessState: "Maharashtra",
      businessPincode: "411001",
    });

    assert.equal(owner.role, "shop_owner");
    assert.equal(state.businesses[0].city, "Pune");
    assert.equal(state.businesses[0].pincode, "411001");
    assert.equal(state.stores[0].latitude, undefined);
    assert.equal(state.stores[0].longitude, undefined);
  });
});

describe("Customer-only registration", () => {
  it("defaults public signup to customer and rejects Admin registration", () => {
    const customerInput = {
      name: "New Customer",
      email: "customer@example.test",
      phone: "9876543210",
      password: "secure-pass",
    };

    assert.equal(registerSchema.parse(customerInput).role, "customer");
    assert.equal(
      registerSchema.safeParse({ ...customerInput, role: "shop_owner" }).success,
      false
    );
  });
});

describe("Initial Admin bootstrap validation", () => {
  it("requires an Admin profile and complete business details", () => {
    const bootstrapInput = {
      name: "Shop Admin",
      email: "admin@example.test",
      phone: "9876543210",
      password: "secure-pass",
      businessName: "Fresh Market",
      businessAddress: "25 Market Street",
      businessCity: "Pune",
      businessState: "Maharashtra",
      businessPincode: "411001",
    };

    assert.equal(adminBootstrapSchema.safeParse(bootstrapInput).success, true);
    assert.equal(
      adminBootstrapSchema.safeParse({ ...bootstrapInput, businessPincode: "41100" }).success,
      false
    );
  });
});

describe("Password recovery", () => {
  it("uses expiring, one-time tokens and advances the account session version", () => {
    const state = createSeedDatabaseState();
    const customer = state.users.find((user) => user.role === "customer")!;
    const now = Date.now();
    const issued = issuePasswordResetToken(state, customer.email, now);

    assert.ok(issued);
    assert.notEqual(state.passwordResetTokens[0].tokenHash, issued.token);
    assert.equal(issuePasswordResetToken(state, customer.email, now + 30_000), null);
    assert.equal(completePasswordReset(state, issued.token, "NewPassword!23", now + 1_000), true);
    assert.equal(verifyPassword("NewPassword!23", customer.passwordHash), true);
    assert.equal(customer.sessionVersion, 1);
    assert.equal(state.passwordResetTokens.length, 0);
    assert.equal(completePasswordReset(state, issued.token, "AnotherPassword!23", now + 2_000), false);
  });

  it("does not issue tokens for unknown accounts or accept expired tokens", () => {
    const state = createSeedDatabaseState();
    assert.equal(issuePasswordResetToken(state, "missing@example.test"), null);

    const customer = state.users.find((user) => user.role === "customer")!;
    const issued = issuePasswordResetToken(state, customer.email, 1_000_000);
    assert.ok(issued);
    assert.equal(completePasswordReset(state, issued.token, "NewPassword!23", 2_801_001), false);
  });
});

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

describe("PhonePe payment order claims", () => {
  it("binds the signed merchant order ID to its customer, business, and amount", () => {
    const merchantOrderId = createPhonePeMerchantOrderId({
      businessId: "biz_123",
      userId: "user_456",
      amountPaise: 28500,
    });

    assert.equal(merchantOrderId.length <= 63, true);
    assert.equal(
      verifyPhonePeMerchantOrderId({
        merchantOrderId,
        businessId: "biz_123",
        userId: "user_456",
      })?.amountPaise,
      28500
    );
    assert.equal(
      verifyPhonePeMerchantOrderId({
        merchantOrderId,
        businessId: "biz_123",
        userId: "another_user",
      }),
      null
    );

    const tamperedOrderId = merchantOrderId.replace(/-([0-9A-Z]+)-[0-9A-F]{12}-/, "-1-$1-");
    assert.equal(
      verifyPhonePeMerchantOrderId({
        merchantOrderId: tamperedOrderId,
        businessId: "biz_123",
        userId: "user_456",
      }),
      null
    );
  });
});

describe("Paid customer subscription plans", () => {
  it("rejects unverified plans and records the paid first delivery", () => {
    const state = createSeedDatabaseState();
    const customerRaw = state.users.find((user) => user.role === "customer");
    const product = state.products.find((item) => item.id === "prod_aashirvaad_5kg");
    const store = state.stores.find((item) => item.id === "store_indiranagar");
    assert.ok(customerRaw && product && store);
    const customer = toSafeUser(customerRaw);
    const quantity = 2;
    const amountPaise = product.sellingPricePaise * quantity;

    assert.throws(
      () =>
        updateCustomerAccountInState(state, customer, {
          action: "create_subscription",
          storeId: store.id,
          productId: product.id,
          quantity,
          frequency: "weekly",
          deliveryAddress: "14, 7th Cross, Indiranagar",
          deliveryZipcode: "560038",
          customerLocation: { latitude: 12.9784, longitude: 77.6408 },
          onlinePayment: {
            provider: "phonepe",
            paymentOrderId: "PP-invalid",
            transactionId: "txn_invalid",
            proofToken: "not-a-valid-proof",
          },
        }),
      /Subscription payment could not be verified/
    );

    const paymentOrderId = "PP-weekly-plan-123";
    const transactionId = "phonepe-txn-123";
    const proofToken = signPaymentProofToken({
      businessId: customer.businessId,
      userId: customer.id,
      amountPaise,
      provider: "phonepe",
      paymentOrderId,
      transactionId,
    });
    const profile = updateCustomerAccountInState(state, customer, {
      action: "create_subscription",
      storeId: store.id,
      productId: product.id,
      quantity,
      frequency: "weekly",
      deliveryAddress: "14, 7th Cross, Indiranagar",
      deliveryZipcode: "560038",
      customerLocation: { latitude: 12.9784, longitude: 77.6408 },
      onlinePayment: {
        provider: "phonepe",
        paymentOrderId,
        transactionId,
        proofToken,
      },
    });

    assert.equal(profile.subscriptions?.[0].initialPaymentAmountPaise, amountPaise);
    assert.equal(profile.subscriptions?.[0].paymentTransactionId, transactionId);
    assert.equal(profile.subscriptions?.[0].deliveryZipcode, "560038");
  });
});

describe("Store-radius delivery coverage", () => {
  it("accepts a mapped location within the store radius without a postal code", () => {
    const state = createSeedDatabaseState();
    const customer = toSafeUser(state.users.find((user) => user.role === "customer")!);
    const branch = state.stores.find((store) => store.id === "store_indiranagar")!;

    const order = createOnlineDeliveryOrderInState(state, customer, {
      storeId: branch.id,
      deliveryAddress: "Kengeri, Bengaluru",
      deliveryZipcode: "",
      customerLocation: {
        latitude: branch.latitude! + 0.01,
        longitude: branch.longitude!,
      },
      invoiceEmail: "invoice@example.test",
      paymentMethod: "cod",
      items: [{ productId: "prod_tata_tea", quantity: 1 }],
    });

    assert.equal(order.deliveryZipcode, "");
    assert.equal(order.invoiceEmail, "invoice@example.test");
  });
});

describe("Storefront coupon configuration", () => {
  it("uses saved coupon rules and rejects disabled coupon codes", () => {
    const state = createSeedDatabaseState();
    const customer = toSafeUser(
      state.users.find((user) => user.role === "customer")!
    );
    const business = state.businesses.find(
      (item) => item.id === customer.businessId
    )!;
    business.storefrontCoupons = [
      {
        id: "coupon_welcome20",
        code: "WELCOME20",
        title: "20% off up to ₹10",
        discountType: "percent",
        discountValue: 20,
        minOrderAmountPaise: 0,
        maxDiscountPaise: 1000,
        isActive: true,
      },
      {
        id: "coupon_fixed90",
        code: "FIXED90",
        title: "₹90 off",
        discountType: "fixed",
        discountValue: 9000,
        minOrderAmountPaise: 0,
        maxDiscountPaise: 5000,
        isActive: true,
      },
    ];
    const input = {
      storeId: "store_indiranagar",
      deliveryZipcode: "560038",
      customerLocation: { latitude: 12.9784, longitude: 77.6408 },
      couponCode: "welcome20",
      items: [{ productId: "prod_aashirvaad_5kg", quantity: 1 }],
    };

    const quote = calculateOnlineOrderQuoteInState(state, customer, input);
    assert.equal(quote.appliedCoupon, "WELCOME20");
    assert.equal(quote.discountPaise, 1000);

    const fixedQuote = calculateOnlineOrderQuoteInState(state, customer, {
      ...input,
      couponCode: "FIXED90",
    });
    assert.equal(fixedQuote.discountPaise, 9000);

    business.storefrontCoupons[0].isActive = false;
    assert.throws(
      () => calculateOnlineOrderQuoteInState(state, customer, input),
      /invalid or inactive/
    );
  });
});

describe("Delivery PIN finder", () => {
  it("uses an exact Indian postal-code search for six-digit PINs", async () => {
    const originalFetch = globalThis.fetch;
    let upstreamUrl = "";
    globalThis.fetch = async (input) => {
      upstreamUrl = String(input);
      return new Response(
        JSON.stringify([
          {
            display_name: "560038, Indiranagar, Bengaluru, Karnataka, India",
            lat: "12.9797342",
            lon: "77.6416716",
            type: "postcode",
            address: { postcode: "560038", suburb: "Indiranagar", city: "Bengaluru" },
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    try {
      const response = await searchLocation(
        new NextRequest("http://localhost/api/location/search?q=560038")
      );
      const data = await response.json();
      const upstreamParams = new URL(upstreamUrl).searchParams;

      assert.equal(response.status, 200);
      assert.equal(upstreamParams.get("postalcode"), "560038");
      assert.equal(upstreamParams.get("q"), null);
      assert.equal(data.results[0].zipcode, "560038");
      assert.equal(data.results[0].areaName, "Indiranagar");
    } finally {
      globalThis.fetch = originalFetch;
    }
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
  it("allows Admin to manage portal access and assign delivery personnel", () => {
    const owner = toSafeUser(createSeedDatabaseState().users[0]);
    assert.equal(getDefaultRouteForRole(owner.role), "/");
    assert.equal(hasPermission(owner.role, "delivery:assign"), true);
    assert.equal(hasPermission(owner.role, "delivery:execute"), false);
    for (const route of [
      "/",
      "/pos",
      "/products",
      "/inventory",
      "/delivery",
      "/shop",
      "/staff",
      "/settings",
    ]) {
      assert.equal(canAccessRoute(owner.role, route), true, `Admin should access ${route}`);
    }
  });

  describe("Google account sign-in", () => {
    it("matches verified Google emails to existing accounts and preserves their role", () => {
      const state = createSeedDatabaseState();
      const owner = state.users.find((user) => user.id === "usr_owner_1")!;
      const authenticated = authenticateGoogleUser(
        state,
        ` ${owner.email.toUpperCase()} `
      );

      assert.equal(authenticated.id, owner.id);
      assert.equal(authenticated.role, "shop_owner");
      assert.ok(authenticated.lastLoginAt);
      assert.equal(state.auditLogs[0]?.action, "USER_LOGIN");
      assert.match(state.auditLogs[0]?.details ?? "", /logged in with Google/);
    });

    it("rejects unlinked, pending, and disabled accounts", () => {
      const state = createSeedDatabaseState();
      assert.throws(
        () => authenticateGoogleUser(state, "unlinked@example.test"),
        /No KiranaPro account is linked/
      );

      const pending = state.users.find((user) => user.status === "pending_approval")!;
      assert.throws(
        () => authenticateGoogleUser(state, pending.email),
        /awaiting shop owner approval/
      );

      const disabled = state.users.find((user) => user.id === "usr_owner_1")!;
      disabled.status = "disabled";
      assert.throws(
        () => authenticateGoogleUser(state, disabled.email),
        /account has been disabled/
      );
    });
  });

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

  it("signs in active accounts by credentials and routes each role to its portal", () => {
    const state = createSeedDatabaseState();

    const cashierAccount = state.users.find((user) => user.id === "usr_cashier_1")!;
    const authenticatedCashier = authenticateUser(state, cashierAccount.email, "Kirana@123");
    assert.equal(authenticatedCashier.role, "cashier");
    assert.equal(getDefaultRouteForRole(authenticatedCashier.role), "/pos");

    const rider = authenticateUser(state, "9845066778", "Kirana@123");
    assert.equal(rider.role, "delivery_person");
    assert.equal(getDefaultRouteForRole(rider.role), "/delivery");
    assert.equal(canAccessRoute(rider.role, "/delivery"), true);
    assert.equal(canAccessRoute(rider.role, "/settings"), false);

    const customer = authenticateUser(state, "9900112233", "Kirana@123");
    assert.equal(customer.role, "customer");
    assert.equal(getDefaultRouteForRole(customer.role), "/shop");
    assert.equal(canAccessRoute(customer.role, "/shop"), true);
    assert.equal(canAccessRoute(customer.role, "/forgot-password"), true);
    assert.equal(canAccessRoute(customer.role, "/reset-password"), true);
    assert.equal(canAccessRoute(customer.role, "/initial-admin-setup"), true);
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

    const store = state.stores.find((item) => item.id === "store_indiranagar")!;
    const withinRadiusQuote = calculateOnlineOrderQuoteInState(state, customer, {
      storeId: store.id,
      deliveryZipcode: "560099",
      customerLocation: {
        latitude: store.latitude + 0.01,
        longitude: store.longitude,
      },
      items: [{ productId: "prod_tata_tea", quantity: 1 }],
    });
    assert.equal(withinRadiusQuote.cleanZip, "560099");
    assert.throws(
      () =>
        calculateOnlineOrderQuoteInState(state, customer, {
          storeId: store.id,
          deliveryZipcode: "560099",
          customerLocation: {
            latitude: store.latitude + 0.3,
            longitude: store.longitude,
          },
          items: [{ productId: "prod_tata_tea", quantity: 1 }],
        }),
      /outside its 20 km delivery radius/
    );

    // A listed postal code cannot bypass the store radius or missing coordinates.
    assert.throws(
      () =>
        createOnlineDeliveryOrderInState(state, customer, {
          storeId: "store_indiranagar",
          deliveryAddress: "Out of range address",
          deliveryZipcode: "560038",
          customerLocation: {
            latitude: store.latitude + 0.3,
            longitude: store.longitude,
          },
          paymentMethod: "cod",
          items: [{ productId: "prod_tata_tea", quantity: 1 }],
        }),
      /outside its 20 km delivery radius/
    );
    assert.throws(
      () =>
        createOnlineDeliveryOrderInState(state, customer, {
          storeId: "store_indiranagar",
          deliveryAddress: "Address without map location",
          deliveryZipcode: "560038",
          paymentMethod: "cod",
          items: [{ productId: "prod_tata_tea", quantity: 1 }],
        }),
      /Detect your location or set it on the map/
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
    assert.equal(order.deliveryOtp, "");
    assert.equal(order.deliveryZipcode, "560099");
    assert.throws(
      () =>
        updateDeliveryOrderInState(state, customer, {
          orderId: order.id,
          action: "rate",
          orderRating: 5,
          deliveryPersonRating: 4,
        }),
      /after it is delivered/
    );

    const manager = toSafeUser(state.users.find((u) => u.id === "usr_manager_1")!);
    assert.throws(
      () =>
        updateDeliveryOrderInState(state, manager, {
          orderId: order.id,
          action: "assign",
          deliveryPersonId: rider.id,
        }),
      /Only Admin can assign delivery personnel/
    );

    const assigned = updateDeliveryOrderInState(state, owner, {
      orderId: order.id,
      action: "assign",
      deliveryPersonId: rider.id,
    });
    assert.equal(assigned.status, "assigned");

    updateDeliveryOrderInState(state, rider, { orderId: order.id, action: "accept" });
    assert.throws(
      () =>
        updateDeliveryOrderInState(state, rider, {
          orderId: order.id,
          action: "advance",
          nextStatus: "out_for_delivery",
        }),
      /Upload pickup photos before starting delivery/
    );
    updateDeliveryOrderInState(state, rider, {
      orderId: order.id,
      action: "pickup_proof",
      pickupProofImages: ["delivery-proofs/test/order-cod.jpg"],
    });
    updateDeliveryOrderInState(state, rider, {
      orderId: order.id,
      action: "advance",
      nextStatus: "out_for_delivery",
    });
    const tracked = updateDeliveryLiveLocationInState(state, rider, {
      orderId: order.id,
      latitude: 12.975,
      longitude: 77.61,
      accuracyMeters: 12,
    });
    assert.equal(tracked.liveLocation?.latitude, 12.975);

    const delivered = updateDeliveryOrderInState(state, rider, {
      orderId: order.id,
      action: "deliver",
      collectedMethod: "cash",
    });
    assert.equal(delivered.status, "delivered");
    assert.equal(delivered.otpVerified, false);
    assert.equal(delivered.paymentCollected, true);
    const rated = updateDeliveryOrderInState(state, customer, {
      orderId: order.id,
      action: "rate",
      orderRating: 5,
      deliveryPersonRating: 4,
      feedback: "  Great delivery  ",
    });
    assert.equal(rated.customerRating?.orderRating, 5);
    assert.equal(rated.customerRating?.deliveryPersonRating, 4);
    assert.equal(rated.customerRating?.feedback, "Great delivery");
    assert.throws(
      () =>
        updateDeliveryOrderInState(state, owner, {
          orderId: order.id,
          action: "rate",
          orderRating: 5,
        }),
      /Only the customer who placed this order/
    );
    assert.equal(
      decodeURIComponent(buildCustomerWhatsAppAlertUrl(delivered)).includes(
        "Delivery OTP"
      ),
      false
    );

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

    // Customer coupons (FRESH10), saved addresses, wishlist, and subscription lifecycle
    const couponOrder = createOnlineDeliveryOrderInState(state, customer, {
      storeId: "store_indiranagar",
      deliveryAddress: "14, 7th Cross, Indiranagar",
      deliveryZipcode: "560038",
      customerLocation: { latitude: 12.9784, longitude: 77.6408 },
      couponCode: "FRESH10",
      paymentMethod: "cod",
      items: [{ productId: "prod_aashirvaad_5kg", quantity: 1 }], // ₹265 -> 10% = ₹26.50 off -> ₹238.50 + ₹20 delivery
    });
    assert.equal(couponOrder.couponCode, "FRESH10");
    assert.equal(couponOrder.discountPaise, 2650);

    const updatedProfile = updateCustomerAccountInState(state, customer, {
      action: "update_profile",
      name: "Updated Customer",
    });
    assert.equal(updatedProfile.name, "Updated Customer");
    assert.equal(
      state.users.find((user) => user.id === customer.id)?.name,
      "Updated Customer"
    );

    const afterAddr = updateCustomerAccountInState(state, customer, {
      action: "add_address",
      label: "Work",
      address: "MG Road Office",
      zipcode: "560008",
    });
    const savedAddress = afterAddr.savedAddresses?.find(
      (address) => address.zipcode === "560008"
    );
    assert.ok(savedAddress);
    const updatedAddressProfile = updateCustomerAccountInState(state, customer, {
      action: "update_address",
      addressId: savedAddress.id,
      label: "Home",
      address: "22 MG Road",
      zipcode: "560001",
      latitude: 12.9716,
      longitude: 77.5946,
    });
    assert.deepEqual(
      updatedAddressProfile.savedAddresses?.find(
        (address) => address.id === savedAddress.id
      ),
      {
        id: savedAddress.id,
        label: "Home",
        address: "22 MG Road",
        zipcode: "560001",
        latitude: 12.9716,
        longitude: 77.5946,
      }
    );

    const afterWish = updateCustomerAccountInState(state, customer, {
      action: "toggle_wishlist",
      productId: "prod_tomatoes",
    });
    assert.ok(afterWish.wishlistProductIds?.includes("prod_tomatoes"));

    const milk = state.products.find((product) => product.id === "prod_amul_milk")!;
    const subscriptionOrderId = "PP-daily-plan-123";
    const subscriptionTransactionId = "phonepe-subscription-123";
    const subscriptionProof = signPaymentProofToken({
      businessId: customer.businessId,
      userId: customer.id,
      amountPaise: milk.sellingPricePaise * 2,
      provider: "phonepe",
      paymentOrderId: subscriptionOrderId,
      transactionId: subscriptionTransactionId,
    });
    const afterSub = updateCustomerAccountInState(state, customer, {
      action: "create_subscription",
      storeId: "store_indiranagar",
      productId: "prod_amul_milk",
      quantity: 2,
      frequency: "daily",
      deliveryAddress: "14, 7th Cross, Indiranagar",
      deliveryZipcode: "560038",
      customerLocation: { latitude: 12.9784, longitude: 77.6408 },
      onlinePayment: {
        provider: "phonepe",
        paymentOrderId: subscriptionOrderId,
        transactionId: subscriptionTransactionId,
        proofToken: subscriptionProof,
      },
    });
    const newSub = afterSub.subscriptions![0];
    assert.equal(newSub.status, "active");

    updateCustomerAccountInState(state, customer, {
      action: "update_subscription",
      subscriptionId: newSub.id,
      mode: "pause",
    });
    assert.equal(newSub.status, "paused");

    const prevDate = newSub.nextDeliveryDate;
    updateCustomerAccountInState(state, customer, {
      action: "update_subscription",
      subscriptionId: newSub.id,
      mode: "skip_next",
    });
    assert.notEqual(newSub.nextDeliveryDate, prevDate);
  });
});

describe("Phase 3: Multi-Store Management, Radius & Fee Configuration", () => {
  it("allows owner to create stores, configure radius/distance fees, toggle status, and enforces branch rules", () => {
    const state = createSeedDatabaseState();
    const owner = toSafeUser(state.users.find((u) => u.id === "usr_owner_1")!);
    const cashier = toSafeUser(state.users.find((u) => u.id === "usr_cashier_1")!);
    const customer = toSafeUser(state.users.find((u) => u.id === "usr_customer_1")!);

    // Non-owner cannot create or configure stores
    assert.throws(
      () =>
        createStoreBranchInState(state, cashier, {
          name: "Unauthorized Store",
          code: "PT999",
          address: "Main Road",
          phone: "9845000000",
        }),
      /Only shop owner or admin/
    );

    const created = createStoreBranchInState(state, owner, {
      name: "Pavan Traders - HSR Layout",
      code: "PT003",
      address: "27th Main Road, HSR Layout, Bengaluru",
      phone: "9845088776",
      latitude: 12.9116,
      longitude: 77.6389,
      operatingHours: "07:00 - 22:00",
      managerId: "usr_manager_1",
      deliverySettings: {
        radiusKm: 30,
        minOrderAmountPaise: 25000,
        baseDeliveryFeePaise: 2500,
        perKmFeePaise: 300,
        freeDeliveryAbovePaise: 99900,
      },
    });
    assert.equal(created.code, "PT003");
    assert.equal(created.deliverySettings.radiusKm, 30);

    // Every central product gets an isolated zero-stock row for PT003
    const pt003InvCount = state.inventory.filter((i) => i.storeId === created.id).length;
    assert.equal(
      pt003InvCount,
      state.products.filter((p) => !p.deletedAt).length
    );

    // Update store details and delivery settings
    const updated = updateStoreBranchInState(state, owner, created.id, {
      operatingHours: "06:00 - 23:00",
    });
    assert.equal(updated.operatingHours, "06:00 - 23:00");

    const updatedFees = updateStoreDeliverySettingsInState(state, owner, created.id, {
      radiusKm: 28,
      minOrderAmountPaise: 19900,
      baseDeliveryFeePaise: 2000,
      perKmFeePaise: 200,
      freeDeliveryAbovePaise: 79900,
    });
    assert.equal(updatedFees.deliverySettings.radiusKm, 28);

    // Pausing orders blocks storefront checkout for that store
    toggleStoreBranchStatusInState(state, owner, "store_indiranagar", {
      acceptsOrders: false,
    });
    assert.throws(
      () =>
        createOnlineDeliveryOrderInState(state, customer, {
          storeId: "store_indiranagar",
          deliveryAddress: "14, 7th Cross, Indiranagar",
          deliveryZipcode: "560038",
          customerLocation: { latitude: 12.9784, longitude: 77.6408 },
          paymentMethod: "cod",
          items: [{ productId: "prod_aashirvaad_5kg", quantity: 1 }],
        }),
      /currently not accepting online orders/
    );

    // Re-enable and verify minOrderAmount enforcement (₹199 minimum vs ₹42 tomato)
    toggleStoreBranchStatusInState(state, owner, "store_indiranagar", {
      acceptsOrders: true,
    });
    assert.throws(
      () =>
        createOnlineDeliveryOrderInState(state, customer, {
          storeId: "store_indiranagar",
          deliveryAddress: "14, 7th Cross, Indiranagar",
          deliveryZipcode: "560038",
          customerLocation: { latitude: 12.9784, longitude: 77.6408 },
          paymentMethod: "cod",
          items: [{ productId: "prod_tomatoes", quantity: 1 }],
        }),
      /Minimum order amount/
    );

    // Primary store cannot be deleted, while secondary branch PT003 deletes cleanly with its inventory
    assert.throws(
      () => deleteStoreBranchInState(state, owner, "store_indiranagar"),
      /Primary main store cannot be deleted/
    );
    const deleted = deleteStoreBranchInState(state, owner, created.id);
    assert.equal(deleted.code, "PT003");
    assert.equal(
      state.stores.some((s) => s.id === created.id),
      false
    );
    assert.equal(
      state.inventory.filter((i) => i.storeId === created.id).length,
      0
    );
  });

  it("converts delivery order to GST invoice and renders local_preview email", async () => {
    const state = createSeedDatabaseState();
    const customerRaw = state.users.find((u) => u.role === "customer");
    assert.ok(customerRaw);
    const customer = toSafeUser(customerRaw);
    const business = state.businesses[0];
    const branch = state.stores.find((s) => s.id === "store_indiranagar");
    assert.ok(business && branch);

    const order = createOnlineDeliveryOrderInState(state, customer, {
      storeId: branch.id,
      deliveryAddress: "14, 7th Cross, Indiranagar",
      deliveryZipcode: "560038",
      customerLocation: { latitude: 12.9784, longitude: 77.6408 },
      couponCode: "PAVAN50",
      paymentMethod: "upi_on_delivery",
      items: [
        { productId: "prod_aashirvaad_5kg", quantity: 1 },
        { productId: "prod_tata_tea", quantity: 1 },
      ],
    });

    const invoiceSale = deliveryOrderToInvoiceSale(
      order,
      business,
      state.products,
      branch
    );
    assert.equal(invoiceSale.invoiceNumber, order.orderNumber);
    assert.equal(invoiceSale.grandTotalPaise, order.grandTotalPaise);
    assert.equal(invoiceSale.billDiscountPaise, order.discountPaise ?? 0);
    assert.equal(invoiceSale.items.length, 2);
    assert.ok(invoiceSale.items.every((it) => it.hsnCode.length > 0));
    assert.ok(invoiceSale.taxableTotalPaise > 0);

    const prevResend = process.env.RESEND_API_KEY;
    const prevBrevo = process.env.BREVO_API_KEY;
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;

    try {
      const result = await sendInvoiceEmail({
        toEmail: customer.email || "ramesh.k@gmail.com",
        sale: invoiceSale,
        business,
        branch,
      });
      assert.equal(result.sent, false);
      assert.equal(result.provider, "local_preview");
      assert.match(result.message, /Email not sent/);
      const escapedBusinessName = business.name
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
      assert.ok(result.html.includes(escapedBusinessName));
      assert.ok(result.html.includes(invoiceSale.invoiceNumber));
      assert.ok(result.html.includes("Aashirvaad"));
      assert.ok(result.html.includes('name="viewport"'));
      assert.ok(result.html.includes("Your items"));
      if (business.gstin) {
        assert.ok(result.html.includes(business.gstin));
      }

      const unsafeHtml = renderInvoiceEmailHtml(
        {
          ...invoiceSale,
          customerName: "<script>alert(1)</script>",
          items: invoiceSale.items.map((item, index) =>
            index === 0 ? { ...item, productName: "<script>alert(1)</script>" } : item
          ),
        },
        business,
        branch
      );
      assert.ok(unsafeHtml.includes("&lt;script&gt;"));
      assert.equal(unsafeHtml.includes("<script>"), false);
    } finally {
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
    }
  });

  it("requires a verified sender and prefers Brevo for free-webmail EMAIL_FROM", async () => {
    const state = createSeedDatabaseState();
    const customerRaw = state.users.find((u) => u.role === "customer");
    assert.ok(customerRaw);
    const customer = toSafeUser(customerRaw);
    const business = state.businesses[0];
    const branch = state.stores.find((s) => s.id === "store_indiranagar");
    assert.ok(business && branch);

    const order = createOnlineDeliveryOrderInState(state, customer, {
      storeId: branch.id,
      deliveryAddress: "14, 7th Cross, Indiranagar",
      deliveryZipcode: "560038",
      customerLocation: { latitude: 12.9784, longitude: 77.6408 },
      paymentMethod: "cod",
      items: [{ productId: "prod_aashirvaad_5kg", quantity: 1 }],
    });
    const invoiceSale = deliveryOrderToInvoiceSale(order, business, state.products, branch);

    const prevResend = process.env.RESEND_API_KEY;
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevFrom = process.env.EMAIL_FROM;
    const originalFetch = globalThis.fetch;

    try {
      // Missing sender configuration fails before contacting the provider.
      process.env.RESEND_API_KEY = "re_test_key";
      delete process.env.BREVO_API_KEY;
      delete process.env.EMAIL_FROM;
      let resendCalls = 0;
      globalThis.fetch = (async () => {
        resendCalls += 1;
        return new Response(JSON.stringify({ id: "should_not_send" }), { status: 200 });
      }) as typeof fetch;
      await assert.rejects(
        sendInvoiceEmail({
          toEmail: "customer@example.com",
          sale: invoiceSale,
          business,
          branch,
        }),
        /EMAIL_FROM is missing/
      );
      assert.equal(resendCalls, 0);

      // An unverified Resend domain is reported instead of pretending the sandbox sender delivered it.
      process.env.EMAIL_FROM = "Pavan Traders <billing@pavantraders.in>";

      const resendFroms: string[] = [];
      globalThis.fetch = (async (_url, init) => {
        const parsed = JSON.parse(String(init?.body || "{}"));
        resendFroms.push(parsed.from);
        if (parsed.from.includes("pavantraders.in")) {
          return new Response(
            JSON.stringify({ message: "The pavantraders.in domain is not verified." }),
            { status: 403 }
          );
        }
        return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
      }) as typeof fetch;

      await assert.rejects(
        sendInvoiceEmail({
          toEmail: "customer@example.com",
          sale: invoiceSale,
          business,
          branch,
        }),
        /Resend sender domain is not verified/
      );
      assert.equal(resendFroms.length, 1);
      assert.ok(resendFroms[0].includes("pavantraders.in"));

      process.env.EMAIL_FROM = '"owner@gmail.com"';
      delete process.env.BREVO_API_KEY;
      let resendCallsForWebmail = 0;
      globalThis.fetch = (async () => {
        resendCallsForWebmail += 1;
        return new Response(JSON.stringify({ id: "should_not_send" }), { status: 200 });
      }) as typeof fetch;
      await assert.rejects(
        sendInvoiceEmail({
          toEmail: "customer@example.com",
          sale: invoiceSale,
          business,
          branch,
        }),
        /Resend requires a sender on a verified domain/
      );
      assert.equal(resendCallsForWebmail, 0);

      // Case 2: Gmail EMAIL_FROM + both keys configured -> uses Brevo first
      process.env.BREVO_API_KEY = "xkeysib-test";
      const calledUrls: string[] = [];
      let brevoSender: { name?: string; email?: string } | undefined;
      globalThis.fetch = (async (url, init) => {
        calledUrls.push(String(url));
        brevoSender = JSON.parse(String(init?.body || "{}")).sender;
        return new Response(JSON.stringify({ messageId: "brevo_1" }), { status: 201 });
      }) as typeof fetch;

      const r2 = await sendInvoiceEmail({
        toEmail: "customer@example.com",
        sale: invoiceSale,
        business,
        branch,
      });
      assert.equal(r2.provider, "brevo");
      assert.equal(calledUrls[0], "https://api.brevo.com/v3/smtp/email");
      assert.deepEqual(brevoSender, { name: business.name, email: "owner@gmail.com" });
    } finally {
      globalThis.fetch = originalFetch;
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      else delete process.env.RESEND_API_KEY;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
      else delete process.env.BREVO_API_KEY;
      if (prevFrom !== undefined) process.env.EMAIL_FROM = prevFrom;
      else delete process.env.EMAIL_FROM;
    }
  });

  it("sends Gmail API email with OAuth and base64url MIME without Nodemailer", async () => {
    const state = createSeedDatabaseState();
    const customerRaw = state.users.find((u) => u.role === "customer");
    assert.ok(customerRaw);
    const customer = toSafeUser(customerRaw);
    const business = state.businesses[0];
    const branch = state.stores.find((s) => s.id === "store_indiranagar");
    assert.ok(business && branch);

    const order = createOnlineDeliveryOrderInState(state, customer, {
      storeId: branch.id,
      deliveryAddress: "14, 7th Cross, Indiranagar",
      deliveryZipcode: "560038",
      customerLocation: { latitude: 12.9784, longitude: 77.6408 },
      paymentMethod: "cod",
      items: [{ productId: "prod_aashirvaad_5kg", quantity: 1 }],
    });
    const invoiceSale = deliveryOrderToInvoiceSale(order, business, state.products, branch);
    const envNames = [
      "EMAIL_PROVIDER",
      "EMAIL_FROM",
      "GMAIL_OAUTH_CLIENT_ID",
      "GMAIL_OAUTH_CLIENT_SECRET",
      "GMAIL_REFRESH_TOKEN",
    ];
    const previousEnv = new Map(envNames.map((name) => [name, process.env[name]]));
    const originalFetch = globalThis.fetch;

    try {
      process.env.EMAIL_PROVIDER = "gmail";
      process.env.EMAIL_FROM = "KiranaPro <sender@gmail.com>";
      process.env.GMAIL_OAUTH_CLIENT_ID = "test-client-id";
      process.env.GMAIL_OAUTH_CLIENT_SECRET = "test-client-secret";
      delete process.env.GMAIL_REFRESH_TOKEN;

      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        return new Response(JSON.stringify({ access_token: "test-access-token" }), {
          status: 200,
        });
      }) as typeof fetch;
      await assert.rejects(
        sendInvoiceEmail({
          toEmail: "customer@example.com",
          sale: invoiceSale,
          business,
          branch,
        }),
        /GMAIL_REFRESH_TOKEN/
      );
      assert.equal(fetchCalls, 0);

      process.env.GMAIL_REFRESH_TOKEN = "test-refresh-token";
      let tokenRequests = 0;
      let sendRequest: { raw?: string } | undefined;
      globalThis.fetch = (async (input, init) => {
        const url = String(input);
        if (url === "https://oauth2.googleapis.com/token") {
          tokenRequests += 1;
          assert.equal(new URLSearchParams(String(init?.body)).get("grant_type"), "refresh_token");
          return new Response(JSON.stringify({ access_token: "test-access-token" }), {
            status: 200,
          });
        }

        assert.equal(
          url,
          "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
        );
        assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-access-token");
        sendRequest = JSON.parse(String(init?.body || "{}"));
        return new Response(JSON.stringify({ id: "gmail_message_1" }), { status: 200 });
      }) as typeof fetch;

      const result = await sendInvoiceEmail({
        toEmail: "customer@example.com",
        sale: invoiceSale,
        business,
        branch,
      });

      assert.equal(result.sent, true);
      assert.equal(result.provider, "gmail");
      assert.equal(tokenRequests, 1);
      assert.ok(sendRequest && typeof sendRequest.raw === "string");
      const mimeMessage = Buffer.from(sendRequest.raw, "base64url").toString("utf8");
      const bodyStart = mimeMessage.indexOf("\r\n\r\n");
      assert.notEqual(bodyStart, -1);
      const headers = mimeMessage.slice(0, bodyStart);
      const encodedHtml = mimeMessage.slice(bodyStart + 4);
      assert.ok(headers.includes("To: customer@example.com"));
      assert.ok(headers.includes("From: =?UTF-8?B?"));
      assert.ok(
        Buffer.from(encodedHtml.replace(/\r\n/g, ""), "base64")
          .toString("utf8")
          .includes(invoiceSale.invoiceNumber)
      );
    } finally {
      globalThis.fetch = originalFetch;
      for (const [name, value] of previousEnv) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });

  it("maps every seeded product and category to local studio product images", () => {
    const state = createSeedDatabaseState();
    for (const product of state.products) {
      const imgUrl = getProductImageUrl(product);
      assert.ok(
        imgUrl.startsWith("/images/products/") && imgUrl.endsWith(".jpg"),
        `Expected studio image for ${product.id}, got ${imgUrl}`
      );
    }
    assert.equal(getCategoryImageUrl("Fruits & Vegetables"), "/images/products/bananas.jpg");
    assert.equal(
      getProductImageUrl({ name: "Custom Masala Noodles Pack", categoryName: "Snacks" }),
      "/images/products/noodles.jpg"
    );
  });

  it("verifies UPI QR generation, Razorpay/payment proof enforcement, milestone emails, and /scan RBAC", async () => {
    const matrix = generateQrMatrix(
      "upi://pay?pa=shreelakshmi@upi&pn=Pavan+Traders&am=510.00&cu=INR&tr=PT12345"
    );
    assert.equal(matrix.length, matrix[0].length);
    assert.ok(matrix.length >= 21);
    // Verify 7x7 finder pattern top-left dark border and center 3x3
    assert.equal(matrix[0][0], true);
    assert.equal(matrix[1][1], false);
    assert.equal(matrix[3][3], true);

    const sig = crypto
      .createHmac("sha256", "rzp_secret_test")
      .update("order_123|pay_456")
      .digest("hex");
    assert.equal(
      verifyRazorpayPaymentSignature({
        orderId: "order_123",
        paymentId: "pay_456",
        signature: sig,
        secret: "rzp_secret_test",
      }),
      true
    );

    const state = createSeedDatabaseState();
    const customerRaw = state.users.find((u) => u.role === "customer");
    const riderRaw = state.users.find((u) => u.role === "delivery_person");
    const ownerRaw = state.users.find((u) => u.role === "shop_owner");
    assert.ok(customerRaw && riderRaw && ownerRaw);
    const customer = toSafeUser(customerRaw);
    const rider = toSafeUser(riderRaw);
    const owner = toSafeUser(ownerRaw);
    const business = state.businesses[0];
    const branch = state.stores.find((s) => s.id === "store_indiranagar")!;

    assert.throws(
      () =>
        createOnlineDeliveryOrderInState(state, customer, {
          storeId: branch.id,
          deliveryAddress: "14, 7th Cross, Indiranagar",
          deliveryZipcode: "560038",
          customerLocation: { latitude: 12.9784, longitude: 77.6408 },
          paymentMethod: "prepaid_online",
          items: [{ productId: "prod_aashirvaad_5kg", quantity: 1 }],
        }),
      /Complete online payment/
    );

    const proofToken = signPaymentProofToken({
      businessId: customer.businessId,
      userId: customer.id,
      amountPaise: 28500, // 26500 item + 2000 delivery
      provider: "upi_qr",
      paymentOrderId: "PT998877",
      transactionId: "UTR4321987654",
    });

    const paidOrder = createOnlineDeliveryOrderInState(state, customer, {
      storeId: branch.id,
      deliveryAddress: "14, 7th Cross, Indiranagar",
      deliveryZipcode: "560038",
      customerLocation: { latitude: 12.9784, longitude: 77.6408 },
      paymentMethod: "prepaid_online",
      onlinePayment: {
        provider: "upi_qr",
        paymentOrderId: "PT998877",
        transactionId: "UTR4321987654",
        proofToken,
      },
      items: [{ productId: "prod_aashirvaad_5kg", quantity: 1 }],
    });
    assert.equal(paidOrder.paymentCollected, true);
    assert.equal(paidOrder.paymentTransactionId, "UTR4321987654");

    const invoiceSale = deliveryOrderToInvoiceSale(paidOrder, business, state.products, branch);
    assert.ok(invoiceSale.payments[0].reference?.includes("UTR4321987654"));

    updateDeliveryOrderInState(state, owner, {
      orderId: paidOrder.id,
      action: "assign",
      deliveryPersonId: rider.id,
    });
    updateDeliveryOrderInState(state, rider, {
      orderId: paidOrder.id,
      action: "accept",
    });
    updateDeliveryOrderInState(state, rider, {
      orderId: paidOrder.id,
      action: "pickup_proof",
      pickupProofImages: ["delivery-proofs/test/order-prepaid.jpg"],
    });
    updateDeliveryOrderInState(state, rider, {
      orderId: paidOrder.id,
      action: "advance",
      nextStatus: "out_for_delivery",
    });
    const arrivalZoneOutside = updateDeliveryLiveLocationInState(state, rider, {
      orderId: paidOrder.id,
      latitude: paidOrder.customerLocation!.latitude + 0.00011,
      longitude: paidOrder.customerLocation!.longitude,
      accuracyMeters: 5,
    });
    assert.equal(arrivalZoneOutside.arrivalNotifiedAt, undefined);
    assert.throws(
      () =>
        updateDeliveryOrderInState(state, rider, {
          orderId: paidOrder.id,
          action: "arrived",
        }),
      /within 10 m/
    );

    const inaccurateArrival = updateDeliveryLiveLocationInState(state, rider, {
      orderId: paidOrder.id,
      latitude: paidOrder.customerLocation!.latitude + 0.00005,
      longitude: paidOrder.customerLocation!.longitude,
      accuracyMeters: 15,
    });
    assert.equal(inaccurateArrival.arrivalNotifiedAt, undefined);
    const arrivedOrder = updateDeliveryLiveLocationInState(state, rider, {
      orderId: paidOrder.id,
      latitude: paidOrder.customerLocation!.latitude + 0.00005,
      longitude: paidOrder.customerLocation!.longitude,
      accuracyMeters: 5,
    });
    assert.ok(arrivedOrder.arrivalNotifiedAt);
    assert.match(describeOrderMilestone(arrivedOrder).title, /has arrived/);
    assert.throws(
      () =>
        updateDeliveryOrderInState(state, rider, {
          orderId: paidOrder.id,
          action: "arrived",
        }),
      /already been notified/
    );
    assert.throws(
      () =>
        updateDeliveryOrderInState(state, rider, {
          orderId: paidOrder.id,
          action: "deliver",
          otp: "0000",
        }),
      /Invalid 4-digit customer delivery OTP/
    );
    const waUrl = buildCustomerWhatsAppAlertUrl(arrivedOrder, business.name, branch.name);
    assert.ok(waUrl.includes(encodeURIComponent(paidOrder.deliveryOtp)));

    const prevResend = process.env.RESEND_API_KEY;
    const prevBrevo = process.env.BREVO_API_KEY;
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;
    try {
      const milestoneMail = await sendOrderMilestoneEmail({
        toEmail: "customer@example.com",
        order: arrivedOrder,
        business,
        branch,
        productsCatalog: state.products,
      });
      assert.equal(milestoneMail.provider, "local_preview");
      assert.equal(milestoneMail.sent, false);
      assert.ok(milestoneMail.html.includes(paidOrder.deliveryOtp));
    } finally {
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      if (prevBrevo !== undefined) process.env.BREVO_API_KEY = prevBrevo;
    }

    assert.equal(canAccessRoute("cashier", "/scan"), true);
    assert.equal(canAccessRoute("shop_owner", "/scan"), true);
    assert.equal(canAccessRoute("customer", "/scan"), false);
  });
});
