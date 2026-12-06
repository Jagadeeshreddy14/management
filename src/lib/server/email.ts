import { formatINR } from "@/lib/money";
import { describeOrderMilestone } from "@/lib/notifications";
import { deliveryOrderToInvoiceSale } from "@/lib/invoice";
import type { Business, DeliveryOrder, Product, SaleRecord, StoreBranch } from "@/types/domain";

export interface EmailDispatchResult {
  sent: boolean;
  provider: "gmail" | "resend" | "brevo" | "local_preview";
  toEmail: string;
  subject: string;
  html: string;
  message: string;
}

export function renderInvoiceEmailHtml(
  sale: SaleRecord,
  business: Pick<Business, "name" | "gstin" | "address" | "phone" | "receiptFooter" | "upiId">,
  branch?: Pick<StoreBranch, "name" | "address" | "phone">
): string {
  const rowsHtml = sale.items
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;">
          <div style="font-weight:600;color:#202820;">${item.productName}</div>
          <div style="font-size:11px;color:#64748b;">HSN ${item.hsnCode} · GST ${item.gstRatePercent}%</div>
        </td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;">${item.quantity} ${item.unit}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;">${formatINR(item.unitPricePaise)}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">${formatINR(item.lineTotalPaise)}</td>
      </tr>`
    )
    .join("");

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F4F7F4;font-family:Arial,Helvetica,sans-serif;color:#202820;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#168447;color:#ffffff;padding:20px 24px;">
        <div style="font-size:18px;font-weight:700;">${business.name}</div>
        ${branch ? `<div style="font-size:12px;margin-top:2px;">Branch: ${branch.name}</div>` : ""}
        <div style="font-size:11px;margin-top:4px;opacity:0.9;">
          ${branch?.address || business.address} · Ph: ${branch?.phone || business.phone}
          ${business.gstin ? ` · GSTIN: ${business.gstin}` : ""}
        </div>
      </div>

      <div style="padding:20px 24px;">
        <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:16px;">
          <div>
            <strong>${business.gstin ? "Tax Invoice" : "Bill of Supply"}:</strong> ${sale.invoiceNumber}<br/>
            <span style="color:#64748b;">Date: ${new Date(sale.createdAt).toLocaleString("en-IN")}</span>
          </div>
          <div style="text-align:right;">
            <strong>Customer:</strong> ${sale.customerName || "Valued Customer"}<br/>
            ${sale.customerPhone ? `<span style="color:#64748b;">${sale.customerPhone}</span>` : ""}
          </div>
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead>
            <tr style="background:#F4F7F4;text-align:left;font-size:11px;text-transform:uppercase;color:#475569;">
              <th style="padding:8px 6px;">Item</th>
              <th style="padding:8px 6px;text-align:right;">Qty</th>
              <th style="padding:8px 6px;text-align:right;">Rate</th>
              <th style="padding:8px 6px;text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div style="margin-top:16px;padding-top:12px;border-top:1px dashed #cbd5e1;font-size:13px;">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
            <span>Subtotal</span><span>${formatINR(sale.subtotalPaise)}</span>
          </div>
          ${
            sale.itemDiscountPaise + sale.billDiscountPaise > 0
              ? `<div style="display:flex;justify-content:space-between;color:#168447;margin-bottom:4px;"><span>Discounts</span><span>-${formatINR(
                  sale.itemDiscountPaise + sale.billDiscountPaise
                )}</span></div>`
              : ""
          }
          <div style="display:flex;justify-content:space-between;color:#64748b;margin-bottom:4px;">
            <span>Taxable Value</span><span>${formatINR(sale.taxableTotalPaise)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;color:#64748b;margin-bottom:4px;">
            <span>GST (${sale.igstTotalPaise > 0 ? "IGST" : "CGST + SGST"})</span>
            <span>${formatINR(sale.totalTaxPaise)}</span>
          </div>
          ${
            sale.notes
              ? `<div style="font-size:12px;color:#475569;margin-bottom:4px;">${sale.notes}</div>`
              : ""
          }
          <div style="display:flex;justify-content:space-between;margin-top:8px;padding-top:8px;border-top:2px solid #202820;font-size:16px;font-weight:700;">
            <span>Total Payable</span><span>${formatINR(sale.grandTotalPaise)}</span>
          </div>
        </div>

        <p style="margin-top:18px;font-size:11px;color:#64748b;text-align:center;">
          ${business.receiptFooter}
        </p>
      </div>
    </div>
  </body>
</html>`;
}

