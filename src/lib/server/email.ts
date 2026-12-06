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

function escapeEmailHtml(value: string | number | undefined | null): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderEmailShell(params: {
  preheader: string;
  content: string;
  businessName: string;
  footerText: string;
}): string {
  const businessName = escapeEmailHtml(params.businessName);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${businessName}</title>
  </head>
  <body style="margin:0;padding:0;background:#f1f5f2;font-family:Arial,Helvetica,sans-serif;color:#17251c;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeEmailHtml(params.preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f5f2;border-collapse:collapse;">
      <tr>
        <td align="center" style="padding:28px 12px;">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;">
            <tr>
              <td style="padding:22px 26px;background:#104b32;border-radius:16px 16px 0 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td width="46" valign="middle">
                      <div style="width:36px;height:36px;line-height:36px;border-radius:11px;background:#d7f4df;color:#104b32;text-align:center;font-size:20px;font-weight:800;">K</div>
                    </td>
                    <td valign="middle">
                      <div style="color:#ffffff;font-size:17px;font-weight:800;letter-spacing:0.2px;">KiranaPro</div>
                      <div style="margin-top:3px;color:#c5e6d1;font-size:10px;letter-spacing:1.2px;">GROCERY, MADE SIMPLE</div>
                    </td>
                    <td align="right" valign="middle" style="color:#d8f3e1;font-size:11px;">${businessName}</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:26px;background:#ffffff;border-right:1px solid #e1e9e3;border-left:1px solid #e1e9e3;">
                ${params.content}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 24px;background:#f8faf8;border:1px solid #e1e9e3;border-top:0;border-radius:0 0 16px 16px;text-align:center;">
                <div style="color:#526257;font-size:12px;line-height:1.6;">${escapeEmailHtml(params.footerText)}</div>
                <div style="margin-top:7px;color:#8a978e;font-size:10px;">Sent with care via KiranaPro</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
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
        <td style="padding:13px 10px;border-bottom:1px solid #e8eee9;">
          <div style="font-weight:700;color:#17251c;">${escapeEmailHtml(item.productName)}</div>
          <div style="margin-top:4px;font-size:11px;color:#718078;">HSN ${escapeEmailHtml(item.hsnCode)} &middot; GST ${escapeEmailHtml(item.gstRatePercent)}%</div>
        </td>
        <td style="padding:13px 8px;border-bottom:1px solid #e8eee9;text-align:right;white-space:nowrap;">${escapeEmailHtml(item.quantity)} ${escapeEmailHtml(item.unit)}</td>
        <td style="padding:13px 8px;border-bottom:1px solid #e8eee9;text-align:right;white-space:nowrap;color:#526257;">${escapeEmailHtml(formatINR(item.unitPricePaise))}</td>
        <td style="padding:13px 10px;border-bottom:1px solid #e8eee9;text-align:right;white-space:nowrap;font-weight:700;">${escapeEmailHtml(formatINR(item.lineTotalPaise))}</td>
      </tr>`
    )
    .join("");
  const documentType = business.gstin ? "Tax Invoice" : "Bill of Supply";
  const discountTotal = sale.itemDiscountPaise + sale.billDiscountPaise;
  const storeAddress = branch?.address || business.address;
  const storePhone = branch?.phone || business.phone;
  const content = `
    <div style="padding:18px 20px;background:#f2f8f3;border:1px solid #e0eee2;border-radius:12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td valign="top">
            <div style="color:#168447;font-size:10px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;">${documentType}</div>
            <div style="margin-top:6px;color:#17251c;font-size:21px;font-weight:800;">Thank you for your order</div>
            <div style="margin-top:6px;color:#64746a;font-size:12px;">Invoice ${escapeEmailHtml(sale.invoiceNumber)}</div>
          </td>
          <td align="right" valign="top" style="padding-left:12px;">
            <div style="color:#64746a;font-size:10px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;">Total</div>
            <div style="margin-top:6px;color:#104b32;font-size:19px;font-weight:800;white-space:nowrap;">${escapeEmailHtml(formatINR(sale.grandTotalPaise))}</div>
          </td>
        </tr>
      </table>
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 20px;">
      <tr>
        <td valign="top" style="padding:0 12px 0 0;">
          <div style="color:#8a978e;font-size:10px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;">Billed to</div>
          <div style="margin-top:5px;color:#17251c;font-size:13px;font-weight:700;">${escapeEmailHtml(sale.customerName || "Valued Customer")}</div>
          ${sale.customerPhone ? `<div style="margin-top:3px;color:#64746a;font-size:12px;">${escapeEmailHtml(sale.customerPhone)}</div>` : ""}
        </td>
        <td valign="top" style="padding-left:12px;">
          <div style="color:#8a978e;font-size:10px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;">Order details</div>
          <div style="margin-top:5px;color:#17251c;font-size:13px;font-weight:700;">${escapeEmailHtml(new Date(sale.createdAt).toLocaleString("en-IN"))}</div>
          ${branch ? `<div style="margin-top:3px;color:#64746a;font-size:12px;">${escapeEmailHtml(branch.name)}</div>` : ""}
        </td>
      </tr>
    </table>

    <div style="margin:0 0 9px;color:#17251c;font-size:14px;font-weight:800;">Your items</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e4ebe5;border-radius:10px;border-collapse:separate;border-spacing:0;font-size:12px;">
      <thead>
        <tr style="background:#f7faf7;color:#718078;font-size:10px;letter-spacing:0.6px;text-transform:uppercase;">
          <th align="left" style="padding:11px 10px;">Item</th>
          <th align="right" style="padding:11px 8px;">Qty</th>
          <th align="right" style="padding:11px 8px;">Rate</th>
          <th align="right" style="padding:11px 10px;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">
      <tr>
        <td style="padding:5px 0;color:#64746a;font-size:12px;">Subtotal</td>
        <td align="right" style="padding:5px 0;color:#17251c;font-size:12px;">${escapeEmailHtml(formatINR(sale.subtotalPaise))}</td>
      </tr>
      ${
        discountTotal > 0
          ? `<tr><td style="padding:5px 0;color:#168447;font-size:12px;">Discounts</td><td align="right" style="padding:5px 0;color:#168447;font-size:12px;font-weight:700;">-${escapeEmailHtml(formatINR(discountTotal))}</td></tr>`
          : ""
      }
      <tr>
        <td style="padding:5px 0;color:#64746a;font-size:12px;">Taxable value</td>
        <td align="right" style="padding:5px 0;color:#17251c;font-size:12px;">${escapeEmailHtml(formatINR(sale.taxableTotalPaise))}</td>
      </tr>
      <tr>
        <td style="padding:5px 0;color:#64746a;font-size:12px;">${sale.igstTotalPaise > 0 ? "IGST" : "CGST + SGST"}</td>
        <td align="right" style="padding:5px 0;color:#17251c;font-size:12px;">${escapeEmailHtml(formatINR(sale.totalTaxPaise))}</td>
      </tr>
      ${
        sale.notes
          ? `<tr><td colspan="2" style="padding:7px 0;color:#64746a;font-size:12px;">${escapeEmailHtml(sale.notes).replace(/\r?\n/g, "<br>")}</td></tr>`
          : ""
      }
      <tr>
        <td style="padding:13px 0 0;border-top:1px solid #dfe8e1;color:#17251c;font-size:14px;font-weight:800;">Total payable</td>
        <td align="right" style="padding:13px 0 0;border-top:1px solid #dfe8e1;color:#104b32;font-size:16px;font-weight:800;">${escapeEmailHtml(formatINR(sale.grandTotalPaise))}</td>
      </tr>
    </table>

    <div style="margin-top:22px;padding-top:14px;border-top:1px solid #edf1ed;color:#758179;font-size:11px;line-height:1.6;">
      ${escapeEmailHtml(storeAddress)}${storePhone ? ` &middot; ${escapeEmailHtml(storePhone)}` : ""}
      ${business.gstin ? `<br>GSTIN: ${escapeEmailHtml(business.gstin)}` : ""}
    </div>`;

  return renderEmailShell({
    preheader: `${documentType} ${sale.invoiceNumber} — ${formatINR(sale.grandTotalPaise)}`,
    content,
    businessName: business.name,
    footerText: business.receiptFooter || `Thank you for shopping with ${business.name}.`,
  });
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
  const status = params.order.status.replace(/_/g, " ");
  const content = `
    <div style="padding:22px;background:#f2f8f3;border:1px solid #e0eee2;border-radius:12px;text-align:center;">
      <div style="display:inline-block;padding:6px 11px;background:#d7f4df;border-radius:999px;color:#14532d;font-size:10px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;">${escapeEmailHtml(status)}</div>
      <h1 style="margin:13px 0 7px;color:#17251c;font-size:22px;line-height:1.3;">${escapeEmailHtml(milestone.title)}</h1>
      <p style="margin:0;color:#526257;font-size:14px;line-height:1.6;">${escapeEmailHtml(milestone.body)}</p>
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;border:1px solid #e4ebe5;border-radius:10px;border-collapse:separate;border-spacing:0;">
      <tr>
        <td style="padding:13px 15px;border-bottom:1px solid #e8eee9;color:#718078;font-size:12px;">Order number</td>
        <td align="right" style="padding:13px 15px;border-bottom:1px solid #e8eee9;color:#17251c;font-size:13px;font-weight:700;">${escapeEmailHtml(params.order.orderNumber)}</td>
      </tr>
      <tr>
        <td style="padding:13px 15px;color:#718078;font-size:12px;">Total ${params.order.paymentCollected ? "(paid)" : ""}</td>
        <td align="right" style="padding:13px 15px;color:#104b32;font-size:15px;font-weight:800;">${escapeEmailHtml(formatINR(params.order.grandTotalPaise))}</td>
      </tr>
    </table>
    ${
      params.order.status !== "cancelled"
        ? `<div style="margin-top:17px;padding:17px 18px;background:#104b32;border-radius:12px;text-align:center;">
            <div style="color:#c5e6d1;font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Your delivery verification code</div>
            <div style="margin-top:7px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:28px;font-weight:800;letter-spacing:7px;">${escapeEmailHtml(params.order.deliveryOtp)}</div>
            <div style="margin-top:7px;color:#d8f3e1;font-size:11px;">Share this code with your delivery partner when your order arrives.</div>
          </div>`
        : ""
    }
    ${
      params.branch
        ? `<div style="margin-top:18px;color:#758179;font-size:11px;line-height:1.6;">Prepared by ${escapeEmailHtml(params.branch.name)}${params.branch.address ? ` &middot; ${escapeEmailHtml(params.branch.address)}` : ""}</div>`
        : ""
    }`;
  const html = renderEmailShell({
    preheader: `${milestone.title} — order ${params.order.orderNumber}`,
    content,
    businessName: params.business.name,
    footerText: `Thank you for choosing ${params.business.name}.`,
  });

  return dispatchHtmlEmail({
    toEmail: params.toEmail,
    subject,
    html,
    businessName: params.business.name,
  });
}

export async function sendPasswordResetEmail(params: {
  toEmail: string;
  name: string;
  resetUrl: string;
}): Promise<EmailDispatchResult> {
  const subject = "Reset your KiranaPro password";
  const content = `
    <div style="width:44px;height:44px;line-height:44px;border-radius:14px;background:#e6f5e9;color:#168447;text-align:center;font-size:22px;font-weight:800;">&#128274;</div>
    <h1 style="margin:17px 0 8px;color:#17251c;font-size:23px;line-height:1.3;">Reset your password</h1>
    <p style="margin:0;color:#526257;font-size:14px;line-height:1.7;">Hi ${escapeEmailHtml(params.name)}, we received a request to reset your KiranaPro password. Use the secure button below to choose a new one.</p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 18px;">
      <tr>
        <td align="center" bgcolor="#168447" style="border-radius:9px;">
          <a href="${escapeEmailHtml(params.resetUrl)}" style="display:inline-block;padding:13px 21px;border:1px solid #168447;border-radius:9px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">Reset password</a>
        </td>
      </tr>
    </table>
    <div style="padding:13px 15px;background:#f7faf7;border-radius:9px;color:#64746a;font-size:12px;line-height:1.6;">This link expires in 30 minutes and can only be used once. If you did not request a reset, you can safely ignore this email.</div>
    <p style="margin:16px 0 0;color:#8a978e;font-size:11px;line-height:1.5;">If the button doesn’t work, copy and paste this address into your browser:<br><span style="word-break:break-all;color:#168447;">${escapeEmailHtml(params.resetUrl)}</span></p>`;
  const html = renderEmailShell({
    preheader: "Use the secure link to reset your KiranaPro password.",
    content,
    businessName: "KiranaPro",
    footerText: "This account security email was sent by KiranaPro.",
  });

  return dispatchHtmlEmail({
    toEmail: params.toEmail,
    subject,
    html,
    businessName: "KiranaPro",
  });
}
