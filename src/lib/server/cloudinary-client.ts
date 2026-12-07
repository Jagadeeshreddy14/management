import { v2 as cloudinary } from "cloudinary";
import { HttpError } from "@/lib/server/auth";

export function getCloudinaryClient() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  const hasAnyCredential = Boolean(cloudName || apiKey || apiSecret);
  if (!hasAnyCredential) return null;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new HttpError(
      503,
      "Cloudinary is only partially configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
    );
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
  return cloudinary;
}
