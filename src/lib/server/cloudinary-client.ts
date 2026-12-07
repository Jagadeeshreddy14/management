import { v2 as cloudinary } from "cloudinary";
import { HttpError } from "@/lib/server/auth";

export function getCloudinaryClient() {
  const cloudinaryUrl = process.env.CLOUDINARY_URL?.trim();
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  const hasAnyCredential = Boolean(
    cloudinaryUrl || cloudName || apiKey || apiSecret
  );
  if (!hasAnyCredential) return null;

  const hasCompleteExplicitCredentials = Boolean(
    cloudName && apiKey && apiSecret
  );
  let configured: ReturnType<typeof cloudinary.config> = {};
  if (!hasCompleteExplicitCredentials) {
    try {
      configured = cloudinary.config(true);
    } catch {
      throw new HttpError(
        503,
        "Cloudinary configuration is invalid. Set a valid CLOUDINARY_URL or all three Cloudinary credentials."
      );
    }
  }
  const resolvedCloudName = cloudName || configured.cloud_name;
  const resolvedApiKey = apiKey || configured.api_key;
  const resolvedApiSecret = apiSecret || configured.api_secret;
  if (!resolvedCloudName || !resolvedApiKey || !resolvedApiSecret) {
    throw new HttpError(
      503,
      "Cloudinary is only partially configured. Set CLOUDINARY_URL or all three of CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
    );
  }

  cloudinary.config({
    cloud_name: resolvedCloudName,
    api_key: resolvedApiKey,
    api_secret: resolvedApiSecret,
    secure: true,
  });
  return cloudinary;
}
