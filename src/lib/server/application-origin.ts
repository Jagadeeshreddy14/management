import { HttpError } from "@/lib/server/auth";

const DEFAULT_PRODUCTION_APP_URL = "https://management-5a38.onrender.com";

export function getApplicationOrigin(requestOrigin: string): string {
  const configuredUrl = process.env.APP_BASE_URL?.trim();
  const renderUrl = process.env.RENDER_EXTERNAL_URL?.trim();
  const applicationUrl =
    configuredUrl ||
    renderUrl ||
    (process.env.NODE_ENV === "production"
      ? DEFAULT_PRODUCTION_APP_URL
      : requestOrigin);
  const url = new URL(applicationUrl);
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    (process.env.NODE_ENV === "production" && url.protocol !== "https:")
  ) {
    throw new HttpError(503, "Application URL is not configured correctly");
  }
  return url.origin;
}
