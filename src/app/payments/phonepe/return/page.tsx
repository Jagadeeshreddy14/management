"use client";

import { useEffect, useState } from "react";

export default function PhonePeReturnPage() {
  const [message, setMessage] = useState("Verifying your PhonePe payment…");

  useEffect(() => {
    const merchantOrderId =
      new URLSearchParams(window.location.search).get("merchantOrderId") || "";
    let active = true;

    const verifyPayment = async () => {
      let result: Record<string, unknown>;
      let verified = false;
      let error = "PhonePe could not confirm this payment.";

      try {
        if (!merchantOrderId) throw new Error("Payment reference is missing.");
        const response = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ provider: "phonepe", merchantOrderId }),
        });
        result = await response.json();
        if (!response.ok) throw new Error(String(result.error || error));
        verified = true;
      } catch (verificationError) {
        result = {};
        error =
          verificationError instanceof Error ? verificationError.message : error;
      }

      if (!active) return;
      const opener = window.opener;
      if (opener && !opener.closed) {
        opener.postMessage(
          {
            type: "phonepe-payment-result",
            merchantOrderId,
            verified,
            payment: result,
            error,
          },
          window.location.origin
        );
        window.close();
        return;
      }

      setMessage(
        verified
          ? "Payment confirmed. Return to the shop to finish placing your order."
          : error
      );
    };

    void verifyPayment();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f4f7f4] p-5">
      <div className="max-w-sm text-center">
        <h1 className="text-lg font-bold text-[#202820]">PhonePe payment</h1>
        <p className="mt-2 text-sm text-slate-600">{message}</p>
      </div>
    </main>
  );
}