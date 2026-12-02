import { createHash } from "node:crypto";
import {
  sql,
  DEFAULT_USER_ID as userId,
  type Query,
  type Transaction,
} from "@caloriee/db";
import {
  localDate,
  scaleNutrition,
  scaleQuantity,
  snapshotFood,
  totalNutrition,
  type Food,
  type Meal,
  type SavedMeal,
  type ItemInput,
  type Diary,
  type LogItem,
  type Target,
  mealInputSchema,
} from "@caloriee/core";
import { z } from "zod";
// TransactionSql and Sql share the tagged-query interface. Rows are normalized here at the DB boundary.

export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function mapFood(r: any): Food {
  return {
    id: r.id,
    name: r.name,
    brand: r.brand,
    unit: r.unit,
    emoji: r.emoji,
    ownerUserId: r.ownerUserId,
    source: r.source,
    externalId: r.externalId,
    sourceUrl: r.sourceUrl,
    sourceLicense: r.sourceLicense,
    nutrition: {
      calories: r.calories === null ? null : Number(r.calories),
      protein: r.protein === null ? null : Number(r.protein),
      carbs: r.carbs === null ? null : Number(r.carbs),
      fat: r.fat === null ? null : Number(r.fat),
    },
    isDefault: Boolean(r.isDefault),
    concept: r.concept,
  };
}
export async function user(db: Query = sql) {
  const [r] =
    await db`SELECT id,display_name,timezone FROM app_user WHERE id=${userId}`;
  if (!r)
    throw new AppError(503, "Database is not seeded. Run npm run db:seed.");
  return r as Diary["user"];
}
export async function getFood(id: string, db: Query = sql) {
  if (!z.uuid().safeParse(id).success)
    throw new AppError(400, "Invalid food ID");
  const [r] =
    await db`SELECT * FROM food WHERE id=${id} AND (owner_user_id IS NULL OR owner_user_id=${userId}) AND archived_at IS NULL`;
  if (!r) throw new AppError(404, "Food not found");
  return mapFood(r);
}
export async function foods(query = "") {
  return (
    await sql`SELECT f.*,d.food_id IS NOT NULL AS is_default,d.concept FROM food f LEFT JOIN LATERAL (SELECT ud.food_id,c.name AS concept FROM user_food_default ud JOIN food_concept c ON c.id=ud.food_concept_id WHERE ud.food_id=f.id AND ud.user_id=${userId} ORDER BY c.name LIMIT 1) d ON true WHERE (f.owner_user_id IS NULL OR f.owner_user_id=${userId}) AND f.archived_at IS NULL AND (f.name ILIKE ${"%" + query + "%"} OR f.brand ILIKE ${"%" + query + "%"}) ORDER BY is_default DESC,f.name LIMIT 100`
  ).map(mapFood);
}
export async function insertFood(
  input: z.infer<typeof import("@caloriee/core").foodSchema> & {
    source?: "user_entry" | "label_extraction";
    derivedFromFoodId?: string;
  },
  db: Query = sql,
) {
  if (input.derivedFromFoodId) await getFood(input.derivedFromFoodId, db);
  const [r] =
    await db`INSERT INTO food(owner_user_id,name,brand,unit,emoji,calories,protein,carbs,fat,source,derived_from_food_id) VALUES(${userId},${input.name},${input.brand},${input.unit},${input.emoji},${input.nutrition.calories},${input.nutrition.protein},${input.nutrition.carbs},${input.nutrition.fat},${input.source ?? "user_entry"},${input.derivedFromFoodId ?? null}) RETURNING *`;
  return mapFood(r);
}
export async function defaults() {
  return await sql`SELECT d.food_id,c.id AS concept_id,c.name FROM user_food_default d JOIN food_concept c ON c.id=d.food_concept_id WHERE d.user_id=${userId}`;
}
export async function setDefault(name: string, foodId: string) {
  return sql.begin(async (tx) => {
    await getFood(foodId, tx);
    const [c] =
      await tx`INSERT INTO food_concept(name,normalized_name) VALUES(${name},${name.trim().toLowerCase()}) ON CONFLICT(normalized_name) DO UPDATE SET name=food_concept.name RETURNING id`;
    await tx`INSERT INTO user_food_default(user_id,food_concept_id,food_id) VALUES(${userId},${c.id},${foodId}) ON CONFLICT(user_id,food_concept_id) DO UPDATE SET food_id=excluded.food_id`;
    return { ok: true };
  });
}
export async function savedMeals(): Promise<SavedMeal[]> {
  const records =
    await sql`SELECT * FROM saved_meal WHERE user_id=${userId} AND archived_at IS NULL ORDER BY created_at`;
  return Promise.all(
    records.map(async (r) => {
      const items =
        await sql`SELECT i.food_id,i.quantity,row_to_json(f.*) AS food FROM saved_meal_item i JOIN food f ON f.id=i.food_id WHERE i.saved_meal_id=${r.id} ORDER BY i.position`;
      const mapped = items.map((i) => ({
        foodId: i.foodId,
        quantity: Number(i.quantity),
        food: mapFood(
          Object.fromEntries(
            Object.entries(i.food).map(([k, v]) => [
              k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()),
              v,
            ]),
          ),
        ),
      }));
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        yieldCount: Number(r.yieldCount),
        emoji: r.emoji,
        items: mapped,
        nutrition: totalNutrition(
          mapped.map((i) =>
            scaleNutrition(
              i.food.nutrition,
              scaleQuantity(i.quantity, 1, Number(r.yieldCount)),
            ),
          ),
        ).nutrition,
      };
    }),
  );
}
export async function createSavedMeal(
  input: {
    name: string;
    description?: string;
    yieldCount: number;
    items: { foodId: string; quantity: number }[];
  },
  db: Query = sql,
) {
  for (const item of input.items) await getFood(item.foodId, db);
  const first = await getFood(input.items[0].foodId, db);
  const [r] =
    await db`INSERT INTO saved_meal(user_id,name,description,yield_count,emoji) VALUES(${userId},${input.name},${input.description ?? null},${input.yieldCount},${first.emoji}) RETURNING id`;
  for (const [position, i] of input.items.entries())
    await db`INSERT INTO saved_meal_item(saved_meal_id,food_id,quantity,position) VALUES(${r.id},${i.foodId},${i.quantity},${position})`;
  return { id: r.id };
}
async function readLoggedMeal(r: any, db: Query): Promise<Meal> {
  const rows =
    await db`SELECT * FROM meal_log_item WHERE meal_log_id=${r.id} ORDER BY position`;
  const items = rows.map(
    (i) =>
      ({
        ...i,
        quantity: Number(i.quantity),
        nutrition: scaleNutrition(i.snapshot.nutrition, Number(i.quantity)),
      }) as LogItem,
  );
  const totals = totalNutrition(items.map((i) => i.nutrition));
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    localDate: r.localDate,
    version: r.version,
    items,
    nutrition: totals.nutrition,
    incomplete: totals.incomplete,
  };
}
export async function getMeal(
  id: string,
  db: Query = sql,
): Promise<Meal | null> {
  z.uuid().parse(id);
  const [r] =
    await db`SELECT *,local_date::text AS local_date FROM meal_log WHERE id=${id} AND user_id=${userId}`;
  return r ? readLoggedMeal(r, db) : null;
}

