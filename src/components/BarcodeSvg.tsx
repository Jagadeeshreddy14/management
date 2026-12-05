"use client";

import { generateBarcodeBars, getBarcodeTotalWidth } from "@/lib/barcode";

export function BarcodeSvg({
  code,
  height = 42,
  showText = true,
}: {
  code: string;
  height?: number;
  showText?: boolean;
}) {
  const bars = generateBarcodeBars(code);
  const width = getBarcodeTotalWidth(bars);

  return (
    <div className="inline-flex flex-col items-center bg-white px-2 py-1">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="max-w-full"
        aria-label={`Barcode ${code}`}
      >
        {bars.map((b, idx) => (
          <rect key={idx} x={b.x} y={0} width={b.w} height={height} fill="#0f172a" />
        ))}
      </svg>
      {showText && (
        <span className="mt-0.5 font-mono text-[10px] tracking-widest text-slate-700">
          {code}
        </span>
      )}
    </div>
  );
}
