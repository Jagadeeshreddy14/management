import { z } from "zod";

export const userRoleSchema = z.enum([
  "super_admin",
  "shop_owner",
  "store_manager",
  "cashier",
  "inventory_staff",
  "purchase_staff",
  "accountant",
  "delivery_person",
  "customer",
]);

export const productUnitSchema = z.enum([
  "kg",
  "gram",
  "litre",
  "ml",
  "piece",
  "packet",
  "box",
  "dozen",
]);

export const paymentMethodSchema = z.enum([
  "cash",
  "upi",
  "card",
  "bank_transfer",
  "udhaar",
  "prepaid_online",
]);

export const loginSchema = z.object({
  identifier: z.string().min(3, "Email or 10-digit mobile number is required").optional(),
  email: z.string().min(3).optional(),
  password: z.string().min(6, "Password must be at least 6 characters"),
  expectedRole: userRoleSchema.optional(),
}).refine((val) => Boolean(val.identifier || val.email), {
  message: "Email or mobile number is required",
  path: ["identifier"],
});

export const requestPasswordResetSchema = z.object({
  email: z.string().email().max(254),
});

export const completePasswordResetSchema = z.object({
  token: z.string().min(20).max(128),
  password: z.string().min(6).max(128),
});

export const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  phone: z.string().regex(/^[6-9]\d{9}$/, "Enter valid 10-digit Indian mobile number"),
  password: z.string().min(6),
  role: userRoleSchema.default("cashier"),
  businessName: z.string().min(2).max(120).optional(),
  businessAddress: z.string().min(5).max(240).optional(),
  businessCity: z.string().min(2).max(80).optional(),
  businessState: z.string().min(2).max(80).optional(),
  businessPincode: z.string().regex(/^\d{6}$/).optional(),
  vehicleNumber: z.string().max(30).optional(),
  storeId: z.string().optional(),
}).superRefine((value, ctx) => {
  if (value.role !== "shop_owner") return;
  for (const [field, label] of [
    ["businessName", "Business name"],
    ["businessAddress", "Business address"],
    ["businessCity", "City"],
    ["businessState", "State"],
    ["businessPincode", "6-digit business PIN code"],
  ] as const) {
    if (!value[field]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `${label} is required for shop owner setup`,
      });
    }
  }
});

export const businessSettingsSchema = z.object({
  name: z.string().min(2).max(120),
  legalName: z.string().max(160).optional(),
  gstin: z
    .string()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, "Invalid GSTIN format")
    .optional()
    .or(z.literal("")),
  address: z.string().min(3).max(240),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/, "Valid 6-digit pincode required"),
  phone: z.string().min(10).max(15),
  email: z.string().email().optional().or(z.literal("")),
  taxPricingMode: z.enum(["exclusive", "inclusive"]),
  invoicePrefix: z.string().min(1).max(12),
  defaultPaperSize: z.enum(["58mm", "80mm", "a4"]),
  receiptFooter: z.string().max(240),
  upiId: z.string().max(100).optional().or(z.literal("")),
});

export const storeDeliverySettingsSchema = z.object({
  radiusKm: z.number().min(1, "Radius must be at least 1 km").max(100, "Max 100 km"),
  minOrderAmountPaise: z.number().int().min(0),
  baseDeliveryFeePaise: z.number().int().min(0),
  perKmFeePaise: z.number().int().min(0),
  freeDeliveryAbovePaise: z.number().int().min(0),
});

export const branchSchema = z.object({
  name: z.string().min(2).max(100),
  code: z.string().min(2).max(16),
  address: z.string().min(3).max(240),
  phone: z.string().min(10).max(15),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  operatingHours: z.string().max(60).optional(),
  managerId: z.string().optional(),
  onlineOrderingEnabled: z.boolean().default(true),
  acceptsOrders: z.boolean().default(true),
  deliverySettings: storeDeliverySettingsSchema.optional(),
});