export async function getDiary(date: string): Promise<Diary> {
  const u = await user();
  const logs =
    await sql`SELECT *,local_date::text AS local_date FROM meal_log WHERE user_id=${userId} AND local_date=${date} ORDER BY eaten_at,created_at`;
  const meals: Meal[] = await Promise.all(
    logs.map(async (r) => {
      return readLoggedMeal(r, sql);
    }),
  );
  const [target] =
    await sql`SELECT *,effective_from_date::text AS effective_from_date FROM nutrition_target WHERE user_id=${userId} AND effective_from_date<=${date} ORDER BY nutrition_target.effective_from_date DESC LIMIT 1`;
  const totals = totalNutrition(
    meals.flatMap((m) => m.items.map((i) => i.nutrition)),
  );
  return {
    user: u,
    date,
    meals,
    totals: totals.nutrition,
    incomplete: totals.incomplete,
    target: target
      ? {
          calories: Number(target.calories),
          protein: target.protein === null ? null : Number(target.protein),
          carbs: target.carbs === null ? null : Number(target.carbs),
          fat: target.fat === null ? null : Number(target.fat),
          effectiveFromDate: target.effectiveFromDate,
        }
      : null,
    assistantMode: process.env.AI_API_KEY ? "ai" : "local",
  };
}
export async function addItems(
  db: Query,
  mealId: string,
  items: ItemInput[],
  sourceSavedMealId: string | null = null,
) {
  for (const [position, i] of items.entries()) {
    const food = i.foodId ? await getFood(i.foodId, db) : null;
    if (food && food.unit !== i.unit)
      throw new AppError(400, `Use ${food.unit} for ${food.name}`);
    const snapshot = food
      ? snapshotFood(food)
      : {
          ...i.estimate!,
          source: "ai_estimate",
          sourceUrl: null,
          sourceLicense: null,
          externalId: null,
        };
    if (snapshot.unit !== i.unit)
      throw new AppError(400, "Estimate unit does not match quantity");
    await db`INSERT INTO meal_log_item(meal_log_id,food_id,source_saved_meal_id,quantity,unit,quantity_source,quantity_notes,snapshot,nutrition_estimated,position) VALUES(${mealId},${food?.id ?? null},${sourceSavedMealId},${i.quantity},${i.unit},${i.quantitySource},${i.quantityNotes},${db.json(snapshot)},${!food || food.source === "ai_estimate"},${position})`;
  }
}
export async function createMeal(
  input: z.infer<typeof mealInputSchema>,
  db: Query = sql,
  sourceSavedMealId: string | null = null,
) {
  const u = await user(db);
  const now = new Date();
  const instant =
    localDate(u.timezone, now) === input.date
      ? now
      : diaryNoon(input.date, u.timezone);
  const [r] =
    await db`INSERT INTO meal_log(user_id,eaten_at,local_date,timezone,category,name,entry_channel) VALUES(${userId},${instant},${input.date},${u.timezone},${input.category},${input.name ?? input.category},${input.channel}) RETURNING id`;
  await addItems(db, r.id, input.items, sourceSavedMealId);
  return { id: r.id };
}
export async function logSaved(
  id: string,
  date: string,
  category: string,
  servings: number,
  channel: "ui" | "assistant",
  db: Query,
) {
  const [meal] =
    await db`SELECT * FROM saved_meal WHERE id=${id} AND user_id=${userId} AND archived_at IS NULL`;
  if (!meal) throw new AppError(404, "Saved meal not found");
  const records =
    await db`SELECT i.*,f.unit FROM saved_meal_item i JOIN food f ON f.id=i.food_id WHERE i.saved_meal_id=${id} ORDER BY position`;
  const input = mealInputSchema.parse({
    date,
    category,
    name: meal.name,
    channel,
    items: records.map((i) => ({
      foodId: i.foodId,
      unit: i.unit,
      quantity: scaleQuantity(
        Number(i.quantity),
        servings,
        Number(meal.yieldCount),
      ),
      quantitySource: "saved_meal",
    })),
  });
  return createMeal(input, db, id);
}
export async function ownMeal(id: string, version: number, db: Query) {
  const [r] =
    await db`SELECT * FROM meal_log WHERE id=${id} AND user_id=${userId} FOR UPDATE`;
  if (!r) throw new AppError(404, "Meal not found");
  if (r.version !== version)
    throw new AppError(409, "This meal changed. Refresh and try again.");
  return r;
}
export async function mutate(
  key: string | undefined,
  operation: string,
  payload: unknown,
  fn: (db: Transaction) => Promise<unknown>,
) {
  if (!key || key.length > 160)
    throw new AppError(400, "An Idempotency-Key header is required");
  const hash = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${userId + key},0))`;
    const [prior] =
      await tx`SELECT * FROM mutation_request WHERE user_id=${userId} AND idempotency_key=${key}`;
    if (prior) {
      if (prior.operation !== operation || prior.payloadHash !== hash)
        throw new AppError(
          409,
          "Idempotency key was already used for different input",
        );
      return prior.resultReference;
    }
    const result = await fn(tx);
    await tx`INSERT INTO mutation_request(user_id,idempotency_key,operation,payload_hash,result_reference) VALUES(${userId},${key},${operation},${hash},${tx.json(result as any)})`;
    return result;
  });
}
export async function setTarget(input: Target, db: Query) {
  await db`INSERT INTO nutrition_target(user_id,effective_from_date,calories,protein,carbs,fat) VALUES(${userId},${input.effectiveFromDate},${input.calories},${input.protein},${input.carbs},${input.fat}) ON CONFLICT(user_id,effective_from_date) DO UPDATE SET calories=excluded.calories,protein=excluded.protein,carbs=excluded.carbs,fat=excluded.fat,updated_at=now()`;
  return { ok: true };
}
export { sql, userId, localDate };

export function diaryNoon(date: string, timezone: string): Date {
  const noon = new Date(`${date}T12:00:00Z`);
  const offset =
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "shortOffset",
    })
      .formatToParts(noon)
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const match = offset.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  const minutes = match
    ? (match[1] === "+" ? 1 : -1) *
      (Number(match[2]) * 60 + Number(match[3] ?? 0))
    : 0;
  return new Date(noon.getTime() - minutes * 60000);
}

export async function updateLoggedItem(
  db: Query,
  mealId: string,
  itemId: string,
  input: {
    version: number;
    quantity: number;
    foodId?: string;
    quantitySource?: "user_provided" | "ai_estimated";
    quantityNotes?: string | null;
  },
) {
  await ownMeal(mealId, input.version, db);
  const [item] =
    await db`SELECT id FROM meal_log_item WHERE id=${itemId} AND meal_log_id=${mealId}`;
  if (!item) throw new AppError(404, "Logged food not found");
  if (input.foodId) {
    const food = await getFood(input.foodId, db);
    await db`UPDATE meal_log_item SET food_id=${food.id},snapshot=${db.json(snapshotFood(food))},unit=${food.unit},nutrition_estimated=${food.source === "ai_estimate"},source_saved_meal_id=NULL WHERE id=${itemId}`;
  }
  await db`UPDATE meal_log_item SET quantity=${input.quantity},quantity_source=${input.quantitySource ?? "user_provided"},quantity_notes=${input.quantitySource === "ai_estimated" ? (input.quantityNotes ?? "Estimated portion") : null} WHERE id=${itemId}`;
  await db`UPDATE meal_log SET version=version+1,updated_at=now() WHERE id=${mealId}`;
  return { ok: true };
}
export async function removeLoggedItem(
  db: Query,
  mealId: string,
  itemId: string,
  version: number,
) {
  await ownMeal(mealId, version, db);
  const removed =
    await db`DELETE FROM meal_log_item WHERE id=${itemId} AND meal_log_id=${mealId} RETURNING id`;
  if (!removed.length) throw new AppError(404, "Logged food not found");
  const remaining =
    await db`SELECT id FROM meal_log_item WHERE meal_log_id=${mealId}`;
  if (!remaining.length) await db`DELETE FROM meal_log WHERE id=${mealId}`;
  else
    await db`UPDATE meal_log SET version=version+1,updated_at=now() WHERE id=${mealId}`;
  return { ok: true };
}
