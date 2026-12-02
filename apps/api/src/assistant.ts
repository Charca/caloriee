import { z } from "zod";
import { itemInputSchema, type Category, type ItemInput } from "@caloriee/core";
import { foods, defaults, savedMeals, getDiary, AppError } from "./service";
import { foodAliases, estimateQuantity } from "./food-quantity";
const planSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), message: z.string().max(3000) }),
  z.object({
    action: z.literal("update"),
    message: z.string().max(3000),
    mealId: z.uuid(),
    itemId: z.uuid(),
    version: z.number().int().positive(),
    quantity: z.number().positive().max(100000),
    foodId: z.uuid().optional(),
  }),
  z.object({
    action: z.literal("remove"),
    message: z.string().max(3000),
    mealId: z.uuid(),
    itemId: z.uuid(),
    version: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("log"),
    message: z.string().max(3000),
    category: z.enum(["breakfast", "lunch", "dinner", "snack"]),
    name: z.string().max(180),
    items: z.array(itemInputSchema).min(1).max(30),
  }),
  z.object({
    action: z.literal("saved"),
    message: z.string().max(3000),
    savedMealId: z.uuid(),
    category: z.enum(["breakfast", "lunch", "dinner", "snack"]),
    servings: z.number().positive().max(100),
  }),
]);
export type AssistantPlan = z.infer<typeof planSchema>;
export async function assistantPlan(
  message: string,
  date: string,
  category: Category,
  image?: string,
): Promise<AssistantPlan> {
  const [catalog, prefs, saved, diary] = await Promise.all([
    foods(),
    defaults(),
    savedMeals(),
    getDiary(date),
  ]);
  if (image)
    throw new AppError(
      503,
      "Photo estimates require AI_API_KEY. You can describe your meal or add foods manually for now.",
    );
  const text = message.toLowerCase();
  const nonLogging =
    /\b(?:don['’]t|do not|never|instead|recipe|recipes|plan|planning|tomorrow|might|maybe|hypothetical|example|save|remember|default|favorite|prefer|usually|suggest|thinking|would|could|should|if)\b/i.test(
      text,
    );
  const question =
    /\?|^(?:how|what|why|when|where|is|are|can|does|do|did|have)\b/.test(text);
  if (question) {
    const isDiary =
      /\b(today|yesterday|my|did i|have i|remaining|progress)\b/.test(text);
    if (!isDiary) {
      const food = catalog.find(
        (f) =>
          foodAliases[f.name]?.some((a) =>
            new RegExp(`\\b${a}\\b`).test(text),
          ) || text.includes(f.name.toLowerCase()),
      );
      if (food)
        return {
          action: "reply",
          message: `${food.name} has ${food.nutrition.calories ?? "unknown"} kcal and ${food.nutrition.protein ?? "unknown"} g protein per 100 ${food.unit}. No food was logged.`,
        };
      return {
        action: "reply",
        message:
          "Which food would you like nutrition information about? No food was logged.",
      };
    }
    return {
      action: "reply",
      message: `You've logged ${Math.round(diary.totals.calories ?? 0)} kcal, ${Math.round(diary.totals.protein ?? 0)} g protein, ${Math.round(diary.totals.carbs ?? 0)} g carbs and ${Math.round(diary.totals.fat ?? 0)} g fat for this day.${Object.values(diary.incomplete).some(Boolean) ? " Some nutrition is missing; these are known subtotals." : ""}`,
    };
  }
  if (nonLogging)
    return {
      action: "reply",
      message:
        "Nothing was logged. Use the food library for defaults or the saved-meal editor for recipes and plans. I can log food descriptions directly when you describe a meal.",
    };
  if (/^(change|update|set|replace|remove|delete)\b/.test(text)) {
    const matching = diary.meals
      .flatMap((m) => m.items.map((i) => ({ m, i })))
      .filter(
        ({ i }) =>
          text.includes(i.snapshot.name.toLowerCase()) ||
          text.includes(i.snapshot.name.toLowerCase().split(/[,(]/)[0].trim()),
      );
    if (matching.length !== 1)
      return {
        action: "reply",
        message:
          "Which logged item should I change? Please use its exact food name, or edit it directly in the diary.",
      };
    const { m, i } = matching[0];
    if (/^(remove|delete)\b/.test(text))
      return {
        action: "remove",
        message: `Removed ${i.snapshot.name}.`,
        mealId: m.id,
        itemId: i.id,
        version: m.version,
      };
    const amount = text.match(/(?:to|as)\s+(\d+(?:\.\d+)?)\s*(g|ml)\b/);
    if (!amount || amount[2] !== i.unit)
      return {
        action: "reply",
        message: `Tell me the new amount in ${i.unit}, for example “change ${i.snapshot.name} to 150 ${i.unit}.”`,
      };
    return {
      action: "update",
      message: `Updated ${i.snapshot.name} to ${amount[1]} ${i.unit}.`,
      mealId: m.id,
      itemId: i.id,
      version: m.version,
      quantity: Number(amount[1]),
    };
  }
  for (const m of saved) {
    if (
      text.includes(m.name.toLowerCase()) ||
      text.includes(m.name.toLowerCase().replace(/^my /, ""))
    ) {
      const servings = /half|1\/2/.test(text)
        ? 0.5
        : /double|two|2 servings/.test(text)
          ? 2
          : 1;
      return {
        action: "saved",
        savedMealId: m.id,
        category,
        servings,
        message: `Added ${servings === 1 ? "" : servings + " servings of "}${m.name}. Your saved ingredients and quantities were used.`,
      };
    }
  }
  const items: ItemInput[] = [];
  const descriptions: string[] = [];
  const synonyms = foodAliases;
  for (const [name, aliases] of Object.entries(synonyms)) {
    const alias = aliases.find((a) => new RegExp(`\\b${a}\\b`).test(text));
    if (!alias) continue;
    const pref = prefs.find((d) => aliases.includes(d.name.toLowerCase()));
    const food =
      (pref && catalog.find((f) => f.id === pref.foodId)) ||
      catalog.find((f) => f.name === name);
    if (!food) continue;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const measured = text.match(
      new RegExp(
        `(\\d+(?:\\.\\d+)?)\\s*(g|grams?|ml|milliliters?)\\s*(?:of\\s+)?${escaped}`,
      ),
    );
    const clause =
      text
        .split(/\band\b|\bwith\b|,/)
        .find((c) => new RegExp(`\\b${escaped}\\b`).test(c)) ?? text;
    const estimate = estimateQuantity(name, clause)!;
    let quantity = estimate.quantity;
    if (measured) {
      const unit = measured[2].startsWith("m") ? "ml" : "g";
      if (unit !== food.unit)
        return {
          action: "reply",
          message: `${food.name} uses ${food.unit}. Please give an amount in ${food.unit}; I won't assume grams and milliliters are interchangeable.`,
        };
      quantity = Number(measured[1]);
    }
    const estimated = !measured;
    items.push({
      foodId: food.id,
      quantity,
      unit: food.unit,
      quantitySource: estimated ? "ai_estimated" : "user_provided",
      quantityNotes: estimated ? estimate.notes : null,
    });
    descriptions.push(
      `${food.name}: ${quantity} ${food.unit}${estimated ? " (estimated)" : ""}`,
    );
  }
  if (!items.length)
    return {
      action: "reply",
      message:
        "I can log foods in your library and saved meals in local helper mode. Try “150 g of Greek yogurt and 30 g of berries” or “half my yogurt bowl.” Connect an AI API key for broader meal and photo estimates.",
    };
  const clauses = text.split(/\band\b|\bwith\b|,/).filter(Boolean);
  for (const clause of clauses) {
    let rest = clause;
    for (const aliases of Object.values(synonyms))
      for (const alias of [...aliases].sort((a, b) => b.length - a.length))
        rest = rest.replace(new RegExp(`\\b${alias}\\b`, "g"), " ");
    rest = rest
      .replace(
        /\b(?:i|just|ate|eaten|had|log|add|please|a|an|the|my|some|bowl|cup|of|for|breakfast|lunch|dinner|snack|g|grams?|ml|milliliters?|one|two|three|half|medium|small|large)\b/g,
        " ",
      )
      .replace(/[0-9.\s]/g, "");
    if (rest.length) {
      return {
        action: "reply",
        message:
          "I could not confidently match every food or brand in that request. Nothing was logged. In local helper mode, use exact foods from your library, or connect an AI key for broader descriptions.",
      };
    }
  }
  return {
    action: "log",
    category,
    name: "Logged with Caloriee",
    items,
    message: `Added to ${category}: ${descriptions.join("; ")}. You can adjust each quantity in your diary.`,
  };
}
