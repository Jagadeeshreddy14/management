"use client";

import { useMemo } from "react";
import { Smartphone } from "lucide-react";
import { generateQrMatrix } from "@/lib/qr";
import { formatINR } from "@/lib/money";

interface UpiQrSvgProps {
  upiUri: string;
  upiId: string;
  amountPaise: number;
  businessName?: string;
}

export function UpiQrSvg({
  upiUri,
  upiId,
  amountPaise,
  businessName = "Pavan Traders",
}: UpiQrSvgProps) {
  const matrix = useMemo(() => {
    try {
      return generateQrMatrix(upiUri);
    } catch {
      return null;
    }
  }, [upiUri]);

  if (!matrix) {
    return (
      <div className="rounded-xl border border-slate-200 bg-[#F4F7F4] p-4 text-center text-xs text-slate-600">
        Pay directly to UPI ID <strong>{upiId}</strong> ({formatINR(amountPaise)})
      </div>
    );
  }

  const size = matrix.length;
  const quiet = 2;
  const total = size + quiet * 2;

  return (
    <div className="flex flex-col items-center rounded-[12px] border border-slate-200 bg-white p-4 text-center">
      <div className="text-xs font-extrabold text-[#202820]">{businessName}</div>
      <div className="text-[11px] font-semibold text-[#168447]">
        Scan &amp; Pay {formatINR(amountPaise)}
      </div>

      <div className="my-3 rounded-xl border border-slate-200 bg-white p-2 shadow-xs">
        <svg
          width="176"
          height="176"
          viewBox={`0 0 ${total} ${total}`}
          role="img"
          aria-label={`UPI Payment QR Code for ${formatINR(amountPaise)}`}
          className="h-44 w-44"
        >
          <rect width={total} height={total} fill="#ffffff" />
          {matrix.map((row, r) =>
            row.map((cell, c) =>
              cell ? (
                <rect
                  key={`${r}-${c}`}
                  x={c + quiet}
                  y={r + quiet}
                  width={1}
                  height={1}
                  fill="#111827"
                />
              ) : null
            )
          )}
        </svg>
      </div>

      <div className="rounded-lg bg-[#F4F7F4] px-3 py-1 font-mono text-[11px] font-bold text-[#202820]">
        UPI ID: {upiId}
      </div>
      <a
        href={upiUri}
        className="mt-2.5 inline-flex items-center gap-1.5 rounded-[10px] border border-[#168447] px-3.5 py-1.5 text-xs font-bold text-[#168447] hover:bg-[#168447] hover:text-white"
      >
        <Smartphone className="h-3.5 w-3.5" /> Open UPI App (GPay / PhonePe)
      </a>
    </div>
  );
}
