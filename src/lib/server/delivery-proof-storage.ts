import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getStorage } from "firebase-admin/storage";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/server/auth";

const LOCAL_PROOF_DIRECTORY = path.join(
  process.cwd(),
  ".kirana-data",
  "delivery-proofs"
);
const MAX_IMAGE_BYTES = 600_000;

function getBucket() {
  const admin = getFirebaseAdmin();
  if (!admin) return null;

  const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (!bucketName) {
    throw new Error("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is required for delivery photos");
  }
  return getStorage(admin.app).bucket(bucketName);
}

function decodeImageDataUrl(dataUrl: string): Buffer {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new HttpError(400, "Pickup photos must be compressed JPEG images");

  const image = Buffer.from(match[1], "base64");
  if (!image.length || image.length > MAX_IMAGE_BYTES) {
    throw new HttpError(400, "Each pickup photo must be smaller than 600 KB");
  }
  if (image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    throw new HttpError(400, "Pickup photo is not a valid JPEG image");
  }
  return image;
}

function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function localFilePath(key: string): string {
  if (!key.startsWith("delivery-proofs/") || key.includes("..")) {
    throw new Error("Invalid delivery photo reference");
  }
  const resolved = path.resolve(LOCAL_PROOF_DIRECTORY, key.slice("delivery-proofs/".length));
  if (!resolved.startsWith(`${LOCAL_PROOF_DIRECTORY}${path.sep}`)) {
    throw new Error("Invalid delivery photo reference");
  }
  return resolved;
}

export async function saveDeliveryProofImages(
  dataUrls: string[],
  businessId: string,
  orderId: string
): Promise<string[]> {
  if (dataUrls.length < 1 || dataUrls.length > 3) {
    throw new HttpError(400, "Upload between 1 and 3 pickup photos");
  }

  const images = dataUrls.map(decodeImageDataUrl);
  const prefix = `delivery-proofs/${safeSegment(businessId)}/${safeSegment(orderId)}`;
  const keys: string[] = [];

  try {
    const bucket = getBucket();
    for (const image of images) {
      const key = `${prefix}/${randomUUID()}.jpg`;
      if (bucket) {
        await bucket.file(key).save(image, {
          metadata: { contentType: "image/jpeg", cacheControl: "private, max-age=3600" },
          resumable: false,
        });
      } else {
        const filePath = localFilePath(key);
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, image);
      }
      keys.push(key);
    }
    return keys;
  } catch (error) {
    if (keys.length) {
      try {
        await deleteDeliveryProofImages(keys);
      } catch (cleanupError) {
        console.error("Could not clean up incomplete delivery photo upload:", cleanupError);
      }
    }
    throw error;
  }
}

export async function readDeliveryProofImage(key: string): Promise<Buffer> {
  const bucket = getBucket();
  if (bucket) {
    const [image] = await bucket.file(key).download();
    return image;
  }
  return fs.readFile(localFilePath(key));
}

export async function deleteDeliveryProofImages(keys: string[]): Promise<void> {
  const bucket = getBucket();
  await Promise.all(
    keys.map((key) =>
      bucket
        ? bucket.file(key).delete()
        : fs.unlink(localFilePath(key))
    )
  );
}
