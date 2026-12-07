import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState } from "@/lib/server/repository";
import { handleApiError } from "@/lib/server/api-helpers";
import { getProductImageUrl } from "@/lib/product-images";
import { getStorefrontCoupons } from "@/lib/storefront-promotions";

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const publicStores = state.stores.filter(
      (store) =>
        store.isActive &&
        store.acceptsOrders &&
        store.onlineOrderingEnabled
    );
    const requestedStoreId = req.nextUrl.searchParams.get("storeId");
    const store = requestedStoreId
      ? publicStores.find((candidate) => candidate.id === requestedStoreId) ??
        publicStores[0]
      : publicStores[0];

    if (!store) {
      return NextResponse.json(
        { error: "This store is not available for online ordering." },
        { status: 404 }
      );
    }

    const inventory = new Map(
      state.inventory
        .filter(
          (item) =>
            item.businessId === store.businessId && item.storeId === store.id
        )
        .map((item) => [item.productId, item.quantity])
    );
    const products = state.products
      .filter(
        (product) =>
          product.businessId === store.businessId &&
          !product.deletedAt &&
          product.isActive
      )
      .map((product) => ({
        id: product.id,
        name: product.name,
        brand: product.brand,
        categoryId: product.categoryId,
        categoryName: product.categoryName,
        sellingPricePaise: product.sellingPricePaise,
        mrpPaise: product.mrpPaise,
        unit: product.unit,
        gstRatePercent: product.gstRatePercent,
        imageUrl: getProductImageUrl(product),
        stockQuantity: inventory.get(product.id) ?? 0,
      }));
    const branches = publicStores
      .filter((candidate) => candidate.businessId === store.businessId)
      .map((candidate) => ({
        id: candidate.id,
        businessId: candidate.businessId,
        name: candidate.name,
        code: candidate.code,
        address: candidate.address,
        phone: candidate.phone,
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        operatingHours: candidate.operatingHours,
        isPrimary: candidate.isPrimary,
        isActive: candidate.isActive,
        acceptsOrders: candidate.acceptsOrders,
        onlineOrderingEnabled: candidate.onlineOrderingEnabled,
        deliverySettings: candidate.deliverySettings,
        restrictDeliveryToZipcodes: candidate.restrictDeliveryToZipcodes,
        serviceableZipcodes: candidate.serviceableZipcodes,
        createdAt: candidate.createdAt,
        updatedAt: candidate.updatedAt,
      }));
    const business = state.businesses.find(
      (candidate) => candidate.id === store.businessId
    );
    const activeCoupons = getStorefrontCoupons(business).filter(
      (coupon) => coupon.isActive
    );

    return NextResponse.json({
      products,
      categories: state.categories.filter(
        (category) =>
          category.businessId === store.businessId && category.isActive
      ),
      branches,
      storeId: store.id,
      business: business
        ? {
            name: business.name,
            logoUrl: business.logoUrl,
            storefrontPosters: (business.storefrontPosters ?? []).filter(
              (poster) => poster.isActive
            ),
            storefrontOffers: (business.storefrontOffers ?? []).filter(
              (offer) =>
                offer.isActive &&
                (!offer.couponCode ||
                  activeCoupons.some((coupon) => coupon.code === offer.couponCode))
            ),
            storefrontCoupons: activeCoupons,
          }
        : null,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
