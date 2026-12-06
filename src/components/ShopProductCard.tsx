"use client";

import { useState } from "react";
import { Heart, Plus, Minus } from "lucide-react";
import { formatINR } from "@/lib/money";
import { getProductImageUrl } from "@/lib/product-images";

export interface StorefrontProduct {
  id: string;
  name: string;
  brand: string;
  categoryId: string;
  categoryName: string;
  sellingPricePaise: number;
  mrpPaise: number;
  unit: string;
  gstRatePercent: number;
  imageUrl?: string;
  stockQuantity: number;
}

export function getCategoryVisual(catName: string): { emoji: string; label: string } {
  const lower = catName.toLowerCase();
  if (lower.includes("fruit") || lower.includes("veg"))
    return { emoji: "🥬", label: "Fresh Produce" };
  if (lower.includes("dairy") || lower.includes("milk") || lower.includes("bakery"))
    return { emoji: "🥛", label: "Dairy & Bakery" };
  if (lower.includes("rice") || lower.includes("atta") || lower.includes("dal"))
    return { emoji: "🌾", label: "Rice & Atta" };
  if (lower.includes("oil") || lower.includes("ghee"))
    return { emoji: "🫗", label: "Oils & Ghee" };
  if (lower.includes("snack") || lower.includes("biscuit"))
    return { emoji: "🍪", label: "Snacks" };
  if (lower.includes("beverage") || lower.includes("tea") || lower.includes("coffee"))
    return { emoji: "☕", label: "Beverages" };
  if (lower.includes("personal"))
    return { emoji: "🧴", label: "Personal Care" };
  return { emoji: "🧹", label: "Household" };
}

interface ShopProductCardProps {
  product: StorefrontProduct;
  qtyInCart: number;
  isWishlisted: boolean;
  onAdd: () => void;
  onDec: () => void;
  onInc: () => void;
  onToggleWishlist: () => void;
  onOpenDetails: () => void;
}

export function ShopProductCard({
  product,
  qtyInCart,
  isWishlisted,
  onAdd,
  onDec,
  onInc,
  onToggleWishlist,
  onOpenDetails,
}: ShopProductCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const out = product.stockQuantity <= 0;
  const vis = getCategoryVisual(product.categoryName);
  const imgSrc = getProductImageUrl(product);
  const discountPct =
    product.mrpPaise > product.sellingPricePaise
      ? Math.round(
          ((product.mrpPaise - product.sellingPricePaise) / product.mrpPaise) * 100
        )
      : 0;

  return (
    <div
      data-in-cart={qtyInCart > 0}
      className="kp-product-card kp-motion-card relative flex flex-col justify-between rounded-[12px] border border-slate-200 bg-white p-3 transition hover:border-[#168447] hover:shadow-sm"
    >
      {/* Discount badge (#F59E0B) + Wishlist Heart */}
      <div className="flex items-start justify-between gap-1">
        {discountPct > 0 ? (
          <span className="kp-discount-badge rounded-[6px] bg-[#F59E0B] px-1.5 py-0.5 text-[10px] font-bold text-[#202820]">
            {discountPct}% OFF
          </span>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onToggleWishlist}
          aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
          className="kp-action rounded-full p-1 text-slate-400 transition hover:bg-[#F4F7F4] hover:text-rose-600"
        >
          <Heart
            className={`h-4 w-4 ${isWishlisted ? "fill-rose-500 text-rose-500" : ""}`}
          />
        </button>
      </div>

      {/* Product Visual Tile & Title (clickable for Product Details) */}
      <button
        type="button"
        onClick={onOpenDetails}
        className="group mt-1 text-left focus:outline-none"
      >
        <div className="relative flex h-28 items-center justify-center overflow-hidden rounded-[10px] bg-[#F4F7F4]">
          {!imgFailed ? (
            <img
              src={imgSrc}
              alt={product.name}
              loading="lazy"
              onError={() => setImgFailed(true)}
              className="kp-product-image h-full w-full object-contain p-1.5 transition duration-200 group-hover:scale-105"
            />
          ) : (
            <span className="text-4xl select-none" aria-hidden="true">
              {vis.emoji}
            </span>
          )}
          <span className="absolute right-1.5 bottom-1.5 rounded bg-white/95 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#202820]/75 shadow-xs">
            {product.unit}
          </span>
        </div>

        <div className="mt-2">
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#168447]">
            {product.brand}
          </div>
          <div className="mt-0.5 line-clamp-2 min-h-[32px] text-xs font-bold leading-snug text-[#202820]">
            {product.name}
          </div>
          <div className="mt-1 text-[11px] font-medium">
            {out ? (
              <span className="text-rose-600">Out of stock</span>
            ) : product.stockQuantity <= 5 ? (
              <span className="text-amber-700">Only {product.stockQuantity} left</span>
            ) : (
              <span className="text-[#202820]/60">In stock</span>
            )}
          </div>
        </div>
      </button>

      {/* Price + Add / Quantity Controls */}
      <div className="mt-2.5 flex items-end justify-between gap-1.5 border-t border-slate-100 pt-2">
        <div>
          <div className="text-sm font-extrabold text-[#202820]">
            {formatINR(product.sellingPricePaise)}
          </div>
          {product.mrpPaise > product.sellingPricePaise && (
            <div className="text-[11px] text-slate-400 line-through">
              {formatINR(product.mrpPaise)}
            </div>
          )}
        </div>

        {qtyInCart === 0 ? (
          <button
            type="button"
            disabled={out}
            onClick={onAdd}
            aria-label={`Add ${product.name} to cart`}
            className="kp-action rounded-[10px] border border-[#168447] bg-white px-3.5 py-1.5 text-xs font-bold text-[#168447] transition hover:bg-[#168447] hover:text-white disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
          >
            ADD
          </button>
        ) : (
          <div className="flex items-center rounded-[10px] bg-[#168447] text-white">
            <button
              type="button"
              onClick={onDec}
              className="px-2 py-1.5 hover:bg-black/10"
              aria-label="Decrease quantity"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span key={qtyInCart} className="kp-quantity-pop min-w-[20px] text-center text-xs font-bold">
              {qtyInCart}
            </span>
            <button
              type="button"
              disabled={qtyInCart >= product.stockQuantity}
              onClick={onInc}
              className="px-2 py-1.5 hover:bg-black/10 disabled:opacity-40"
              aria-label="Increase quantity"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
