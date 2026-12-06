import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { SafeUser, UserAccount, UserRole } from "@/types/domain";
import { hasPermission, type Permission } from "@/lib/rbac";

const SESSION_COOKIE = "kirana_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function getSessionSecret(): string {
  return process.env.KIRANA_SESSION_SECRET || "dev-kiranapro-change-in-production-secret-key";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, originalHex] = storedHash.split(":");
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export interface SessionPayload {
  userId: string;
  businessId: string;
  role: UserRole;
  sessionVersion?: number;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, "exp">): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function setSessionCookie(
  user: Pick<UserAccount, "id" | "businessId" | "role"> & { sessionVersion?: number }
): Promise<void> {
  const token = signSessionToken({
    userId: user.id,
    businessId: user.businessId,
    role: user.role,
    sessionVersion: user.sessionVersion ?? 0,
  });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export async function getSessionPayloadFromCookies(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}

export function toSafeUser(user: UserAccount): SafeUser {
  return {
    id: user.id,
    businessId: user.businessId,
    storeIds: user.storeIds,
    defaultStoreId: user.defaultStoreId,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
    vehicleNumber: user.vehicleNumber,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export function assertAuthorized(user: SafeUser | null, permission: Permission): SafeUser {
  if (!user) {
    throw new HttpError(401, "Authentication required");
  }
  if (user.status !== "active") {
    throw new HttpError(403, "Account is not active");
  }
  if (!hasPermission(user.role, permission)) {
    throw new HttpError(403, `Permission denied: ${permission}`);
  }
  return user;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
