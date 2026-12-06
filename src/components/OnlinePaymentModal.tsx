"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, X, CheckCircle2, CreditCard, QrCode } from "lucide-react";
import { formatINR } from "@/lib/money";
import { UpiQrSvg } from "@/components/UpiQrSvg";

export interface PaymentOrderSession {
  purpose?: "order" | "subscription";
  mode: "razorpay" | "phonepe" | "upi_qr";
  keyId?: string;
  razorpayOrderId?: string;
  phonepeMerchantOrderId?: string;
  phonepeRedirectUrl?: string;
  amountPaise: number;
  currency: string;
  reference: string;
  upiId: string;
  upiUri: string;
  businessName: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
}

export interface VerifiedOnlinePayment {
  provider: "razorpay" | "phonepe" | "upi_qr";
  paymentOrderId?: string;
  transactionId: string;
  proofToken: string;
}

interface OnlinePaymentModalProps {
  session: PaymentOrderSession;
  onSuccess: (verified: VerifiedOnlinePayment) => void;
  onClose: () => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

export function OnlinePaymentModal({
  session,
  onSuccess,
  onClose,
}: OnlinePaymentModalProps) {
  const [tab, setTab] = useState<"razorpay" | "phonepe" | "upi_qr">(session.mode);
  const [utrInput, setUtrInput] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const handlePhonePeReturn = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.data?.type !== "phonepe-payment-result" ||
        event.data?.merchantOrderId !== session.phonepeMerchantOrderId
      ) {
        return;
      }