function extractEmailAddress(raw: string): string {
  const cleaned = raw.trim().replace(/^["']|["']$/g, "");
  const match = cleaned.match(/<([^>]+)>/);
  return (match ? match[1] : cleaned).trim();
}

function isFreeWebmailDomain(email: string): boolean {
  return /@(gmail\.com|yahoo\.com|outlook\.com|hotmail\.com|icloud\.com)$/i.test(email);
}

function requireConfiguredSender(raw: string | undefined): { from: string; email: string } {
  const from = raw?.trim();
  if (!from) {
    throw new Error(
      "Email provider is configured but EMAIL_FROM is missing. Set EMAIL_FROM to a sender verified with your provider."
    );
  }

  const email = extractEmailAddress(from);
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
    throw new Error("EMAIL_FROM must contain a valid sender email address.");
  }

  const cleanedFrom = from.replace(/^["']|["']$/g, "");
  const displayName = cleanedFrom.match(/^(.+?)\s*<[^>]+>$/)?.[1]?.trim();
  return {
    from: displayName ? `${displayName} <${email}>` : email,
    email,
  };
}

async function sendViaResend(params: {
  apiKey: string;
  from: string;
  toEmail: string;
  subject: string;
  html: string;
}): Promise<EmailDispatchResult> {
  const senderEmail = extractEmailAddress(params.from);
  if (isFreeWebmailDomain(senderEmail)) {
    throw new Error(
      "Resend requires a sender on a verified domain. Set EMAIL_FROM to that address or configure Brevo with a verified sender."
    );
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.toEmail],
      subject: params.subject,
      html: params.html,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    const isDomainNotVerified =
      res.status === 403 && /domain is not verified/i.test(errText);
    if (isDomainNotVerified) {
      throw new Error(
        "Resend sender domain is not verified. Verify the EMAIL_FROM domain in Resend before sending live email."
      );
    }
    throw new Error(`Resend API error: ${errText}`);
  }

  return {
    sent: true,
    provider: "resend",
    toEmail: params.toEmail,
    subject: params.subject,
    html: params.html,
    message: `Invoice emailed to ${params.toEmail} via Resend.`,
  };
}

async function sendViaBrevo(params: {
  apiKey: string;
  from: string;
  businessName: string;
  toEmail: string;
  subject: string;
  html: string;
}): Promise<EmailDispatchResult> {
  const senderEmail = extractEmailAddress(params.from);
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": params.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: { name: params.businessName, email: senderEmail },
      to: [{ email: params.toEmail }],
      subject: params.subject,
      htmlContent: params.html,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Brevo API error: ${errText}`);
  }
  return {
    sent: true,
    provider: "brevo",
    toEmail: params.toEmail,
    subject: params.subject,
    html: params.html,
    message: `Invoice emailed to ${params.toEmail} via Brevo.`,
  };
}

type LiveEmailProvider = "gmail" | "resend" | "brevo";

function getSelectedEmailProvider(): LiveEmailProvider | undefined {
  const provider = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (!provider) return undefined;
  if (provider === "gmail" || provider === "resend" || provider === "brevo") {
    return provider;
  }
  throw new Error("EMAIL_PROVIDER must be gmail, resend, or brevo.");
}

async function getGmailAccessToken(): Promise<string> {
  const clientId = process.env.GMAIL_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GMAIL_OAUTH_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) {
    const missing = [
      !clientId && "GMAIL_OAUTH_CLIENT_ID",
      !clientSecret && "GMAIL_OAUTH_CLIENT_SECRET",
      !refreshToken && "GMAIL_REFRESH_TOKEN",
    ].filter(Boolean);
    throw new Error(`Gmail API is missing OAuth configuration: ${missing.join(", ")}.`);
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });
  const responseText = await response.text();
  let responseBody: unknown;
  try {
    responseBody = JSON.parse(responseText);
  } catch {
    responseBody = undefined;
  }

  if (!response.ok) {
    const errorCode =
      typeof responseBody === "object" &&
      responseBody !== null &&
      "error" in responseBody &&
      typeof responseBody.error === "string"
        ? `: ${responseBody.error}`
        : "";
    throw new Error(
      `Google OAuth token refresh failed (HTTP ${response.status}${errorCode}). Check the Gmail OAuth client and refresh token.`
    );
  }

  if (
    typeof responseBody !== "object" ||
    responseBody === null ||
    !("access_token" in responseBody) ||
    typeof responseBody.access_token !== "string"
  ) {
    throw new Error("Google OAuth returned no access token.");
  }
  return responseBody.access_token;
}

function encodeMimeHeader(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

async function sendViaGmail(params: {
  from: { email: string; displayName?: string };
  businessName: string;
  toEmail: string;
  subject: string;
  html: string;
}): Promise<EmailDispatchResult> {
  const toEmail = params.toEmail.trim();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(toEmail)) {
    throw new Error("A valid recipient email address is required.");
  }

  const htmlBody = Buffer.from(params.html, "utf8")
    .toString("base64")
    .match(/.{1,76}/g)
    ?.join("\r\n") ?? "";
  const fromName = params.from.displayName || params.businessName;
  const mimeMessage = [
    `From: ${encodeMimeHeader(fromName)} <${params.from.email}>`,
    `To: ${toEmail}`,
    `Subject: ${encodeMimeHeader(params.subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    htmlBody,
  ].join("\r\n");
  const raw = Buffer.from(mimeMessage, "utf8").toString("base64url");
  const accessToken = await getGmailAccessToken();
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw }),
  });

  if (!response.ok) {
    throw new Error(
      `Gmail API rejected the email (HTTP ${response.status}). Check the OAuth account and Gmail sender alias.`
    );
  }

  return {
    sent: true,
    provider: "gmail",
    toEmail,
    subject: params.subject,
    html: params.html,
    message: `Gmail accepted the email request for ${toEmail}; this confirms API acceptance, not inbox delivery.`,
  };
}

