import type { SaleLineItem, TaxPricingMode } from "@/types/domain";

/**
 * Converts rupees to integer paise safely.
 */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

/**
 * Formats integer paise to INR currency string.
 */
export function formatINR(paise: number): string {
  const value = (paise || 0) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export interface LineCalculationInput {
  unitPricePaise: number;
  quantity: number;
  itemDiscountPercent: number;
  gstRatePercent: number;
  taxPricingMode: TaxPricingMode;
  isInterState: boolean;
}

export interface LineCalculationResult {
  grossPaise: number;
  discountPaise: number;
  netAfterItemDiscountPaise: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  lineTotalPaise: number;
}

/**
 * Calculates line-level discount and GST (CGST+SGST or IGST) in integer paise.
 */
export function calculateLineAmounts(input: LineCalculationInput): LineCalculationResult {
  const qty = Math.max(0, input.quantity);
  const grossPaise = Math.round(input.unitPricePaise * qty);
  const discountRate = Math.min(100, Math.max(0, input.itemDiscountPercent));
  const discountPaise = Math.round((grossPaise * discountRate) / 100);
  const netPaise = Math.max(0, grossPaise - discountPaise);

  const gstRate = Math.max(0, input.gstRatePercent);
  let taxableValuePaise = netPaise;
  let totalTaxPaise = 0;

  if (gstRate > 0) {
    if (input.taxPricingMode === "inclusive") {
      taxableValuePaise = Math.round((netPaise * 100) / (100 + gstRate));
      totalTaxPaise = Math.max(0, netPaise - taxableValuePaise);
    } else {
      taxableValuePaise = netPaise;
      totalTaxPaise = Math.round((taxableValuePaise * gstRate) / 100);
    }
  }

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (input.isInterState) {
    igstPaise = totalTaxPaise;
  } else {
    cgstPaise = Math.floor(totalTaxPaise / 2);
    sgstPaise = totalTaxPaise - cgstPaise;
  }

  const lineTotalPaise =
    input.taxPricingMode === "inclusive" ? netPaise : taxableValuePaise + totalTaxPaise;

  return {
    grossPaise,
    discountPaise,
    netAfterItemDiscountPaise: netPaise,
    taxableValuePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalTaxPaise,
    lineTotalPaise,
  };
}

export interface BillTotals {
  subtotalPaise: number;
  itemDiscountPaise: number;
  billDiscountPaise: number;
  taxableTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  totalTaxPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
}

/**
 * Aggregates line items and applies bill-level discount proportionally so GST remains accurate.
 */
export function calculateBillTotals(
  lines: Pick<
    SaleLineItem,
    | "unitPricePaise"
    | "quantity"
    | "discountPaise"
    | "taxableValuePaise"
    | "cgstPaise"
    | "sgstPaise"
    | "igstPaise"
    | "lineTotalPaise"
  >[],
  billDiscountPercent: number,
  billDiscountFlatPaise: number
): BillTotals {
  let subtotalPaise = 0;
  let itemDiscountPaise = 0;
  let taxableBeforeBillDisc = 0;
  let cgstBeforeBillDisc = 0;
  let sgstBeforeBillDisc = 0;
  let igstBeforeBillDisc = 0;
  let lineTotalSum = 0;

  for (const line of lines) {
    subtotalPaise += Math.round(line.unitPricePaise * line.quantity);
    itemDiscountPaise += line.discountPaise;
    taxableBeforeBillDisc += line.taxableValuePaise;
    cgstBeforeBillDisc += line.cgstPaise;
    sgstBeforeBillDisc += line.sgstPaise;
    igstBeforeBillDisc += line.igstPaise;
    lineTotalSum += line.lineTotalPaise;
  }

  const pctDiscount = Math.round((lineTotalSum * Math.min(100, Math.max(0, billDiscountPercent))) / 100);
  const billDiscountPaise = Math.min(lineTotalSum, Math.max(0, pctDiscount + billDiscountFlatPaise));

  const ratio = lineTotalSum > 0 ? Math.max(0, lineTotalSum - billDiscountPaise) / lineTotalSum : 1;

  const taxableTotalPaise = Math.round(taxableBeforeBillDisc * ratio);
  const cgstTotalPaise = Math.round(cgstBeforeBillDisc * ratio);
  const sgstTotalPaise = Math.round(sgstBeforeBillDisc * ratio);
  const igstTotalPaise = Math.round(igstBeforeBillDisc * ratio);
  const totalTaxPaise = cgstTotalPaise + sgstTotalPaise + igstTotalPaise;

  const netPayableRaw = Math.max(0, lineTotalSum - billDiscountPaise);
  // Indian retail POS rounds to nearest rupee (100 paise)
  const roundedRupeesPaise = Math.round(netPayableRaw / 100) * 100;
  const roundOffPaise = roundedRupeesPaise - netPayableRaw;

  return {
    subtotalPaise,
    itemDiscountPaise,
    billDiscountPaise,
    taxableTotalPaise,
    cgstTotalPaise,
    sgstTotalPaise,
    igstTotalPaise,
    totalTaxPaise,
    roundOffPaise,
    grandTotalPaise: roundedRupeesPaise,
  };
}
