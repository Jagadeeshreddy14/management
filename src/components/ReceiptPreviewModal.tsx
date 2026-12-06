"use client";

import { useState } from "react";
import { Printer, Share2, X, FileText, Mail, CheckCircle2, AlertCircle } from "lucide-react";
import type { Business, InvoicePaperSize, SaleRecord, StoreBranch } from "@/types/domain";
import { formatINR } from "@/lib/money";

interface ReceiptPreviewModalProps {
  sale: SaleRecord;
  business: Business;
  branch?: StoreBranch;
  invoiceType?: "sale" | "order";
  defaultEmail?: string;
  initialShowEmailForm?: boolean;
  onClose: () => void;
}

export function ReceiptPreviewModal({
  sale,
  business,
  branch,
  invoiceType = "sale",
  defaultEmail = "",
  initialShowEmailForm = false,
  onClose,
}: ReceiptPreviewModalProps) {
  const [paperSize, setPaperSize] = useState<InvoicePaperSize>(
    business.defaultPaperSize || "80mm"
  );
  const [showEmailForm, setShowEmailForm] = useState(initialShowEmailForm);
  const [emailInput, setEmailInput] = useState(defaultEmail);
  const [emailSending, setEmailSending] = useState(false);
  const [emailStatus, setEmailStatus] = useState<{
    ok: boolean;
    text: string;
    previewHtml?: string;
  } | null>(null);

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    setEmailSending(true);
    setEmailStatus(null);
    try {
      const payload =
        invoiceType === "order"
          ? { type: "order", orderId: sale.id, toEmail: emailInput.trim() }
          : { type: "sale", saleId: sale.id, toEmail: emailInput.trim() };
      const res = await fetch("/api/invoices/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setEmailStatus({ ok: false, text: data.error || "Failed to send invoice email." });
        return;
      }
      setEmailStatus({
        ok: data.sent === true,
        text: data.message || `Invoice sent to ${emailInput.trim()}`,
        previewHtml: data.provider === "local_preview" ? data.html : undefined,
      });
    } catch {
      setEmailStatus({ ok: false, text: "Network error while sending invoice email." });
    } finally {
      setEmailSending(false);
    }
  };

  const openEmailHtmlPreview = () => {
    if (!emailStatus?.previewHtml) return;
    const win = window.open("", "_blank", "noopener,noreferrer");
    if (win) {
      win.document.open();
      win.document.write(emailStatus.previewHtml);
      win.document.close();
    }
  };

  const shareOnWhatsApp = () => {
    const lines = [
      `*${business.name}*`,
      branch ? `Branch: ${branch.name}` : "",
      business.gstin ? `GSTIN: ${business.gstin}` : "",
      `Invoice: ${sale.invoiceNumber}`,
      `Date: ${new Date(sale.createdAt).toLocaleString("en-IN")}`,
      "----------------",
      ...sale.items.map(
        (it) =>
          `${it.productName} x ${it.quantity} = ${formatINR(it.lineTotalPaise)}`
      ),
      "----------------",
      `Taxable: ${formatINR(sale.taxableTotalPaise)}`,
      sale.igstTotalPaise > 0
        ? `IGST: ${formatINR(sale.igstTotalPaise)}`
        : `CGST+SGST: ${formatINR(sale.cgstTotalPaise + sale.sgstTotalPaise)}`,
      `*Total Payable: ${formatINR(sale.grandTotalPaise)}*`,
      sale.udhaarAmountPaise > 0
        ? `Udhaar Balance Added: ${formatINR(sale.udhaarAmountPaise)}`
        : "",
      business.receiptFooter,
    ]
      .filter(Boolean)
      .join("\n");

    const phone = sale.customerPhone ? `91${sale.customerPhone}` : "";
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(lines)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const widthClass =
    paperSize === "58mm"
      ? "max-w-[260px] receipt-58mm text-[11px]"
      : paperSize === "80mm"
      ? "max-w-[340px] receipt-80mm text-xs"
      : "max-w-3xl receipt-a4 text-sm";

  return (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-teal-700" />
            <span className="font-semibold text-slate-800">
              Invoice {sale.invoiceNumber}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {(["58mm", "80mm", "a4"] as InvoicePaperSize[]).map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setPaperSize(size)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    paperSize === size
                      ? "bg-teal-700 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {size.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowEmailForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Mail className="h-3.5 w-3.5 text-[#168447]" />
              Email Invoice
            </button>

            <button
              type="button"
              onClick={shareOnWhatsApp}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Share2 className="h-3.5 w-3.5" />
              WhatsApp
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200"
              aria-label="Close invoice preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Email Dispatch Bar */}
        {(showEmailForm || emailStatus) && (
          <div className="no-print border-b border-slate-200 bg-emerald-50/50 px-4 py-2.5">
            {showEmailForm && (
              <form onSubmit={handleSendEmail} className="flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="customer@example.com"
                  className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-[#168447] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={emailSending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#168447] px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {emailSending ? "Sending..." : "Send Email"}
                </button>
              </form>
            )}
            {emailStatus && (
              <div
                className={`mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium ${
                  emailStatus.ok ? "text-emerald-800" : "text-rose-700"
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {emailStatus.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {emailStatus.text}
                </span>
                {emailStatus.previewHtml && (
                  <button
                    type="button"
                    onClick={openEmailHtmlPreview}
                    className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                  >
                    Preview Email HTML
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Printable invoice body */}
        <div className="overflow-y-auto bg-slate-100 p-4 sm:p-6">
          <div
            className={`print-only-container mx-auto rounded-lg border border-slate-200 bg-white p-4 font-mono text-slate-900 shadow-sm ${widthClass}`}
          >
            <div className="border-b border-dashed border-slate-300 pb-3 text-center">
              <div className="text-base font-bold uppercase tracking-wide">
                {business.name}
              </div>
              {branch && <div className="font-semibold">{branch.name}</div>}
              <div className="mt-0.5 text-slate-600">
                {branch?.address || business.address}
              </div>
              <div className="text-slate-600">
                Ph: {branch?.phone || business.phone}
                {business.gstin ? ` | GSTIN: ${business.gstin}` : ""}
              </div>
              <div className="mt-1 inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase">
                {business.gstin ? "Tax Invoice" : "Bill of Supply"}
              </div>
            </div>

            <div className="my-2 grid grid-cols-2 gap-1 border-b border-dashed border-slate-300 pb-2">
              <div>
                <div>
                  <span className="text-slate-500">Bill No:</span>{" "}
                  <strong>{sale.invoiceNumber}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Cashier:</span> {sale.cashierName}
                </div>
              </div>
              <div className="text-right">
                <div>{new Date(sale.createdAt).toLocaleDateString("en-IN")}</div>
                <div>
                  {new Date(sale.createdAt).toLocaleTimeString("en-IN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </div>
              </div>
              {(sale.customerName || sale.customerPhone) && (
                <div className="col-span-2 mt-1 text-slate-700">
                  Customer: <strong>{sale.customerName || "Walk-in"}</strong>
                  {sale.customerPhone ? ` (${sale.customerPhone})` : ""}
                </div>
              )}
            </div>

            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-slate-300 text-left text-[11px] uppercase text-slate-600">
                  <th className="py-1">Item / HSN</th>
                  <th className="py-1 text-right">Qty</th>
                  <th className="py-1 text-right">Rate</th>
                  <th className="py-1 text-right">Amt</th>
                </tr>
              </thead>
              <tbody>
                {sale.items.map((item) => (
                  <tr key={item.id} className="border-b border-dotted border-slate-200">
                    <td className="py-1.5 pr-1">
                      <div className="font-semibold leading-tight">{item.productName}</div>
                      <div className="text-[10px] text-slate-500">
                        HSN {item.hsnCode} · GST {item.gstRatePercent}% · MRP{" "}
                        {formatINR(item.mrpPaise)}
                      </div>
                    </td>
                    <td className="py-1.5 text-right align-top">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-1.5 text-right align-top">
                      {(item.unitPricePaise / 100).toFixed(2)}
                    </td>
                    <td className="py-1.5 text-right align-top font-semibold">
                      {(item.lineTotalPaise / 100).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-2 space-y-1 border-b border-dashed border-slate-300 pb-2">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatINR(sale.subtotalPaise)}</span>
              </div>
              {sale.itemDiscountPaise + sale.billDiscountPaise > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Total Savings / Discount</span>
                  <span>
                    -{formatINR(sale.itemDiscountPaise + sale.billDiscountPaise)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Taxable Value</span>
                <span>{formatINR(sale.taxableTotalPaise)}</span>
              </div>
              {sale.igstTotalPaise > 0 ? (
                <div className="flex justify-between text-slate-600">
                  <span>IGST</span>
                  <span>{formatINR(sale.igstTotalPaise)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>CGST</span>
                    <span>{formatINR(sale.cgstTotalPaise)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>SGST</span>
                    <span>{formatINR(sale.sgstTotalPaise)}</span>
                  </div>
                </>
              )}
              {sale.roundOffPaise !== 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Round Off</span>
                  <span>{(sale.roundOffPaise / 100).toFixed(2)}</span>
                </div>
              )}
              {sale.notes && (
                <div className="flex justify-between gap-2 text-[11px] text-slate-600">
                  <span>Charges / Notes</span>
                  <span className="text-right">{sale.notes}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-bold">
                <span>GRAND TOTAL</span>
                <span>{formatINR(sale.grandTotalPaise)}</span>
              </div>
            </div>

            <div className="mt-2 space-y-0.5 border-b border-dashed border-slate-300 pb-2">
              <div className="text-[11px] font-semibold uppercase text-slate-500">
                Payment Details
              </div>
              {sale.payments.map((p) => (
                <div key={p.id} className="flex justify-between">
                  <span className="uppercase">
                    {p.method.replace("_", " ")}
                    {p.reference ? ` (${p.reference})` : ""}
                  </span>
                  <span>{formatINR(p.amountPaise)}</span>
                </div>
              ))}
              {sale.udhaarAmountPaise > 0 && (
                <div className="flex justify-between font-semibold text-amber-700">
                  <span>Udhaar Added</span>
                  <span>{formatINR(sale.udhaarAmountPaise)}</span>
                </div>
              )}
            </div>

            <div className="mt-3 text-center text-[11px] text-slate-600">
              <p>{business.receiptFooter}</p>
              {business.upiId && (
                <p className="mt-1 font-semibold">UPI ID: {business.upiId}</p>
              )}
              <p className="mt-1 text-[10px] text-slate-400">
                Powered by KiranaPro ERP & POS
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
