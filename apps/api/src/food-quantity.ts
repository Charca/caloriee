// Consistent edible-portion estimates, independent of product nutrition. Persist g/ml only.
export const foodAliases: Record<string, string[]> = {
  "Greek yogurt": ["greek yogurt", "yogurt"],
  "Mixed berries": ["mixed berries", "berries"],
  Banana: ["banana", "bananas"],
  "Honey oat granola": ["granola", "cereal"],
  "Chicken breast, grilled": ["chicken"],
  "Brown rice, cooked": ["rice"],
  Avocado: ["avocado", "avocados"],
  "Mixed salad greens": ["salad", "greens"],
  "Salmon, cooked": ["salmon"],
  "Broccoli, steamed": ["broccoli"],
  "Whole wheat bread": ["toast", "bread"],
  "Turkey breast": ["turkey"],
  Apple: ["apple", "apples"],
  "Oat milk, unsweetened": ["oat milk"],
  "Egg, cooked": ["egg", "eggs"],
  "Pasta, cooked": ["pasta"],
};
const typical: Record<string, number> = {
  "Greek yogurt": 150,
  "Mixed berries": 30,
  Banana: 118,
  "Honey oat granola": 30,
  "Chicken breast, grilled": 150,
  "Brown rice, cooked": 150,
  Avocado: 140,
  "Mixed salad greens": 100,
  "Salmon, cooked": 140,
  "Broccoli, steamed": 100,
  "Whole wheat bread": 40,
  "Turkey breast": 100,
  Apple: 180,
  "Oat milk, unsweetened": 200,
  "Egg, cooked": 50,
  "Pasta, cooked": 180,
};
export function estimateQuantity(name: string, hint = "") {
  const text = hint.toLowerCase();
  const concept = Object.keys(foodAliases).find(
    (k) =>
      k.toLowerCase() === name.toLowerCase() ||
      foodAliases[k].some((a) =>
        new RegExp(`\\b${a}\\b`).test(name.toLowerCase()),
      ),
  );
  if (!concept) return null;
  let quantity = typical[concept];
  let assumption = "typical portion";
  if (concept === "Banana") {
    quantity = /\blarge\b/.test(text)
      ? 136
      : /\bsmall\b/.test(text)
        ? 101
        : 118;
    assumption = /\blarge\b/.test(text)
      ? "large banana"
      : /\bsmall\b/.test(text)
        ? "small banana"
        : "medium banana";
  }
  if (concept === "Mixed berries" && /\bbowl\b/.test(text)) {
    quantity = 100;
    assumption = "bowl of berries";
  }
  let multiplier = /\bhalf\b|1\/2/.test(text) ? 0.5 : 1;
  const count = text.match(
    /\b(\d+(?:\.\d+)?|one|two|three)\s+(?:(?:small|medium|large)\s+)?(?:bananas?|apples?|avocados?|eggs?|slices?)\b/,
  );
  if (count)
    multiplier *=
      ({ one: 1, two: 2, three: 3 } as Record<string, number>)[count[1]] ??
      Number(count[1]);
  return {
    quantity: quantity * multiplier,
    notes: `Estimated ${multiplier !== 1 ? multiplier + " × " : ""}${assumption}; adjust the weight if needed.`,
  };
}
