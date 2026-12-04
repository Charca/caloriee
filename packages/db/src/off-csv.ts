/** CSV fields are normalized by OFF per 100 g/ml. Never replace unknown values with zero. */
export function catalogRow(p: Record<string, string>) {
  const barcode = p.code?.trim();
  const name = p.product_name?.replaceAll("\0", "").trim();
  if (!/^\d{8,14}$/.test(barcode ?? "") || !name || name.length > 180)
    return null;
  const nutrient = (value: string | undefined, max: number) => {
    if (!value?.trim()) return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
  };
  const kj = nutrient(p["energy-kj_100g"] || p.energy_100g, 41840);
  const explicitBasis = p.nutrition_data_per;
  // The standard CSV omits nutrition_data_per. Explicit volume portions/packages
  // are the best available hint; ambiguous or absent units default to grams.
  const portion = p.serving_size || p.quantity || "";
  const volume =
    /\d\s*(?:ml|cl|l)\b/i.test(portion) && !/\d\s*(?:g|kg)\b/i.test(portion);
  return {
    barcode,
    name,
    brand: p.brands?.replaceAll("\0", "").trim().slice(0, 120) || null,
    unit: explicitBasis === "100ml" || (!explicitBasis && volume) ? "ml" : "g",
    calories:
      nutrient(p["energy-kcal_100g"], 10000) ??
      (kj === null ? null : kj / 4.184),
    protein: nutrient(p.proteins_100g, 1000),
    carbs: nutrient(p.carbohydrates_100g, 1000),
    fat: nutrient(p.fat_100g, 1000),
  };
}
