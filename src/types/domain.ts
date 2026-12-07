export type UserRole =
  | "super_admin"
  | "shop_owner"
  | "store_manager"
  | "cashier"
  | "inventory_staff"
  | "purchase_staff"
  | "accountant"
  | "delivery_person"
  | "customer";

export type AccountStatus = "active" | "pending_approval" | "disabled";

export type ProductUnit = "kg" | "gram" | "litre" | "ml" | "piece" | "packet" | "box" | "dozen";

export type PaymentMethod =
  | "cash"
  | "upi"
  | "card"
  | "bank_transfer"
  | "udhaar"
  | "prepaid_online";

export type SaleStatus =
  | "completed"
  | "held"
  | "cancelled"
  | "failed"
  | "returned"
  | "partial_return";

export type TaxPricingMode = "exclusive" | "inclusive";

export type InvoicePaperSize = "58mm" | "80mm" | "a4";

export interface StorefrontPoster {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  isActive: boolean;
}

export interface StorefrontOffer {
  id: string;
  title: string;
  description: string;
  couponCode?: string;
  isActive: boolean;
}

export interface StorefrontCoupon {
  id: string;
  code: string;
  title: string;
  discountType: "fixed" | "percent";
  discountValue: number;
  minOrderAmountPaise: number;
  maxDiscountPaise?: number;
  isActive: boolean;
}

export type StockMovementType =
  | "opening"
  | "purchase"
  | "sale"
  | "return_restock"
  | "adjustment_in"
  | "adjustment_out"
  | "damaged"
  | "expired"
  | "transfer_in"
  | "transfer_out";

