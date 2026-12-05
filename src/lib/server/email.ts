import { formatINR } from "@/lib/money";
import { describeOrderMilestone } from "@/lib/notifications";
import { deliveryOrderToInvoiceSale } from "@/lib/invoice";
import type { Business, DeliveryOrder, Product, SaleRecord, StoreBranch } from "@/types/domain";

export interface EmailDispatchResult {
  sent: boolean;
  provider: "resend" | "brevo" | "local_preview";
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

async function sendViaResend(params: {
  apiKey: string;
  from: string;
  businessName: string;
  toEmail: string;
  subject: string;
  html: string;
}): Promise<EmailDispatchResult> {
  const postResend = (fromHeader: string) =>
    fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [params.toEmail],
        subject: params.subject,
        html: params.html,
      }),
    });

  const initialAddr = extractEmailAddress(params.from);
  const initialFrom = isFreeWebmailDomain(initialAddr)
    ? `${params.businessName} <onboarding@resend.dev>`
    : params.from;

  let res = await postResend(initialFrom);
  if (!res.ok) {
    const errText = await res.text();
    const isDomainNotVerified =
      res.status === 403 && /domain is not verified/i.test(errText);
    if (isDomainNotVerified && !initialFrom.includes("onboarding@resend.dev")) {
      res = await postResend(`${params.businessName} <onboarding@resend.dev>`);
      if (res.ok) {
        return {
          sent: true,
          provider: "resend",
          toEmail: params.toEmail,
          subject: params.subject,
          html: params.html,
          message: `Invoice emailed to ${params.toEmail} via Resend (sandbox sender onboarding@resend.dev).`,
        };
      }
      const retryErr = await res.text();
      throw new Error(`Resend API error: ${retryErr}`);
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
  const configuredFrom = process.env.EMAIL_FROM?.trim();
  const configuredFromAddr = configuredFrom ? extractEmailAddress(configuredFrom) : "";

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const brevoKey = process.env.BREVO_API_KEY?.trim();

  if (!resendKey && !brevoKey) {
    return {
      sent: true,
      provider: "local_preview",
      toEmail: params.toEmail,
      subject,
      html,
      message: `Invoice email prepared for ${params.toEmail} (add RESEND_API_KEY or BREVO_API_KEY in .env for live email delivery).`,
    };
  }

  // If EMAIL_FROM is a personal webmail (e.g. @gmail.com), prefer Brevo first since Resend forbids unverified webmail domains.
  const preferBrevoFirst =
    Boolean(brevoKey) && Boolean(configuredFromAddr) && isFreeWebmailDomain(configuredFromAddr);

  const attempts: Array<() => Promise<EmailDispatchResult>> = [];
  if (preferBrevoFirst && brevoKey) {
    attempts.push(() =>
      sendViaBrevo({
        apiKey: brevoKey,
        from: configuredFrom || `${params.business.name} <billing@pavantraders.in>`,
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
          from: configuredFrom || `${params.business.name} <onboarding@resend.dev>`,
          businessName: params.business.name,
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
          from: configuredFrom || `${params.business.name} <onboarding@resend.dev>`,
          businessName: params.business.name,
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
          from: configuredFrom || `${params.business.name} <billing@pavantraders.in>`,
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
  const configuredFrom = process.env.EMAIL_FROM?.trim();
  const configuredFromAddr = configuredFrom ? extractEmailAddress(configuredFrom) : "";
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const brevoKey = process.env.BREVO_API_KEY?.trim();

  if (!resendKey && !brevoKey) {
    return {
      sent: true,
      provider: "local_preview",
      toEmail: params.toEmail,
      subject: params.subject,
      html: params.html,
      message: `Notification email prepared for ${params.toEmail} (local preview).`,
    };
  }

  const preferBrevoFirst =
    Boolean(brevoKey) && Boolean(configuredFromAddr) && isFreeWebmailDomain(configuredFromAddr);

  const attempts: Array<() => Promise<EmailDispatchResult>> = [];
  if (preferBrevoFirst && brevoKey) {
    attempts.push(() =>
      sendViaBrevo({
        apiKey: brevoKey,
        from: configuredFrom || `${params.businessName} <billing@pavantraders.in>`,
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
        from: configuredFrom || `${params.businessName} <onboarding@resend.dev>`,
        businessName: params.businessName,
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
        from: configuredFrom || `${params.businessName} <billing@pavantraders.in>`,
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
