import crypto from "node:crypto";
import type { DatabaseState } from "@/lib/server/seed";
import { hashPassword } from "@/lib/server/auth";

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const RESET_REQUEST_COOLDOWN_MS = 60 * 1000;

function hashResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function issuePasswordResetToken(
  state: DatabaseState,
  email: string,
  now = Date.now()
): { email: string; name: string; token: string } | null {
  const user = state.users.find(
    (candidate) =>
      candidate.email.toLowerCase() === email.trim().toLowerCase() &&
      candidate.status === "active"
  );
  if (!user) return null;

  const mostRecentRequest = state.passwordResetTokens.find(
    (record) =>
      record.userId === user.id &&
      now - Date.parse(record.createdAt) < RESET_REQUEST_COOLDOWN_MS
  );
  if (mostRecentRequest) return null;

  const token = crypto.randomBytes(32).toString("base64url");
  state.passwordResetTokens = state.passwordResetTokens.filter(
    (record) => record.userId !== user.id && Date.parse(record.expiresAt) > now
  );
  state.passwordResetTokens.push({
    userId: user.id,
    tokenHash: hashResetToken(token),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + RESET_TOKEN_TTL_MS).toISOString(),
  });

  return { email: user.email, name: user.name, token };
}

export function completePasswordReset(
  state: DatabaseState,
  token: string,
  password: string,
  now = Date.now()
): boolean {
  const tokenHash = hashResetToken(token);
  const record = state.passwordResetTokens.find(
    (candidate) =>
      candidate.tokenHash === tokenHash && Date.parse(candidate.expiresAt) > now
  );
  if (!record) return false;

  const user = state.users.find(
    (candidate) => candidate.id === record.userId && candidate.status === "active"
  );
  if (!user) {
    state.passwordResetTokens = state.passwordResetTokens.filter(
      (candidate) => candidate.tokenHash !== tokenHash
    );
    return false;
  }

  user.passwordHash = hashPassword(password);
  user.sessionVersion = (user.sessionVersion ?? 0) + 1;
  user.updatedAt = new Date(now).toISOString();
  state.passwordResetTokens = state.passwordResetTokens.filter(
    (candidate) => candidate.userId !== user.id
  );
  return true;
}