export interface Business {
  id: string;
  name: string;
  legalName?: string;
  gstin?: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email?: string;
  logoUrl?: string;
  storefrontPosters?: StorefrontPoster[];
  storefrontOffers?: StorefrontOffer[];
  storefrontCoupons?: StorefrontCoupon[];
  taxPricingMode: TaxPricingMode;
  invoicePrefix: string;
  nextInvoiceSequence: number;
  defaultPaperSize: InvoicePaperSize;
  receiptFooter: string;
  upiId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceableZipcode {
  code: string;
  areaName: string;
  deliveryChargePaise?: number;
  isActive: boolean;
}

export interface StoreDeliverySettings {
  radiusKm: number;
  minOrderAmountPaise: number;
  baseDeliveryFeePaise: number;
  perKmFeePaise: number;
  freeDeliveryAbovePaise: number;
}

export interface StoreBranch {
  id: string;
  businessId: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  latitude?: number;
  longitude?: number;
  operatingHours?: string;
  managerId?: string;
  managerName?: string;
  isPrimary: boolean;
  isActive: boolean;
  acceptsOrders: boolean;
  onlineOrderingEnabled: boolean;
  deliverySettings: StoreDeliverySettings;
  restrictDeliveryToZipcodes: boolean;
  serviceableZipcodes: ServiceableZipcode[];
  createdAt: string;
  updatedAt: string;
}

export interface UserAccount {
  id: string;
  businessId: string;
  storeIds: string[];
  defaultStoreId: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  status: AccountStatus;
  passwordHash: string;
  sessionVersion?: number;
  vehicleNumber?: string;
  approvedBy?: string;
  approvedAt?: string;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafeUser {
  id: string;
  businessId: string;
  storeIds: string[];
  defaultStoreId: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  status: AccountStatus;
  vehicleNumber?: string;
  lastLoginAt?: string;
  createdAt: string;
}

export interface PasswordResetRecord {
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
}

export interface Category {
  id: string;
  businessId: string;
  name: string;
  parentId?: string;
  isActive: boolean;
  createdAt: string;
}

export interface ProductVariant {
  id: string;
  label: string;
  packSize: string;
  sku: string;
  barcode: string;
  purchasePricePaise: number;
  sellingPricePaise: number;
  wholesalePricePaise: number;
  mrpPaise: number;
}

export interface ProductPriceHistoryEntry {
  id: string;
  changedAt: string;
  changedBy: string;
  oldSellingPricePaise: number;
  newSellingPricePaise: number;
  oldMrpPaise: number;
  newMrpPaise: number;
}

export interface Product {
  id: string;
  businessId: string;
  name: string;
  sku: string;
  barcode: string;
  categoryId: string;
  categoryName: string;
  brand: string;
  purchasePricePaise: number;
  sellingPricePaise: number;
  wholesalePricePaise: number;
  mrpPaise: number;
  gstRatePercent: number;
  hsnCode: string;
  unit: ProductUnit;
  minStock: number;
  imageUrl?: string;
  isActive: boolean;
  trackBatches: boolean;
  discountPercent: number;
  variants: ProductVariant[];
  priceHistory: ProductPriceHistoryEntry[];
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StockBatch {
  id: string;
  businessId: string;
  storeId: string;
  productId: string;
  batchNo: string;
  mfgDate?: string;
  expiryDate?: string;
  quantity: number;
  purchasePricePaise: number;
  receivedAt: string;
}

export interface StoreInventory {
  id: string;
  businessId: string;
  storeId: string;
  productId: string;
  quantity: number;
  reservedQuantity: number;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  businessId: string;
  storeId: string;
  productId: string;
  productName: string;
  batchId?: string;
  batchNo?: string;
  movementType: StockMovementType;
  quantityDelta: number;
  balanceAfter: number;
  referenceId?: string;
  reason?: string;
  performedBy: string;
  createdAt: string;
}

export interface SaleLineItem {
  id: string;
  productId: string;
  variantId?: string;
  productName: string;
  sku: string;
  barcode: string;
  hsnCode: string;
  unit: ProductUnit;
  quantity: number;
  mrpPaise: number;
  unitPricePaise: number;
  discountPercent: number;
  discountPaise: number;
  gstRatePercent: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
  batchDeductions: Array<{
    batchId: string;
    batchNo: string;
    quantity: number;
  }>;
}

export interface PaymentEntry {
  id: string;
  method: PaymentMethod;
  amountPaise: number;
  reference?: string;
  status: "success" | "pending" | "failed";
  paidAt: string;
}

export interface SaleRecord {
  id: string;
  businessId: string;
  storeId: string;
  invoiceNumber: string;
  idempotencyKey: string;
  cashierId: string;
  cashierName: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  isInterState: boolean;
  taxPricingMode: TaxPricingMode;
  items: SaleLineItem[];
  subtotalPaise: number;
  itemDiscountPaise: number;
  billDiscountPercent: number;
  billDiscountPaise: number;
  taxableTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  totalTaxPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  payments: PaymentEntry[];
  paidAmountPaise: number;
  udhaarAmountPaise: number;
  status: SaleStatus;
  offlineCreated: boolean;
  deviceId?: string;
  syncConflict?: {
    hasConflict: boolean;
    reason: string;
    resolved: boolean;
    resolvedAt?: string;
    resolvedBy?: string;
  };
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnLineItem {
  saleItemId: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPricePaise: number;
  refundAmountPaise: number;
  restockAfterInspection: boolean;
}

export interface ReturnRecord {
  id: string;
  businessId: string;
  storeId: string;
  saleId: string;
  invoiceNumber: string;
  returnNumber: string;
  returnType: "full" | "partial" | "exchange";
  items: ReturnLineItem[];
  totalRefundPaise: number;
  refundMethod: PaymentMethod;
  reason: string;
  processedBy: string;
  createdAt: string;
}

export interface SavedCustomerAddress {
  id: string;
  label: "Home" | "Work" | "Other";
  address: string;
  zipcode: string;
  latitude?: number;
  longitude?: number;
}

export interface CustomerSubscription {
  id: string;
  storeId: string;
  productId: string;
  productName: string;
  unit: ProductUnit;
  unitPricePaise: number;
  quantity: number;
  frequency: "daily" | "weekly" | "monthly";
  status: "active" | "paused";
  nextDeliveryDate: string;
  skippedDates: string[];
  deliveryAddress?: string;
  deliveryZipcode?: string;
  customerLocation?: { latitude: number; longitude: number };
  initialPaymentAmountPaise?: number;
  paymentProvider?: "razorpay" | "phonepe";
  paymentOrderId?: string;
  paymentTransactionId?: string;
  createdAt: string;
}

export interface CustomerSummary {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  creditLimitPaise: number;
  outstandingUdhaarPaise: number;
  loyaltyPoints: number;
  totalPurchasesPaise: number;
  savedAddresses?: SavedCustomerAddress[];
  wishlistProductIds?: string[];
  subscriptions?: CustomerSubscription[];
  createdAt: string;
}

export interface AuditLog {
  id: string;
  businessId: string;
  storeId?: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  entity: string;
  entityId?: string;
  details: string;
  createdAt: string;
}

export interface OfflineQueuedSale {
  localId: string;
  idempotencyKey: string;
  deviceId: string;
  payload: {
    storeId: string;
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
    isInterState: boolean;
    billDiscountPercent: number;
    billDiscountPaise: number;
    items: Array<{
      productId: string;
      variantId?: string;
      quantity: number;
      discountPercent: number;
    }>;
    payments: Array<{
      method: PaymentMethod;
      amountPaise: number;
      reference?: string;
      status: "success" | "pending" | "failed";
    }>;
    notes?: string;
  };
  estimatedTotalPaise: number;
  createdAt: string;
  syncStatus: "pending" | "syncing" | "failed" | "conflict";
  lastError?: string;
  retryCount: number;
}

export type DeliveryOrderStatus =
  | "placed"
  | "confirmed"
  | "packing"
  | "ready_for_pickup"
  | "assigned"
  | "picked_up"
  | "out_for_delivery"
  | "delivered"
  | "cancelled"
  | "rejected"
  | "failed";

export interface DeliveryOrderItem {
  productId: string;
  productName: string;
  unit: ProductUnit;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface DeliveryStatusHistoryEntry {
  status: DeliveryOrderStatus;
  note?: string;
  updatedBy: string;
  timestamp: string;
}

export interface LiveGpsLocation {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  updatedAt: string;
}

export interface DeliveryOrder {
  id: string;
  orderNumber: string;
  businessId: string;
  storeId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  invoiceEmail?: string;
  deliveryAddress: string;
  deliveryZipcode: string;
  customerLocation?: {
    latitude: number;
    longitude: number;
  };
  liveLocation?: LiveGpsLocation;
  deliveryInstructions?: string;
  items: DeliveryOrderItem[];
  subtotalPaise: number;
  discountPaise?: number;
  couponCode?: string;
  deliveryChargePaise: number;
  grandTotalPaise: number;
  paymentMethod: "cod" | "upi_on_delivery" | "prepaid_online";
  paymentCollected: boolean;
  collectedMethod?: "cash" | "upi";
  paymentProvider?: "razorpay" | "phonepe" | "upi_qr";
  paymentOrderId?: string;
  paymentTransactionId?: string;
  paidAt?: string;
  deliveryOtp: string;
  otpVerified: boolean;
  status: DeliveryOrderStatus;
  customerRating?: {
    orderRating: number;
    deliveryPersonRating?: number;
    feedback?: string;
    ratedAt: string;
  };
  deliveryPersonId?: string;
  deliveryPersonName?: string;
  deliveryPersonPhone?: string;
  vehicleNumber?: string;
  pickupProofImages?: string[];
  pickupProofUploadedAt?: string;
  pickupProofCount?: number;
  arrivalNotifiedAt?: string;
  deliveryEarningPaise: number;
  failureReason?: string;
  statusHistory: DeliveryStatusHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