      if (event.data.verified && event.data.payment?.proofToken) {
        onSuccess({
          provider: "phonepe",
          paymentOrderId: event.data.payment.paymentOrderId,
          transactionId: event.data.payment.transactionId,
          proofToken: event.data.payment.proofToken,
        });
      } else {
        setErrorMsg(event.data.error || "PhonePe could not confirm this payment.");
      }
    };

    window.addEventListener("message", handlePhonePeReturn);
    return () => window.removeEventListener("message", handlePhonePeReturn);
  }, [onSuccess, session.phonepeMerchantOrderId]);

  const launchPhonePe = () => {
    setErrorMsg("");
    if (!session.phonepeRedirectUrl || !session.phonepeMerchantOrderId) {
      setErrorMsg("PhonePe checkout is unavailable. Use the Dynamic UPI QR tab.");
      return;
    }
    const checkoutWindow = window.open(
      session.phonepeRedirectUrl,
      "phonepe-checkout",
      "popup,width=520,height=740"
    );
    if (!checkoutWindow) {
      setErrorMsg("Allow pop-ups to continue to PhonePe checkout.");
    }
  };

  const launchRazorpay = async () => {
    setErrorMsg("");
    if (!session.keyId || !session.razorpayOrderId) {
      setErrorMsg("Razorpay keys unavailable; please complete payment via UPI QR.");
      setTab("upi_qr");
      return;
    }

    if (!window.Razorpay) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Could not load Razorpay script"));
        document.body.appendChild(script);
      }).catch(() => {
        setErrorMsg("Could not load Razorpay checkout. Use Dynamic UPI QR tab.");
      });
    }

    if (!window.Razorpay) return;

    const rzp = new window.Razorpay({
      key: session.keyId,
      amount: session.amountPaise,
      currency: session.currency,
      name: session.businessName,
      description: `Order Ref ${session.reference}`,
      order_id: session.razorpayOrderId,
      prefill: {
        name: session.customerName,
        email: session.customerEmail,
        contact: session.customerPhone,
      },
      theme: { color: "#168447" },
      handler: async (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => {
        setVerifying(true);
        try {
          const res = await fetch("/api/payments/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider: "razorpay",
              amountPaise: session.amountPaise,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            setErrorMsg(data.error || "Payment signature verification failed.");
            return;
          }
          onSuccess({
            provider: "razorpay",
            paymentOrderId: data.paymentOrderId,
            transactionId: data.transactionId,
            proofToken: data.proofToken,
          });
        } finally {
          setVerifying(false);
        }
      },
    });
    rzp.open();
  };

  const verifyUpiUtr = async (txnIdValue: string) => {
    setVerifying(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "upi_qr",
          amountPaise: session.amountPaise,
          reference: session.reference,
          transactionId: txnIdValue,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Invalid UPI transaction reference.");
        return;
      }
      onSuccess({
        provider: "upi_qr",
        paymentOrderId: data.paymentOrderId,
        transactionId: data.transactionId,
        proofToken: data.proofToken,
      });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1650] flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs">
      <div className="kp-modal-enter flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-[16px] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#168447]" />
            <div>
              <h3 className="text-sm font-extrabold text-[#202820]">
                Pay Online · {formatINR(session.amountPaise)}
              </h3>
              <p className="text-[11px] text-slate-500">Ref: {session.reference}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 space-y-3 text-xs">
          {(session.mode === "razorpay" || session.mode === "phonepe") && (
            <div className="grid grid-cols-2 gap-2 rounded-[10px] bg-[#F4F7F4] p-1">
              {session.mode === "razorpay" ? (
                <button
                  type="button"
                  onClick={() => setTab("razorpay")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] py-2 font-bold ${
                    tab === "razorpay" ? "bg-[#168447] text-white" : "text-[#202820]"
                  }`}
                >
                  <CreditCard className="h-3.5 w-3.5" /> Razorpay
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setTab("phonepe")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] py-2 font-bold ${
                    tab === "phonepe" ? "bg-[#168447] text-white" : "text-[#202820]"
                  }`}
                >
                  <CreditCard className="h-3.5 w-3.5" /> PhonePe
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab("upi_qr")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] py-2 font-bold ${
                  tab === "upi_qr" ? "bg-[#168447] text-white" : "text-[#202820]"
                }`}
              >
                <QrCode className="h-3.5 w-3.5" /> Dynamic UPI QR
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {tab === "razorpay" && session.mode === "razorpay" ? (
            <div className="space-y-3 rounded-[12px] border border-slate-200 bg-[#F4F7F4] p-4 text-center">
              <p className="text-xs text-[#202820]/80">
                Complete secure payment via Cards, UPI, Wallets, or NetBanking powered by Razorpay.
              </p>
              <button
                type="button"
                disabled={verifying}
                onClick={launchRazorpay}
                className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-[#168447] py-3 text-sm font-bold text-white hover:bg-[#126b39] disabled:opacity-50"
              >
                <CreditCard className="h-4 w-4" />
                {verifying
                  ? "Verifying Payment…"
                  : `Pay ${formatINR(session.amountPaise)} with Razorpay`}
              </button>
            </div>
          ) : tab === "phonepe" && session.mode === "phonepe" ? (
            <div className="space-y-3 rounded-[12px] border border-slate-200 bg-[#F4F7F4] p-4 text-center">
              <p className="text-xs text-[#202820]/80">
                Complete your secure payment through PhonePe.
              </p>
              <button
                type="button"
                disabled={verifying}
                onClick={launchPhonePe}
                className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-[#5f259f] py-3 text-sm font-bold text-white hover:bg-[#4d1d82] disabled:opacity-50"
              >
                <CreditCard className="h-4 w-4" />
                Pay {formatINR(session.amountPaise)} with PhonePe
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <UpiQrSvg
                upiUri={session.upiUri}
                upiId={session.upiId}
                amountPaise={session.amountPaise}
                businessName={session.businessName}
              />

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  verifyUpiUtr(utrInput);
                }}
                className="space-y-2 rounded-[12px] border border-slate-200 bg-[#F4F7F4] p-3"
              >
                <label className="block text-[11px] font-bold text-[#202820]">
                  Enter UPI Transaction ID / 12-Digit UTR after paying
                </label>
                <input
                  required
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value.toUpperCase())}
                  placeholder="e.g. 432198765432 or UPI..."
                  className="w-full rounded-[10px] border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase"
                />
                <button
                  type="submit"
                  disabled={verifying || utrInput.trim().length < 6}
                  className="flex w-full items-center justify-center gap-1.5 rounded-[10px] bg-[#168447] py-2.5 text-xs font-bold text-white hover:bg-[#126b39] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {verifying ? "Verifying & Placing Order…" : "Verify Payment & Place Order"}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
