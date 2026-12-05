import type { Product, ProductUnit } from "@/types/domain";
import { rupeesToPaise } from "@/lib/money";

export async function exportProductsToExcel(
  products: Array<Product & { stockQuantity?: number }>
): Promise<void> {
  const XLSX = await import("xlsx");
  const rows = products.map((p) => ({
    Name: p.name,
    SKU: p.sku,
    Barcode: p.barcode,
    Category: p.categoryName,
    Brand: p.brand,
    "Purchase Price (INR)": (p.purchasePricePaise / 100).toFixed(2),
    "Selling Price (INR)": (p.sellingPricePaise / 100).toFixed(2),
    "Wholesale Price (INR)": (p.wholesalePricePaise / 100).toFixed(2),
    "MRP (INR)": (p.mrpPaise / 100).toFixed(2),
    "GST Rate (%)": p.gstRatePercent,
    HSN: p.hsnCode,
    Unit: p.unit,
    "Min Stock": p.minStock,
    "Current Stock": p.stockQuantity ?? 0,
    Status: p.isActive ? "Active" : "Inactive",
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Products");
  XLSX.writeFile(wb, `kiranapro-products-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function downloadSampleProductTemplate(): Promise<void> {
  const XLSX = await import("xlsx");
  const sample = [
    {
      Name: "India Gate Basmati Rice (5 kg)",
      SKU: "RIC-IND-5K",
      Barcode: "8901480100512",
      Brand: "India Gate",
      PurchasePrice: 480,
      SellingPrice: 540,
      WholesalePrice: 520,
      MRP: 620,
      GSTRate: 5,
      HSN: "1006",
      Unit: "packet",
      MinStock: 10,
      OpeningStock: 25,
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Template");
  XLSX.writeFile(wb, "kiranapro-import-template.xlsx");
}

const VALID_UNITS: ProductUnit[] = ["kg", "gram", "litre", "ml", "piece", "packet", "box", "dozen"];

export async function parseExcelProducts(
  file: File,
  defaultCategoryId: string
): Promise<
  Array<{
    name: string;
    sku: string;
    barcode: string;
    categoryId: string;
    brand: string;
    purchasePricePaise: number;
    sellingPricePaise: number;
    wholesalePricePaise: number;
    mrpPaise: number;
    gstRatePercent: number;
    hsnCode: string;
    unit: ProductUnit;
    minStock: number;
    isActive: boolean;
    trackBatches: boolean;
    discountPercent: number;
    variants: [];
    openingStock: number;
  }>
> {
  const XLSX = await import("xlsx");
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

  return rows
    .filter((r) => Boolean(r.Name || r.name))
    .map((r, idx) => {
      const unitRaw = String(r.Unit ?? r.unit ?? "packet").toLowerCase() as ProductUnit;
      const unit: ProductUnit = VALID_UNITS.includes(unitRaw) ? unitRaw : "packet";
      const selling = Number(r.SellingPrice ?? r["Selling Price (INR)"] ?? r.MRP ?? 10);
      const mrp = Number(r.MRP ?? r["MRP (INR)"] ?? selling);
      const purchase = Number(r.PurchasePrice ?? r["Purchase Price (INR)"] ?? selling * 0.85);
      const wholesale = Number(r.WholesalePrice ?? r["Wholesale Price (INR)"] ?? selling * 0.95);

      return {
        name: String(r.Name ?? r.name).trim(),
        sku: String(r.SKU ?? r.sku ?? `SKU-${Date.now()}-${idx}`).trim(),
        barcode: String(r.Barcode ?? r.barcode ?? `890${Date.now().toString().slice(-9)}${idx}`).trim(),
        categoryId: defaultCategoryId,
        brand: String(r.Brand ?? r.brand ?? "Generic").trim(),
        purchasePricePaise: rupeesToPaise(purchase),
        sellingPricePaise: rupeesToPaise(selling),
        wholesalePricePaise: rupeesToPaise(wholesale),
        mrpPaise: rupeesToPaise(mrp),
        gstRatePercent: Number(r.GSTRate ?? r["GST Rate (%)"] ?? 5),
        hsnCode: String(r.HSN ?? r.hsnCode ?? "2106").trim(),
        unit,
        minStock: Math.max(0, Number(r.MinStock ?? r["Min Stock"] ?? 5)),
        isActive: true,
        trackBatches: false,
        discountPercent: 0,
        variants: [],
        openingStock: Math.max(0, Number(r.OpeningStock ?? r["Current Stock"] ?? 0)),
      };
    });
}
