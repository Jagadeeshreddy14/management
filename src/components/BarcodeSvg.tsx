"use client";

import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";

export function BarcodeSvg({
  code,
  height = 42,
  showText = true,
}: {
  code: string;
  height?: number;
  showText?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!svgRef.current) return;
    JsBarcode(svgRef.current, code, {
      format: "CODE128",
      width: 2,
      height,
      displayValue: false,
      margin: 4,
      lineColor: "#0f172a",
      background: "#ffffff",
    });
  }, [code, height]);

  return (
    <div className="inline-flex flex-col items-center bg-white px-2 py-1">
      <svg
        ref={svgRef}
        className="max-w-full"
        role="img"
        aria-label={`Barcode ${code}`}
      />
      {showText && (
        <span className="mt-0.5 font-mono text-[10px] tracking-widest text-slate-700">
          {code}
        </span>
      )}
    </div>
  );
}
