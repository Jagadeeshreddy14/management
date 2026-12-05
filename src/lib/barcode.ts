/**
 * Deterministic Code-128-style visual SVG barcode generator for product labels.
 * Encodes each character into reproducible bar widths so thermal/label printers
 * render crisp vector barcodes without canvas dependencies.
 */
export function generateBarcodeBars(code: string): Array<{ x: number; w: number }> {
  const safe = code || "000000000000";
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 4;

  // Start guard
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 1 });
  cursor += 3;

  for (let i = 0; i < safe.length; i++) {
    const ch = safe.charCodeAt(i);
    const pattern = [
      ((ch >> 0) & 1) + 1,
      ((ch >> 1) & 1) + 1,
      ((ch >> 2) & 1) + 1,
      ((ch >> 3) & 1) + 1,
    ];
    for (let j = 0; j < pattern.length; j++) {
      const width = pattern[j];
      if (j % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width + 1;
    }
  }

  // Stop guard
  bars.push({ x: cursor, w: 2 });
  cursor += 3;
  bars.push({ x: cursor, w: 2 });

  return bars;
}

export function getBarcodeTotalWidth(bars: Array<{ x: number; w: number }>): number {
  if (bars.length === 0) return 120;
  const last = bars[bars.length - 1];
  return last.x + last.w + 4;
}
