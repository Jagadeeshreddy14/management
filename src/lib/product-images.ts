const PRODUCT_IMAGE_BY_ID: Record<string, string> = {
  prod_aashirvaad_5kg: "/images/products/atta.jpg",
  prod_amul_milk: "/images/products/milk.jpg",
  prod_fortune_oil: "/images/products/oil.jpg",
  prod_parle_g: "/images/products/biscuits.jpg",
  prod_tata_tea: "/images/products/tea.jpg",
  prod_toor_dal: "/images/products/toor-dal.jpg",
  prod_surf_excel: "/images/products/detergent.jpg",
  prod_maggi: "/images/products/noodles.jpg",
  prod_tomatoes: "/images/products/tomatoes.jpg",
  prod_bananas: "/images/products/bananas.jpg",
  prod_vim_gel: "/images/products/dishwash.jpg",
};

export const PRODUCT_IMAGE_PRESETS: Array<{ label: string; url: string }> = [
  { label: "Chakki Atta / Flour", url: "/images/products/atta.jpg" },
  { label: "Fresh Milk / Dairy", url: "/images/products/milk.jpg" },
  { label: "Sunflower / Cooking Oil", url: "/images/products/oil.jpg" },
  { label: "Toor Dal / Pulses", url: "/images/products/toor-dal.jpg" },
  { label: "Glucose Biscuits / Snacks", url: "/images/products/biscuits.jpg" },
  { label: "Assam Tea / Beverages", url: "/images/products/tea.jpg" },
  { label: "Masala Noodles / Instant", url: "/images/products/noodles.jpg" },
  { label: "Fresh Tomatoes / Vegetables", url: "/images/products/tomatoes.jpg" },
  { label: "Yelakki Bananas / Fruits", url: "/images/products/bananas.jpg" },
  { label: "Detergent / Personal & Home", url: "/images/products/detergent.jpg" },
  { label: "Dishwash Gel / Household", url: "/images/products/dishwash.jpg" },
];

export function getCategoryImageUrl(categoryName: string): string {
  const lower = categoryName.toLowerCase();
  if (lower.includes("fruit") || lower.includes("banana")) return "/images/products/bananas.jpg";
  if (lower.includes("veg") || lower.includes("produce") || lower.includes("tomato"))
    return "/images/products/tomatoes.jpg";
  if (lower.includes("dairy") || lower.includes("milk") || lower.includes("bakery"))
    return "/images/products/milk.jpg";
  if (lower.includes("rice") || lower.includes("atta") || lower.includes("dal"))
    return "/images/products/atta.jpg";
  if (lower.includes("oil") || lower.includes("ghee")) return "/images/products/oil.jpg";
  if (lower.includes("snack") || lower.includes("biscuit")) return "/images/products/biscuits.jpg";
  if (lower.includes("beverage") || lower.includes("tea") || lower.includes("coffee"))
    return "/images/products/tea.jpg";
  if (lower.includes("personal") || lower.includes("detergent"))
    return "/images/products/detergent.jpg";
  return "/images/products/dishwash.jpg";
}

export function getProductImageUrl(product: {
  id?: string;
  name?: string;
  categoryName?: string;
  imageUrl?: string;
}): string {
  if (product.imageUrl && product.imageUrl.trim()) {
    return product.imageUrl.trim();
  }
  if (product.id && PRODUCT_IMAGE_BY_ID[product.id]) {
    return PRODUCT_IMAGE_BY_ID[product.id];
  }

  const lower = (product.name || "").toLowerCase();
  if (lower.includes("atta") || lower.includes("flour")) return "/images/products/atta.jpg";
  if (lower.includes("milk") || lower.includes("curd") || lower.includes("paneer"))
    return "/images/products/milk.jpg";
  if (lower.includes("oil") || lower.includes("ghee")) return "/images/products/oil.jpg";
  if (lower.includes("dal") || lower.includes("lentil") || lower.includes("pulse"))
    return "/images/products/toor-dal.jpg";
  if (lower.includes("biscuit") || lower.includes("parle") || lower.includes("cookie"))
    return "/images/products/biscuits.jpg";
  if (lower.includes("tea") || lower.includes("coffee")) return "/images/products/tea.jpg";
  if (lower.includes("noodle") || lower.includes("maggi") || lower.includes("pasta"))
    return "/images/products/noodles.jpg";
  if (lower.includes("tomato")) return "/images/products/tomatoes.jpg";
  if (lower.includes("banana")) return "/images/products/bananas.jpg";
  if (lower.includes("surf") || lower.includes("detergent") || lower.includes("wash powder"))
    return "/images/products/detergent.jpg";
  if (lower.includes("vim") || lower.includes("dish") || lower.includes("gel"))
    return "/images/products/dishwash.jpg";

  return getCategoryImageUrl(product.categoryName || "");
}
