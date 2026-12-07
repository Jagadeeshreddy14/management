import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { getStorage } from "firebase-admin/storage";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/server/auth";

const LOCAL_PROOF_DIRECTORY = path.join(
  process.cwd(),
  ".kirana-data",
  "delivery-proofs"
);
const MAX_IMAGE_BYTES = 600_000;
const CLOUDINARY_PROOF_PREFIX = "delivery-proofs/cloudinary/";

function getCloudinaryClient() {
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

function cloudinaryPublicIdFromKey(key: string): string {
  const publicId = key.slice(CLOUDINARY_PROOF_PREFIX.length);
  if (
    !publicId ||
    publicId.includes("..") ||
    publicId.startsWith("/") ||
    publicId.includes("\\")
  ) {
    throw new Error("Invalid Cloudinary delivery photo reference");
  }
  return publicId;
}

function explainCloudinaryError(error: unknown, action: string): HttpError {
  const details = error instanceof Error ? error.message : "Unknown Cloudinary error";
  return new HttpError(502, `Cloudinary ${action} failed: ${details}`);
}

function getBucket() {
  const admin = getFirebaseAdmin();
  if (!admin) return null;

  const bucketName =
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim();
  if (!bucketName) {
    throw new HttpError(
      503,
      "FIREBASE_STORAGE_BUCKET is missing. Set it to the exact bucket name shown in Firebase Console > Storage, then redeploy."
    );
  }
  return getStorage(admin.app).bucket(
    bucketName.replace(/^gs:\/\//i, "").replace(/\/+$/, "")
  );
}

function explainStorageError(error: unknown, bucketName: string): unknown {
  const message = error instanceof Error ? error.message : "";
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? error.code
      : undefined;
  const statusCode = Number(code);
  if (
    statusCode === 403 ||
    /permission denied|forbidden/i.test(message)
  ) {
    return new HttpError(
      503,
      "Firebase Storage denied the photo upload. Grant the Firebase service account Storage Object Admin access to the bucket."
    );
  }
  if (
    statusCode !== 404 &&
    !/specified bucket does not exist/i.test(message)
  ) {
    return error;
  }
  return new HttpError(
    503,
    `Delivery photo bucket "${bucketName}" does not exist. Create/enable the bucket in Firebase Console > Storage, then set FIREBASE_STORAGE_BUCKET to its exact name and redeploy.`
  );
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
  const cloudinaryClient = getCloudinaryClient();
  const bucket = cloudinaryClient ? null : getBucket();

  try {
    for (const image of images) {
      if (cloudinaryClient) {
        const uploaded = await cloudinaryClient.uploader.upload(
          `data:image/jpeg;base64,${image.toString("base64")}`,
          {
            folder: prefix,
            public_id: randomUUID(),
            resource_type: "image",
            type: "authenticated",
            overwrite: false,
          }
        );
        keys.push(`${CLOUDINARY_PROOF_PREFIX}${uploaded.public_id}`);
      } else {
        const key = `${prefix}/${randomUUID()}.jpg`;
        if (bucket) {
          await bucket.file(key).save(image, {
            metadata: {
              contentType: "image/jpeg",
              cacheControl: "private, max-age=3600",
            },
            resumable: false,
          });
        } else {
          const filePath = localFilePath(key);
          await fs.mkdir(path.dirname(filePath), { recursive: true });
          await fs.writeFile(filePath, image);
        }
        keys.push(key);
      }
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
    if (cloudinaryClient) throw explainCloudinaryError(error, "upload");
    throw bucket ? explainStorageError(error, bucket.name) : error;
  }
}

export async function readDeliveryProofImage(key: string): Promise<Buffer> {
  if (key.startsWith(CLOUDINARY_PROOF_PREFIX)) {
    const cloudinaryClient = getCloudinaryClient();
    if (!cloudinaryClient) {
      throw new HttpError(
        503,
        "Cloudinary credentials are required to read this delivery photo."
      );
    }

    const publicId = cloudinaryPublicIdFromKey(key);
    const signedDownloadUrl = cloudinaryClient.utils.private_download_url(
      publicId,
      "jpg",
      {
        resource_type: "image",
        type: "authenticated",
        expires_at: Math.floor(Date.now() / 1000) + 60,
      }
    );
    try {
      const response = await fetch(signedDownloadUrl);
      if (!response.ok) {
        if (response.status === 404) {
          throw new HttpError(404, "Cloudinary pickup photo not found.");
        }
        throw new HttpError(
          502,
          `Cloudinary photo download failed with status ${response.status}.`
        );
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw explainCloudinaryError(error, "download");
    }
  }

  const bucket = getBucket();
  if (bucket) {
    try {
      const [image] = await bucket.file(key).download();
      return image;
    } catch (error) {
      throw explainStorageError(error, bucket.name);
    }
  }
  return fs.readFile(localFilePath(key));
}

export async function deleteDeliveryProofImages(keys: string[]): Promise<void> {
  const cloudinaryKeys = keys.filter((key) =>
    key.startsWith(CLOUDINARY_PROOF_PREFIX)
  );
  const storageKeys = keys.filter(
    (key) => !key.startsWith(CLOUDINARY_PROOF_PREFIX)
  );

  if (cloudinaryKeys.length) {
    const cloudinaryClient = getCloudinaryClient();
    if (!cloudinaryClient) {
      throw new HttpError(
        503,
        "Cloudinary credentials are required to delete delivery photos."
      );
    }
    try {
      const results = await Promise.all(
        cloudinaryKeys.map((key) =>
          cloudinaryClient.uploader.destroy(cloudinaryPublicIdFromKey(key), {
            resource_type: "image",
            type: "authenticated",
            invalidate: true,
          })
        )
      );
      if (results.some((result) => !["ok", "not found"].includes(result.result))) {
        throw new Error("Cloudinary did not confirm delivery photo deletion");
      }
    } catch (error) {
      throw explainCloudinaryError(error, "delete");
    }
  }

  if (!storageKeys.length) return;
  const bucket = getBucket();
  try {
    await Promise.all(
      storageKeys.map((key) =>
        bucket
          ? bucket.file(key).delete()
          : fs.unlink(localFilePath(key))
      )
    );
  } catch (error) {
    throw bucket
      ? explainStorageError(error, bucket.name)
      : error;
  }
}