async function sendWithSelectedProvider(params: {
  toEmail: string;
  subject: string;
  html: string;
  businessName: string;
}): Promise<EmailDispatchResult | undefined> {
  const provider = getSelectedEmailProvider();
  if (!provider) return undefined;

  const sender = requireConfiguredSender(process.env.EMAIL_FROM);
  if (provider === "gmail") {
    return sendViaGmail({
      from: sender,
      businessName: params.businessName,
      toEmail: params.toEmail,
      subject: params.subject,
      html: params.html,
    });
  }
  if (provider === "resend") {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) throw new Error("EMAIL_PROVIDER=resend requires RESEND_API_KEY.");
    return sendViaResend({
      apiKey,
      from: sender.from,
      toEmail: params.toEmail,
      subject: params.subject,
      html: params.html,
    });
  }

  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) throw new Error("EMAIL_PROVIDER=brevo requires BREVO_API_KEY.");
  return sendViaBrevo({
    apiKey,
    from: sender.from,
    businessName: params.businessName,
    toEmail: params.toEmail,
    subject: params.subject,
    html: params.html,
  });
}

export async function sendInvoiceEmail(params: {
  toEmail: string;
  sale: SaleRecord;
  business: Pick<Business, "name" | "gstin" | "address" | "phone" | "receiptFooter" | "upiId">;
  branch?: Pick<StoreBranch, "name" | "address" | "phone">;
}): Promise<EmailDispatchResult> {
  const subject = `Invoice ${params.sale.invoiceNumber} from ${params.business.name} (${formatINR(
    params.sale.grandTotalPaise
  )})`;
  const html = renderInvoiceEmailHtml(params.sale, params.business, params.branch);
  const selectedProviderResult = await sendWithSelectedProvider({
    toEmail: params.toEmail,
    subject,
    html,
    businessName: params.business.name,
  });
  if (selectedProviderResult) return selectedProviderResult;

  const configuredFrom = process.env.EMAIL_FROM?.trim();

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const brevoKey = process.env.BREVO_API_KEY?.trim();

  if (!resendKey && !brevoKey) {
    return {
      sent: false,
      provider: "local_preview",
      toEmail: params.toEmail,
      subject,
      html,
      message: `Email not sent to ${params.toEmail}; this is a local preview. Configure RESEND_API_KEY or BREVO_API_KEY and a verified EMAIL_FROM sender for live delivery.`,
    };
  }

  const sender = requireConfiguredSender(configuredFrom);

  // If EMAIL_FROM is a personal webmail (e.g. @gmail.com), prefer Brevo first since Resend forbids unverified webmail domains.
  const preferBrevoFirst =
    Boolean(brevoKey) && isFreeWebmailDomain(sender.email);

  const attempts: Array<() => Promise<EmailDispatchResult>> = [];
  if (preferBrevoFirst && brevoKey) {
    attempts.push(() =>
      sendViaBrevo({
        apiKey: brevoKey,
        from: sender.from,
        businessName: params.business.name,
        toEmail: params.toEmail,
        subject,
        html,
      })
    );
    if (resendKey) {
      attempts.push(() =>
        sendViaResend({
          apiKey: resendKey,
          from: sender.from,
          toEmail: params.toEmail,
          subject,
          html,
        })
      );
    }
  } else {
    if (resendKey) {
      attempts.push(() =>
        sendViaResend({
          apiKey: resendKey,
          from: sender.from,
          toEmail: params.toEmail,
          subject,
          html,
        })
      );
    }
    if (brevoKey) {
      attempts.push(() =>
        sendViaBrevo({
          apiKey: brevoKey,
          from: sender.from,
          businessName: params.business.name,
          toEmail: params.toEmail,
          subject,
          html,
        })
      );
    }
  }

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      return await attempt();
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  throw new Error(errors.join(" | "));
}

