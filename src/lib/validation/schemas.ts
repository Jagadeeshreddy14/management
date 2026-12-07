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

export const optionalPostalCodeSchema = z
  .string()
  .regex(/^(?:\d{5,6})?$/, "Postal code must contain 5 or 6 digits")
  .optional()
  .default("");

export const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  phone: z.string().regex(/^[6-9]\d{9}$/, "Enter valid 10-digit Indian mobile number"),
  password: z.string().min(6),
  role: z.literal("customer").default("customer"),
});

export const adminBootstrapSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  phone: z.string().regex(/^[6-9]\d{9}$/, "Enter valid 10-digit Indian mobile number"),
  password: z.string().min(6).max(128),
  businessName: z.string().min(2).max(120),
  businessAddress: z.string().min(5).max(240),
  businessCity: z.string().min(2).max(80),
  businessState: z.string().min(2).max(80),
  businessPincode: z.string().regex(/^\d{6}$/, "Enter a valid 6-digit PIN code"),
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
  logoUrl: z.string().url().max(2048).optional().or(z.literal("")),
  taxPricingMode: z.enum(["exclusive", "inclusive"]),
  invoicePrefix: z.string().min(1).max(12),
  defaultPaperSize: z.enum(["58mm", "80mm", "a4"]),
  receiptFooter: z.string().max(240),
  upiId: z.string().max(100).optional().or(z.literal("")),
});

const storefrontImageUrlSchema = z
  .string()
  .url()
  .max(2048)
  .refine((value) => value.startsWith("https://"), "Image URL must use HTTPS");

const storefrontCouponSchema = z.object({
  id: z.string().min(1).max(80),
  code: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[A-Z0-9_-]+$/, "Coupon codes may use uppercase letters, numbers, _ and -")
    .transform((value) => value.toUpperCase()),
  title: z.string().trim().min(2).max(100),
  discountType: z.enum(["fixed", "percent"]),
  discountValue: z.number().int().positive(),
  minOrderAmountPaise: z.number().int().min(0),
  maxDiscountPaise: z.number().int().positive().optional(),
  isActive: z.boolean(),
}).superRefine((coupon, ctx) => {
  if (coupon.discountType === "percent" && coupon.discountValue > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Percentage discount cannot exceed 100%",
      path: ["discountValue"],
    });
  }
});

export const storefrontMarketingSchema = z.object({
  logoUrl: storefrontImageUrlSchema.or(z.literal("")),
  storefrontPosters: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        title: z.string().trim().min(2).max(100),
        subtitle: z.string().trim().max(180),
        imageUrl: storefrontImageUrlSchema,
        isActive: z.boolean(),
      })
    )
    .max(8),
  storefrontOffers: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        title: z.string().trim().min(2).max(100),
        description: z.string().trim().min(2).max(180),
        couponCode: z
          .string()
          .trim()
          .max(24)
          .regex(/^[A-Z0-9_-]*$/, "Coupon codes may use uppercase letters, numbers, _ and -")
          .transform((value) => value || undefined)
          .optional(),
        isActive: z.boolean(),
      })
    )
    .max(12),
  storefrontCoupons: z.array(storefrontCouponSchema).max(20),
}).superRefine((settings, ctx) => {
  const couponCodes = settings.storefrontCoupons.map((coupon) => coupon.code);
  if (new Set(couponCodes).size !== couponCodes.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Coupon codes must be unique",
      path: ["storefrontCoupons"],
    });
  }
});

export const storeDeliverySettingsSchema = z.object({
  radiusKm: z.number().min(1, "Radius must be at least 1 km").max(100, "Max 100 km"),
  minOrderAmountPaise: z.number().int().min(0),
  baseDeliveryFeePaise: z.number().int().min(0),
  perKmFeePaise: z.number().int().min(0),
  freeDeliveryAbovePaise: z.number().int().min(0),
  estimatedDeliveryMinutes: z.number().int().min(1).max(240).optional(),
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
