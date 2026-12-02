import { z } from "zod";
import {
  mealInputSchema,
  itemInputSchema,
  quantitySchema,
  dateSchema,
  categories,
} from "@caloriee/core";
import type { Query } from "@caloriee/db";
import {
  foods,
  defaults,
  savedMeals,
  getDiary,
  createMeal,
  logSaved,
  updateLoggedItem,
  removeLoggedItem,
  getFood,
  AppError,
  userId,
} from "./service";
import { estimateQuantity } from "./food-quantity";
const agentMealInput = mealInputSchema.omit({ channel: true }).extend({
  items: z
    .array(
      z.object({
        ...itemInputSchema.shape,
        quantity: quantitySchema.optional(),
        portionHint: z.string().max(300).optional(),
      }),
    )
    .min(1)
    .max(50),
});
const tools = {
  estimate_food_quantity: {
    description:
      "Estimate a typical edible quantity for a known food. Sizes are quantity hints, not separate catalog products. This read-only tool returns g/ml and assumptions; follow it with log_meal without asking for confirmation.",
    schema: z.object({ foodId: z.uuid(), description: z.string().max(300) }),
    write: false,
    run: async (a: any, db: Query) => {
      const food = await getFood(a.foodId, db);
      const estimate = estimateQuantity(food.name, a.description);
      return estimate
        ? { ...estimate, unit: food.unit }
        : {
            error:
              "No standard portion available. Infer a reasonable quantity, mark it estimated, and allow correction in the meal card.",
          };
    },
  },
  search_foods: {
    description:
      "Search the local food library. Find exact foods and their canonical g/ml units before logging.",
    schema: z.object({ query: z.string().max(180) }),
    write: false,
    run: async (a: any) => {
      const found = await foods(a.query);
      if (found.length) return found;
      const canonical = a.query
        .toLowerCase()
        .replace(
          /\b(?:a|an|one|two|three|half|small|medium|large|bowl|cup|of)\b|\b\d+(?:\.\d+)?\b/g,
          " ",
        )
        .replace(/\b(bananas|apples|avocados|eggs)\b/g, (s: string) =>
          s.slice(0, -1),
        )
        .replace(/\s+/g, " ")
        .trim();
      return canonical ? foods(canonical) : found;
    },
  },
  resolve_food_default: {
    description:
      "Read the user’s preferred product for a food concept. Returns preferences and matching foods; does not change preferences.",
    schema: z.object({ concept: z.string().max(120) }),
    write: false,
    run: async (a: any) => {
      const prefs = await defaults();
      const matches = prefs.filter((d) =>
        d.name.toLowerCase().includes(a.concept.toLowerCase()),
      );
      return {
        defaults: matches,
        foods: await Promise.all(matches.map((d) => getFood(d.foodId))),
      };
    },
  },
  get_diary: {
    description:
      "Read current meals, item IDs, quantities and versions for an explicit diary date. Always reread before editing historical items.",
    schema: z.object({ date: dateSchema }),
    write: false,
    run: async (a: any) => getDiary(a.date),
  },
  list_saved_meals: {
    description:
      "Read saved meals, exact recipe IDs, ingredients and serving yields.",
    schema: z.object({}),
    write: false,
    run: async () => savedMeals(),
  },
  log_meal: {
    description:
      "Log food descriptions and lists immediately unless context indicates a question or another intent. Missing quantities use standard estimates; omit quantity and supply a portionHint for common foods. Never ask for confirmation just because weight was unspecified. Nutrition comes from catalog foods; quantity estimates must be identified. One-off estimated food nutrition is per 100 g/ml. Returns stable meal/item IDs for follow-up edits.",
    schema: agentMealInput,
    write: true,
    run: async (a: any, db: Query) => {
      const itemsInput = await Promise.all(
        a.items.map(async (i: any) => {
          if (i.quantity !== undefined) return i;
          const food = i.foodId ? await getFood(i.foodId, db) : i.estimate;
          const estimate = estimateQuantity(food.name, i.portionHint ?? "");
          if (!estimate)
            throw new AppError(
              400,
              "Provide a labeled quantity estimate for this food",
            );
          return {
            ...i,
            quantity: estimate.quantity,
            quantitySource: "ai_estimated",
            quantityNotes: estimate.notes,
          };
        }),
      );
      const input = mealInputSchema.parse({
        ...a,
        items: itemsInput,
        channel: "assistant",
      });
      const result = await createMeal(input, db);
      const items =
        await db`SELECT id,food_id,quantity,unit FROM meal_log_item WHERE meal_log_id=${result.id} ORDER BY position`;
      return { ...result, version: 1, items };
    },
  },
  update_logged_item: {
    description:
      "Update a specifically identified logged item. Read current diary first and supply its latest meal version. Optional foodId replaces the product and nutrition snapshot. Never assume g equals ml. For a size-based adjustment, set quantitySource to ai_estimated and explain the assumption in quantityNotes.",
    schema: z.object({
      mealId: z.uuid(),
      itemId: z.uuid(),
      version: z.number().int().positive(),
      quantity: quantitySchema,
      foodId: z.uuid().optional(),
      quantitySource: z.enum(["user_provided", "ai_estimated"]).optional(),
      quantityNotes: z.string().max(1000).optional(),
    }),
    write: true,
    run: async (a: any, db: Query) =>
      updateLoggedItem(db, a.mealId, a.itemId, a),
  },
  remove_logged_item: {
    description:
      "Remove one specifically requested logged item using the current parent meal version.",
    schema: z.object({
      mealId: z.uuid(),
      itemId: z.uuid(),
      version: z.number().int().positive(),
    }),
    write: true,
    run: async (a: any, db: Query) =>
      removeLoggedItem(db, a.mealId, a.itemId, a.version),
  },
  log_saved_meal: {
    description:
      "Log a saved meal for a requested number of servings, including fractions.",
    schema: z.object({
      savedMealId: z.uuid(),
      date: dateSchema,
      category: z.enum(categories),
      servings: quantitySchema,
    }),
    write: true,
    run: async (a: any, db: Query) =>
      logSaved(a.savedMealId, a.date, a.category, a.servings, "assistant", db),
  },
  set_food_default: {
    description:
      "Remember a preferred product ONLY when explicitly requested. Never make a logging override change a default.",
    schema: z.object({
      concept: z.string().trim().min(1).max(120),
      foodId: z.uuid(),
    }),
    write: true,
    run: async (a: any, db: Query) => {
      await getFood(a.foodId, db);
      const [c] =
        await db`INSERT INTO food_concept(name,normalized_name) VALUES(${a.concept},${a.concept.toLowerCase()}) ON CONFLICT(normalized_name) DO UPDATE SET name=food_concept.name RETURNING id`;
      await db`INSERT INTO user_food_default(user_id,food_concept_id,food_id) VALUES(${userId},${c.id},${a.foodId}) ON CONFLICT(user_id,food_concept_id) DO UPDATE SET food_id=excluded.food_id`;
      return { ok: true };
    },
  },
};
export const toolDefinitions = Object.entries(tools).map(([name, t]) => {
  const schema = z.toJSONSchema(t.schema, { target: "draft-7" }) as any;
  delete schema.$schema;
  return {
    type: "function",
    function: { name, description: t.description, parameters: schema },
  };
});
export function toolIsWrite(name: string) {
  return Object.hasOwn(tools, name) && tools[name as keyof typeof tools].write;
}
export async function callTool(name: string, args: unknown, db: Query) {
  if (!Object.hasOwn(tools, name))
    throw new AppError(400, "Unknown assistant tool");
  const t = tools[name as keyof typeof tools];
  return t.run(t.schema.parse(args), db);
}