async function dispatchHtmlEmail(params: {
  toEmail: string;
  subject: string;
  html: string;
  businessName: string;
}): Promise<EmailDispatchResult> {
  const selectedProviderResult = await sendWithSelectedProvider(params);
  if (selectedProviderResult) return selectedProviderResult;

  const configuredFrom = process.env.EMAIL_FROM?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const brevoKey = process.env.BREVO_API_KEY?.trim();

  if (!resendKey && !brevoKey) {
    return {
      sent: false,
      provider: "local_preview",
      toEmail: params.toEmail,
      subject: params.subject,
      html: params.html,
      message: `Email not sent to ${params.toEmail}; this is a local preview. Configure an email provider API key and a verified EMAIL_FROM sender for live delivery.`,
    };
  }

  const sender = requireConfiguredSender(configuredFrom);
  const preferBrevoFirst =
    Boolean(brevoKey) && isFreeWebmailDomain(sender.email);

  const attempts: Array<() => Promise<EmailDispatchResult>> = [];
  if (preferBrevoFirst && brevoKey) {
    attempts.push(() =>
      sendViaBrevo({
        apiKey: brevoKey,
        from: sender.from,
        businessName: params.businessName,
        toEmail: params.toEmail,
        subject: params.subject,
        html: params.html,
      })
    );
  }
  if (resendKey) {
    attempts.push(() =>
      sendViaResend({
        apiKey: resendKey,
        from: sender.from,
        toEmail: params.toEmail,
        subject: params.subject,
        html: params.html,
      })
    );
  }
  if (!preferBrevoFirst && brevoKey) {
    attempts.push(() =>
      sendViaBrevo({
        apiKey: brevoKey,
        from: sender.from,
        businessName: params.businessName,
        toEmail: params.toEmail,
        subject: params.subject,
        html: params.html,
      })
    );
  }

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      return await attempt();
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(errors.join(" | "));
}

