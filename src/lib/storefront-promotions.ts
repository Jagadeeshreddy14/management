import type { Business, StorefrontCoupon } from "@/types/domain";

export const DEFAULT_STOREFRONT_COUPONS: StorefrontCoupon[] = [
  {
    id: "coupon_pavan50",
    code: "PAVAN50",
    title: "₹50 off on orders of ₹300 or more",
    discountType: "fixed",
    discountValue: 5000,
    minOrderAmountPaise: 30000,
    maxDiscountPaise: 5000,
    isActive: true,
  },
  {
    id: "coupon_fresh10",
    code: "FRESH10",
    title: "10% off, up to ₹100",
    discountType: "percent",
    discountValue: 10,
    minOrderAmountPaise: 0,
    maxDiscountPaise: 10000,
    isActive: true,
  },
];

export function getStorefrontCoupons(
  business?: Pick<Business, "storefrontCoupons"> | null
): StorefrontCoupon[] {
  return business?.storefrontCoupons ?? DEFAULT_STOREFRONT_COUPONS;
}

export function calculateCouponDiscountPaise(
  coupon: StorefrontCoupon,
  subtotalPaise: number
): number | null {
  if (!coupon.isActive || subtotalPaise < coupon.minOrderAmountPaise) {
    return null;
  }

  const discount =
    coupon.discountType === "fixed"
      ? coupon.discountValue
      : Math.round((subtotalPaise * coupon.discountValue) / 100);
  const cappedDiscount =
    coupon.discountType === "percent" && coupon.maxDiscountPaise !== undefined
      ? Math.min(discount, coupon.maxDiscountPaise)
      : discount;
  return Math.min(subtotalPaise, cappedDiscount);
}
