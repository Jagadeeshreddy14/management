import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
} from "@/lib/server/api-helpers";
import { getCloudinaryClient } from "@/lib/server/cloudinary-client";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { appendAudit } from "@/lib/server/store-engine";
import { storefrontMarketingSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

const MAX_STOREFRONT_IMAGE_BYTES = 5_000_000;

function isSupportedImage(bytes: Uint8Array, mimeType: string): boolean {
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  if (mimeType === "image/webp") {
    return (
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
    );
  }
  return false;
}

export async function PUT(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    assertAuthorized(
      await getCurrentUserFromSession(state),
      "settings:manage"
    );
    const parsed = storefrontMarketingSchema.parse(await req.json());

    const business = await mutateDatabaseState(async (currentState) => {
      const user = assertAuthorized(
        await getCurrentUserFromSession(currentState),
        "settings:manage"
      );
      const currentBusiness = currentState.businesses.find(
        (candidate) => candidate.id === user.businessId
      );
      if (!currentBusiness) throw new HttpError(404, "Business not found");

      currentBusiness.logoUrl = parsed.logoUrl || undefined;
      currentBusiness.storefrontPosters = parsed.storefrontPosters;
      currentBusiness.storefrontOffers = parsed.storefrontOffers;
      currentBusiness.storefrontCoupons = parsed.storefrontCoupons;
      currentBusiness.updatedAt = new Date().toISOString();
      appendAudit(currentState, {
        businessId: user.businessId,
        user,
        action: "STOREFRONT_MARKETING_UPDATED",
        entity: "business",
        entityId: currentBusiness.id,
        details: "Updated storefront logo, posters, offers, and coupons",
      });
      return currentBusiness;
    });

    return NextResponse.json({ business });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > MAX_STOREFRONT_IMAGE_BYTES + 100_000) {
      throw new HttpError(413, "Storefront images must be smaller than 5 MB");
    }

    const state = await getDatabaseState();
    const user = assertAuthorized(
      await getCurrentUserFromSession(state),
      "settings:manage"
    );
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new HttpError(400, "Choose an image to upload");
    }
    if (file.size < 1 || file.size > MAX_STOREFRONT_IMAGE_BYTES) {
      throw new HttpError(413, "Storefront images must be smaller than 5 MB");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isSupportedImage(bytes, file.type)) {
      throw new HttpError(400, "Upload a valid JPEG, PNG, or WebP image");
    }
    const cloudinaryClient = getCloudinaryClient();
    if (!cloudinaryClient) {
      throw new HttpError(
        503,
        "Configure the Cloudinary server credentials before uploading storefront images."
      );
    }

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const folderBusinessId = user.businessId.replace(/[^a-zA-Z0-9_-]/g, "_");
    const dataUrl = `data:${file.type};base64,${Buffer.from(bytes).toString("base64")}`;
    const uploaded = await cloudinaryClient.uploader
      .upload(dataUrl, {
        folder: `storefront/${folderBusinessId}`,
        public_id: randomUUID(),
        resource_type: "image",
        overwrite: false,
      })
      .catch((error: unknown) => {
        const details =
          error instanceof Error ? error.message : "Unknown Cloudinary error";
        throw new HttpError(502, `Cloudinary image upload failed: ${details}`);
      });
    if (
      !cloudName ||
      typeof uploaded.secure_url !== "string" ||
      !uploaded.secure_url.startsWith(
        `https://res.cloudinary.com/${cloudName}/image/upload/`
      )
    ) {
      throw new HttpError(502, "Cloudinary returned an invalid image URL");
    }

    return NextResponse.json({ imageUrl: uploaded.secure_url });
  } catch (error) {
    return handleApiError(error);
  }
}