export async function sendOrderMilestoneEmail(params: {
  toEmail: string;
  order: DeliveryOrder;
  business: Business;
  branch?: StoreBranch;
  productsCatalog?: Product[];
}): Promise<EmailDispatchResult> {
  if (params.order.status === "delivered") {
    const finalInvoice = deliveryOrderToInvoiceSale(
      params.order,
      params.business,
      params.productsCatalog ?? [],
      params.branch
    );
    return sendInvoiceEmail({
      toEmail: params.toEmail,
      sale: finalInvoice,
      business: params.business,
      branch: params.branch,
    });
  }

  const milestone = describeOrderMilestone(params.order);
  const subject = `${milestone.title} — ${params.business.name}`;
  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F4F7F4;font-family:Arial,Helvetica,sans-serif;color:#202820;">
    <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#168447;color:#ffffff;padding:18px 24px;">
        <div style="font-size:17px;font-weight:700;">${params.business.name}</div>
        ${params.branch ? `<div style="font-size:12px;margin-top:2px;">Branch: ${params.branch.name}</div>` : ""}
      </div>
      <div style="padding:20px 24px;">
        <div style="display:inline-block;padding:4px 10px;border-radius:9999px;background:#F59E0B;color:#202820;font-size:11px;font-weight:700;text-transform:uppercase;">
          ${params.order.status.replace(/_/g, " ")}
        </div>
        <h2 style="margin:12px 0 8px;font-size:18px;color:#202820;">${milestone.title}</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#334155;">${milestone.body}</p>
        <div style="background:#F4F7F4;border-radius:10px;padding:14px;font-size:13px;">
          <div><strong>Order:</strong> ${params.order.orderNumber}</div>
          <div><strong>Total Payable:</strong> ${formatINR(params.order.grandTotalPaise)} (${
            params.order.paymentCollected ? "Paid" : params.order.paymentMethod.replace(/_/g, " ").toUpperCase()
          })</div>
          ${
            params.order.status !== "cancelled"
              ? `<div style="margin-top:6px;"><strong>4-Digit Delivery OTP:</strong> <span style="font-family:monospace;font-size:16px;font-weight:700;color:#168447;">${params.order.deliveryOtp}</span></div>`
              : ""
          }
        </div>
      </div>
    </div>
  </body>
</html>`;

  return dispatchHtmlEmail({
    toEmail: params.toEmail,
    subject,
    html,
    businessName: params.business.name,
  });
}

function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendPasswordResetEmail(params: {
  toEmail: string;
  name: string;
  resetUrl: string;
}): Promise<EmailDispatchResult> {
  const subject = "Reset your KiranaPro password";
  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F4F7F4;font-family:Arial,Helvetica,sans-serif;color:#202820;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
      <h1 style="margin:0 0 12px;font-size:20px;">Password reset</h1>
      <p style="font-size:14px;line-height:1.5;">Hi ${escapeEmailHtml(params.name)}, use the button below to choose a new password. This link expires in 30 minutes and can only be used once.</p>
      <p style="margin:24px 0;">
        <a href="${escapeEmailHtml(params.resetUrl)}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#168447;color:#ffffff;text-decoration:none;font-weight:700;">Reset password</a>
      </p>
      <p style="font-size:12px;color:#64748b;">If you did not request this, you can ignore this email.</p>
    </div>
  </body>
</html>`;

  return dispatchHtmlEmail({
    toEmail: params.toEmail,
    subject,
    html,
    businessName: "KiranaPro",
  });
}
