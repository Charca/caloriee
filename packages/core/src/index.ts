import { z } from "zod";
import Decimal from "decimal.js";
export const categories = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Category = (typeof categories)[number];
export const nutrientKeys = ["calories", "protein", "carbs", "fat"] as const;
export type Nutrient = (typeof nutrientKeys)[number];
export type Nutrition = Record<Nutrient, number | null>;
export const nutritionSchema = z.object({
  calories: z.number().min(0).max(10000).nullable(),
  protein: z.number().min(0).max(1000).nullable(),
  carbs: z.number().min(0).max(1000).nullable(),
  fat: z.number().min(0).max(1000).nullable(),
});
export const foodSchema = z.object({
  name: z.string().trim().min(1).max(180),
  brand: z.string().max(120).nullable().default(null),
  unit: z.enum(["g", "ml"]),
  nutrition: nutritionSchema,
  emoji: z.string().max(12).default("🥣"),
});
export type Food = z.infer<typeof foodSchema> & {
  id: string;
  ownerUserId: string | null;
  source: string;
  externalId: string | null;
  sourceUrl: string | null;
  sourceLicense: string | null;
  isDefault?: boolean;
  concept?: string;
};
export const quantitySchema = z.number().positive().max(100000);
export const itemInputSchema = z
  .object({
    foodId: z.string().optional(),
    quantity: quantitySchema,
    unit: z.enum(["g", "ml"]),
    quantitySource: z
      .enum(["user_provided", "ai_estimated", "saved_meal"])
      .default("user_provided"),
    quantityNotes: z.string().max(1000).nullable().default(null),
    estimate: foodSchema.optional(),
  })
  .refine(
    (v) => Boolean(v.foodId) !== Boolean(v.estimate),
    "Choose a catalog food or an estimate",
  );
export type ItemInput = z.infer<typeof itemInputSchema>;
export const dateSchema = z.iso.date();
export const mealInputSchema = z.object({
  date: dateSchema,
  category: z.enum(categories),
  name: z.string().max(180).optional(),
  items: z.array(itemInputSchema).min(1).max(50),
  channel: z.enum(["ui", "assistant"]).default("ui"),
});
export type FoodSnapshot = {
  name: string;
  brand: string | null;
  unit: "g" | "ml";
  nutrition: Nutrition;
  source: string;
  sourceUrl: string | null;
  sourceLicense: string | null;
  externalId: string | null;
  emoji: string;
};
export type LogItem = {
  id: string;
  foodId: string | null;
  quantity: number;
  unit: "g" | "ml";
  quantitySource: string;
  quantityNotes: string | null;
  snapshot: FoodSnapshot;
  nutritionEstimated: boolean;
  sourceSavedMealId: string | null;
  nutrition: Nutrition;
};
export type Meal = {
  id: string;
  name: string;
  category: Category;
  localDate: string;
  version: number;
  items: LogItem[];
  nutrition: Nutrition;
  incomplete: Record<Nutrient, boolean>;
};
export type SavedMeal = {
  id: string;
  name: string;
  description: string | null;
  yieldCount: number;
  emoji: string;
  items: { foodId: string; quantity: number; food: Food }[];
  nutrition: Nutrition;
};
export type Target = {
  calories: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  effectiveFromDate: string;
};
export type Diary = {
  user: { id: string; displayName: string; timezone: string };
  date: string;
  meals: Meal[];
  totals: Nutrition;
  incomplete: Record<Nutrient, boolean>;
  target: Target | null;
  assistantMode: "ai" | "local";
};
export function scaleNutrition(n: Nutrition, quantity: number): Nutrition {
  return Object.fromEntries(
    nutrientKeys.map((k) => [
      k,
      n[k] === null
        ? null
        : new Decimal(n[k]!).mul(quantity).div(100).toNumber(),
    ]),
  ) as Nutrition;
}
export function totalNutrition(items: Nutrition[]) {
  const incomplete = Object.fromEntries(
    nutrientKeys.map((k) => [k, items.some((n) => n[k] === null)]),
  ) as Record<Nutrient, boolean>;
  const nutrition = Object.fromEntries(
    nutrientKeys.map((k) => [
      k,
      items.reduce((s, n) => s.add(n[k] ?? 0), new Decimal(0)).toNumber(),
    ]),
  ) as Nutrition;
  return { nutrition, incomplete };
}
export function localDate(timezone: string, date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
export function snapshotFood(food: Food): FoodSnapshot {
  return {
    name: food.name,
    brand: food.brand,
    unit: food.unit,
    nutrition: food.nutrition,
    source: food.source,
    sourceUrl: food.sourceUrl,
    sourceLicense: food.sourceLicense,
    externalId: food.externalId,
    emoji: food.emoji,
  };
}

export function scaleQuantity(
  quantity: number,
  servings: number,
  yieldCount: number,
): number {
  return new Decimal(quantity).mul(servings).div(yieldCount).toNumber();
}
export type {
  ChatPart,
  ChatMessage,
  Conversation,
  AgentRun,
  ConversationDetail,
  SubmitMessage,
} from "./chat";
