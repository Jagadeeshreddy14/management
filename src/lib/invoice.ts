import { calculateLineAmounts } from "@/lib/money";
import type {
  Business,
  DeliveryOrder,
  Product,
  SaleLineItem,
  SaleRecord,
  StoreBranch,
} from "@/types/domain";

/**
 * Converts a customer DeliveryOrder into a GST-compliant SaleRecord shape
 * so both POS receipts and Customer Portal invoices share one unified renderer & email template.
 */
export function deliveryOrderToInvoiceSale(
  order: DeliveryOrder,
  business: Pick<Business, "id" | "taxPricingMode">,
  productsCatalog: Pick<Product, "id" | "sku" | "barcode" | "hsnCode" | "gstRatePercent" | "mrpPaise">[] = [],
  branch?: Pick<StoreBranch, "name">
): SaleRecord {
  const prodMap = new Map(productsCatalog.map((p) => [p.id, p]));
  const items: SaleLineItem[] = order.items.map((it, idx) => {
    const prod = prodMap.get(it.productId);
    const gstRate = prod?.gstRatePercent ?? 5;
    const hsnCode = prod?.hsnCode ?? "2106";
    const mrpPaise = prod?.mrpPaise ?? it.unitPricePaise;

    const calc = calculateLineAmounts({
      unitPricePaise: it.unitPricePaise,
      quantity: it.quantity,
      itemDiscountPercent: 0,
      gstRatePercent: gstRate,
      taxPricingMode: business.taxPricingMode,
      isInterState: false,
    });

    return {
      id: `inv_ord_item_${idx}`,
      productId: it.productId,
      productName: it.productName,
      sku: prod?.sku ?? it.productId.toUpperCase(),
      barcode: prod?.barcode ?? "",
      hsnCode,
      unit: it.unit,
      quantity: it.quantity,
      mrpPaise,
      unitPricePaise: it.unitPricePaise,
      discountPercent: 0,
      discountPaise: 0,
      gstRatePercent: gstRate,
      taxableValuePaise: calc.taxableValuePaise,
      cgstPaise: calc.cgstPaise,
      sgstPaise: calc.sgstPaise,
      igstPaise: calc.igstPaise,
      lineTotalPaise: calc.lineTotalPaise,
      batchDeductions: [],
    };
  });

  const taxableTotalPaise = items.reduce((s, i) => s + i.taxableValuePaise, 0);
  const cgstTotalPaise = items.reduce((s, i) => s + i.cgstPaise, 0);
  const sgstTotalPaise = items.reduce((s, i) => s + i.sgstPaise, 0);
  const igstTotalPaise = items.reduce((s, i) => s + i.igstPaise, 0);
  const totalTaxPaise = cgstTotalPaise + sgstTotalPaise + igstTotalPaise;

  return {
    id: order.id,
    businessId: business.id,
    storeId: order.storeId,
    invoiceNumber: order.orderNumber,
    idempotencyKey: order.id,
    cashierId: order.customerId,
    cashierName: branch?.name || "Online Order",
    customerId: order.customerId,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    isInterState: false,
    taxPricingMode: business.taxPricingMode,
    items,
    subtotalPaise: order.subtotalPaise,
    itemDiscountPaise: 0,
    billDiscountPercent: 0,
    billDiscountPaise: order.discountPaise ?? 0,
    taxableTotalPaise,
    cgstTotalPaise,
    sgstTotalPaise,
    igstTotalPaise,
    totalTaxPaise,
    roundOffPaise: 0,
    grandTotalPaise: order.grandTotalPaise,
    payments: [
      {
        id: `ord_pay_${order.id}`,
        method:
          order.paymentMethod === "prepaid_online"
            ? "prepaid_online"
            : order.paymentMethod === "upi_on_delivery"
            ? "upi"
            : "cash",
        amountPaise: order.grandTotalPaise,
        reference: [
          order.paymentTransactionId ? `Txn ${order.paymentTransactionId}` : "",
          order.couponCode ? `Coupon ${order.couponCode}` : "",
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
        status: order.paymentCollected ? "success" : "pending",
        paidAt: order.paidAt || order.createdAt,
      },
    ],
    paidAmountPaise: order.paymentCollected ? order.grandTotalPaise : 0,
    udhaarAmountPaise: 0,
    status: order.status === "cancelled" ? "cancelled" : "completed",
    offlineCreated: false,
    notes:
      order.deliveryChargePaise > 0
        ? `Includes delivery fee: ₹${(order.deliveryChargePaise / 100).toFixed(2)}`
        : "Free delivery",
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}
