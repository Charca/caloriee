import { expect, it } from "vitest";
import { catalogRow } from "../../../packages/db/src/off-csv";
const base = { code: "0012345678901", product_name: "Test product" };
it("preserves barcode zeros, missing nutrients and true zero values", () => {
  expect(
    catalogRow({
      ...base,
      fat_100g: "0",
      proteins_100g: "",
      carbohydrates_100g: "NaN",
    }),
  ).toMatchObject({
    barcode: base.code,
    unit: "g",
    calories: null,
    protein: null,
    carbs: null,
    fat: 0,
  });
});
it("converts kJ and drops invalid nutrients rather than inventing values", () => {
  const row = catalogRow({
    ...base,
    "energy-kj_100g": "418.4",
    proteins_100g: "-1",
    fat_100g: "1001",
  });
  expect(row).toMatchObject({ protein: null, fat: null });
  expect(row?.calories).toBeCloseTo(100);
});
it("uses explicit volume hints and honors an explicit basis", () => {
  expect(catalogRow({ ...base, serving_size: "250ml" })?.unit).toBe("ml");
  expect(catalogRow({ ...base, quantity: "1 L" })?.unit).toBe("ml");
  expect(
    catalogRow({ ...base, serving_size: "100 g", quantity: "1 L" })?.unit,
  ).toBe("g");
  expect(
    catalogRow({ ...base, nutrition_data_per: "100g", serving_size: "250ml" })
      ?.unit,
  ).toBe("g");
});
it("skips records that cannot be safely selected as candidates", () => {
  expect(catalogRow({ ...base, code: "bad" })).toBeNull();
  expect(catalogRow({ ...base, product_name: "" })).toBeNull();
  expect(catalogRow({ ...base, product_name: "a".repeat(181) })).toBeNull();
});

it("removes NUL characters that PostgreSQL text cannot store", () => {
  expect(
    catalogRow({ ...base, product_name: "Test\0 product", brands: "Brand\0" }),
  ).toMatchObject({ name: "Test product", brand: "Brand" });
});