export const branchUpdateSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  address: z.string().min(3).max(240).optional(),
  phone: z.string().min(10).max(15).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  operatingHours: z.string().max(60).optional(),
  managerId: z.string().optional(),
});

export const productVariantSchema = z.object({
  id: z.string().optional(),
  label: z.string().min(1).max(60),
  packSize: z.string().min(1).max(40),
  sku: z.string().min(1).max(40),
  barcode: z.string().min(1).max(40),
  purchasePricePaise: z.number().int().min(0),
  sellingPricePaise: z.number().int().min(0),
  wholesalePricePaise: z.number().int().min(0),
  mrpPaise: z.number().int().min(0),
});

export const productInputSchema = z.object({
  name: z.string().min(2).max(140),
  sku: z.string().min(2).max(40),
  barcode: z.string().min(2).max(40),
  categoryId: z.string().min(1),
  brand: z.string().min(1).max(80),
  purchasePricePaise: z.number().int().min(0),
  sellingPricePaise: z.number().int().min(0),
  wholesalePricePaise: z.number().int().min(0),
  mrpPaise: z.number().int().min(0),
  gstRatePercent: z.number().min(0).max(28),
  hsnCode: z.string().min(4).max(12),
  unit: productUnitSchema,
  minStock: z.number().int().min(0),
  imageUrl: z.string().optional(),
  isActive: z.boolean().default(true),
  trackBatches: z.boolean().default(false),
  discountPercent: z.number().min(0).max(100).default(0),
  variants: z.array(productVariantSchema).default([]),
  openingStock: z.number().int().min(0).optional(),
  storeId: z.string().optional(),
  batchNo: z.string().optional(),
  mfgDate: z.string().optional(),
  expiryDate: z.string().optional(),
});

export const stockAdjustmentSchema = z.object({
  storeId: z.string().min(1),
  productId: z.string().min(1),
  movementType: z.enum([
    "opening",
    "purchase",
    "adjustment_in",
    "adjustment_out",
    "damaged",
    "expired",
  ]),
  quantity: z.number().int().positive(),
  reason: z.string().min(3).max(200),
  batchNo: z.string().optional(),
  mfgDate: z.string().optional(),
  expiryDate: z.string().optional(),
  purchasePricePaise: z.number().int().min(0).optional(),
});

export const stockTransferSchema = z.object({
  fromStoreId: z.string().min(1),
  toStoreId: z.string().min(1),
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
  reason: z.string().min(2).max(200),
});

export const saleCreateSchema = z.object({
  idempotencyKey: z.string().uuid("Valid UUID idempotency key required"),
  storeId: z.string().min(1),
  customerId: z.string().optional(),
  customerName: z.string().optional(),
  customerPhone: z.string().optional(),
  isInterState: z.boolean().default(false),
  billDiscountPercent: z.number().min(0).max(100).default(0),
  billDiscountPaise: z.number().int().min(0).default(0),
  status: z.enum(["completed", "held", "cancelled", "failed"]).default("completed"),
  offlineCreated: z.boolean().default(false),
  deviceId: z.string().optional(),
  notes: z.string().max(240).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        variantId: z.string().optional(),
        quantity: z.number().positive(),
        discountPercent: z.number().min(0).max(100).default(0),
      })
    )
    .min(1, "At least one item is required"),
  payments: z
    .array(
      z.object({
        method: paymentMethodSchema,
        amountPaise: z.number().int().min(0),
        reference: z.string().optional(),
        status: z.enum(["success", "pending", "failed"]).default("success"),
      })
    )
    .default([]),
});

export const returnCreateSchema = z.object({
  saleId: z.string().min(1),
  storeId: z.string().min(1),
  returnType: z.enum(["full", "partial", "exchange"]),
  refundMethod: paymentMethodSchema,
  reason: z.string().min(3).max(200),
  items: z
    .array(
      z.object({
        saleItemId: z.string().min(1),
        quantity: z.number().positive(),
        restockAfterInspection: z.boolean(),
      })
    )
    .min(1),
});
