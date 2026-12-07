"use client";

import { useState } from "react";
import {
  ImagePlus,
  Plus,
  Save,
  Tag,
  TicketPercent,
  Trash2,
  Upload,
} from "lucide-react";
import { DEFAULT_STOREFRONT_COUPONS } from "@/lib/storefront-promotions";
import type {
  Business,
  StorefrontCoupon,
  StorefrontOffer,
  StorefrontPoster,
} from "@/types/domain";

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900";

function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function rupeesToPaise(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
}

function paiseToRupees(value: number): string {
  return (value / 100).toFixed(2);
}

export function StorefrontMarketingSettings({ business }: { business: Business }) {
  const [logoUrl, setLogoUrl] = useState(business.logoUrl ?? "");
  const [posters, setPosters] = useState<StorefrontPoster[]>(
    business.storefrontPosters ?? []
  );
  const [offers, setOffers] = useState<StorefrontOffer[]>(
    business.storefrontOffers ?? []
  );
  const [coupons, setCoupons] = useState<StorefrontCoupon[]>(
    business.storefrontCoupons ?? DEFAULT_STOREFRONT_COUPONS
  );
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const updatePoster = (
    id: string,
    patch: Partial<StorefrontPoster>
  ) => {
    setPosters((current) =>
      current.map((poster) =>
        poster.id === id ? { ...poster, ...patch } : poster
      )
    );
  };

  const updateOffer = (id: string, patch: Partial<StorefrontOffer>) => {
    setOffers((current) =>
      current.map((offer) => (offer.id === id ? { ...offer, ...patch } : offer))
    );
  };

  const updateCoupon = (id: string, patch: Partial<StorefrontCoupon>) => {
    setCoupons((current) =>
      current.map((coupon) =>
        coupon.id === id ? { ...coupon, ...patch } : coupon
      )
    );
  };

  const uploadImage = async (
    file: File,
    onUploaded: (url: string) => void,
    uploadKey: string
  ) => {
    setError("");
    setMessage("");
    setUploading(uploadKey);
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch("/api/settings/storefront", {
        method: "POST",
        body: formData,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not upload this image");
      }
      onUploaded(data.imageUrl);
      setMessage("Image uploaded. Save storefront changes to publish it.");
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Could not upload this image"
      );
    } finally {
      setUploading("");
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/settings/storefront", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          logoUrl,
          storefrontPosters: posters,
          storefrontOffers: offers,
          storefrontCoupons: coupons,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.details?.join(", ") || data.error || "Could not save storefront settings"
        );
      }
      setMessage("Storefront branding, posters, offers, and coupons saved.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save storefront settings"
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      id="storefront-marketing"
      onSubmit={save}
      className="space-y-5 rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div>
        <div className="flex items-center gap-2">
          <ImagePlus className="h-5 w-5 text-emerald-700" />
          <h2 className="text-base font-bold text-slate-900">
            Online Shop Branding &amp; Promotions
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Manage what customers see in the public shop. Upload JPEG, PNG, or WebP
          images up to 5 MB.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {message}
        </div>
      )}

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[120px_1fr] sm:items-center">
        <div className="flex h-24 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
          {logoUrl ? (
            <img src={logoUrl} alt="Store logo preview" className="h-full w-full object-contain p-2" />
          ) : (
            <span className="text-2xl font-black text-emerald-800">
              {business.name.slice(0, 1)}
            </span>
          )}
        </div>
        <div className="space-y-2">
          <label className="block text-xs font-bold text-slate-800">Store logo / icon</label>
          <input
            type="url"
            value={logoUrl}
            onChange={(event) => setLogoUrl(event.target.value)}
            placeholder="https://..."
            className={inputClass}
          />
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
            <Upload className="h-3.5 w-3.5" />
            {uploading === "logo" ? "Uploading…" : "Upload logo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={Boolean(uploading)}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void uploadImage(file, setLogoUrl, "logo");
                event.currentTarget.value = "";
              }}
            />
          </label>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Home page posters</h3>
            <p className="text-[11px] text-slate-500">Up to 8 active or scheduled poster slots.</p>
          </div>
          <button
            type="button"
            disabled={posters.length >= 8}
            onClick={() =>
              setPosters((current) => [
                ...current,
                {
                  id: createId("poster"),
                  title: "",
                  subtitle: "",
                  imageUrl: "",
                  isActive: true,
                },
              ])
            }
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add poster
          </button>
        </div>

        {posters.length === 0 && (
          <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
            No custom posters yet. Add one to feature a campaign on the online shop.
          </p>
        )}

        <div className="grid gap-3 lg:grid-cols-2">
          {posters.map((poster) => (
            <article key={poster.id} className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="flex items-start gap-3">
                <div className="flex h-20 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                  {poster.imageUrl ? (
                    <img src={poster.imageUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <ImagePlus className="h-5 w-5 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <input
                    value={poster.title}
                    onChange={(event) => updatePoster(poster.id, { title: event.target.value })}
                    placeholder="Poster title"
                    maxLength={100}
                    className={inputClass}
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                    <Upload className="h-3 w-3" />
                    {uploading === poster.id ? "Uploading…" : "Upload image"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      disabled={Boolean(uploading)}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) {
                          void uploadImage(
                            file,
                            (imageUrl) => updatePoster(poster.id, { imageUrl }),
                            poster.id
                          );
                        }
                        event.currentTarget.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>
              <input
                type="url"
                value={poster.imageUrl}
                onChange={(event) => updatePoster(poster.id, { imageUrl: event.target.value })}
                placeholder="Poster image URL (HTTPS)"
                className={inputClass}
              />
              <textarea
                value={poster.subtitle}
                onChange={(event) => updatePoster(poster.id, { subtitle: event.target.value })}
                placeholder="Short caption"
                maxLength={180}
                rows={2}
                className={inputClass}
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={poster.isActive}
                    onChange={(event) => updatePoster(poster.id, { isActive: event.target.checked })}
                  />
                  Visible in shop
                </label>
                <button
                  type="button"
                  onClick={() => setPosters((current) => current.filter((item) => item.id !== poster.id))}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="space-y-3 border-t border-slate-200 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-emerald-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Store offers</h3>
              <p className="text-[11px] text-slate-500">Promotional messages shown on the shop home page.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={offers.length >= 12}
            onClick={() =>
              setOffers((current) => [
                ...current,
                {
                  id: createId("offer"),
                  title: "",
                  description: "",
                  isActive: true,
                },
              ])
            }
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add offer
          </button>
        </div>
        {offers.map((offer) => (
          <div key={offer.id} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-2">
            <input
              value={offer.title}
              onChange={(event) => updateOffer(offer.id, { title: event.target.value })}
              placeholder="Offer headline"
              maxLength={100}
              className={inputClass}
            />
            <input
              value={offer.description}
              onChange={(event) => updateOffer(offer.id, { description: event.target.value })}
              placeholder="Offer details"
              maxLength={180}
              className={inputClass}
            />
            <select
              value={offer.couponCode ?? ""}
              onChange={(event) =>
                updateOffer(offer.id, { couponCode: event.target.value || undefined })
              }
              className={inputClass}
            >
              <option value="">No coupon attached</option>
              {coupons.map((coupon) => (
                <option key={coupon.id} value={coupon.code}>
                  {coupon.code} {coupon.isActive ? "" : "(inactive)"}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={offer.isActive}
                  onChange={(event) => updateOffer(offer.id, { isActive: event.target.checked })}
                />
                Visible in shop
              </label>
              <button
                type="button"
                onClick={() => setOffers((current) => current.filter((item) => item.id !== offer.id))}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="space-y-3 border-t border-slate-200 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TicketPercent className="h-4 w-4 text-emerald-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Coupon codes</h3>
              <p className="text-[11px] text-slate-500">Discounts are recalculated and checked by the order API.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={coupons.length >= 20}
            onClick={() =>
              setCoupons((current) => [
                ...current,
                {
                  id: createId("coupon"),
                  code: "",
                  title: "",
                  discountType: "fixed",
                  discountValue: 1000,
                  minOrderAmountPaise: 0,
                  isActive: true,
                },
              ])
            }
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add coupon
          </button>
        </div>
        {coupons.map((coupon) => (
          <article key={coupon.id} className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={coupon.code}
                onChange={(event) => updateCoupon(coupon.id, { code: event.target.value.toUpperCase() })}
                placeholder="CODE"
                maxLength={24}
                className={`${inputClass} font-mono font-bold uppercase`}
              />
              <input
                value={coupon.title}
                onChange={(event) => updateCoupon(coupon.id, { title: event.target.value })}
                placeholder="Customer-facing coupon description"
                maxLength={100}
                className={inputClass}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-[11px] font-semibold text-slate-600">
                Discount type
                <select
                  value={coupon.discountType}
                  onChange={(event) =>
                    updateCoupon(coupon.id, {
                      discountType: event.target.value as StorefrontCoupon["discountType"],
                      discountValue: event.target.value === "percent" ? 10 : 1000,
                    })
                  }
                  className={inputClass}
                >
                  <option value="fixed">Fixed amount</option>
                  <option value="percent">Percentage</option>
                </select>
              </label>
              <label className="space-y-1 text-[11px] font-semibold text-slate-600">
                {coupon.discountType === "fixed" ? "Discount (₹)" : "Discount (%)"}
                <input
                  type="number"
                  min={coupon.discountType === "fixed" ? 0.01 : 1}
                  max={coupon.discountType === "percent" ? 100 : undefined}
                  step={coupon.discountType === "fixed" ? 0.01 : 1}
                  value={
                    coupon.discountType === "fixed"
                      ? paiseToRupees(coupon.discountValue)
                      : coupon.discountValue
                  }
                  onChange={(event) =>
                    updateCoupon(coupon.id, {
                      discountValue:
                        coupon.discountType === "fixed"
                          ? rupeesToPaise(event.target.value)
                          : Math.round(Number(event.target.value) || 0),
                    })
                  }
                  className={inputClass}
                />
              </label>
              <label className="space-y-1 text-[11px] font-semibold text-slate-600">
                Minimum order (₹)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={paiseToRupees(coupon.minOrderAmountPaise)}
                  onChange={(event) =>
                    updateCoupon(coupon.id, {
                      minOrderAmountPaise: rupeesToPaise(event.target.value),
                    })
                  }
                  className={inputClass}
                />
              </label>
              {coupon.discountType === "percent" && (
                <label className="space-y-1 text-[11px] font-semibold text-slate-600">
                  Maximum discount (₹)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={
                      coupon.maxDiscountPaise === undefined
                        ? ""
                        : paiseToRupees(coupon.maxDiscountPaise)
                    }
                    onChange={(event) =>
                      updateCoupon(coupon.id, {
                        maxDiscountPaise: event.target.value
                          ? rupeesToPaise(event.target.value)
                          : undefined,
                      })
                    }
                    className={inputClass}
                  />
                </label>
              )}
            </div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={coupon.isActive}
                  onChange={(event) => updateCoupon(coupon.id, { isActive: event.target.checked })}
                />
                Active
              </label>
              <button
                type="button"
                onClick={() => setCoupons((current) => current.filter((item) => item.id !== coupon.id))}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
          </article>
        ))}
      </section>

      <div className="flex justify-end border-t border-slate-200 pt-4">
        <button
          type="submit"
          disabled={busy || Boolean(uploading)}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {busy ? "Saving…" : "Save storefront"}
        </button>
      </div>
    </form>
  );
}
