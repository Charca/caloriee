import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  categories,
  dateSchema,
  foodSchema,
  mealInputSchema,
  quantitySchema,
  snapshotFood,
  type Target,
} from "@caloriee/core";
import {
  sql,
  userId,
  AppError,
  user,
  foods,
  getDiary,
  insertFood,
  setDefault,
  defaults,
  savedMeals,
  createSavedMeal,
  createMeal,
  logSaved,
  ownMeal,
  mutate,
  setTarget,
  getFood,
  updateLoggedItem,
  removeLoggedItem,
} from "./service";
import {
  barcodeLookup,
  searchProvider,
  candidateSchema,
  importCandidate,
  extractLabel,
} from "./providers";
import { assistantPlan } from "./assistant";
import { chatRoutes } from "./chat-routes";
export const app = new Hono();
app.use(
  "*",
  cors({
    origin: ["http://localhost:5173", "http://127.0.0.1:5173"],
    allowHeaders: ["Content-Type", "Idempotency-Key"],
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  }),
);
app.use(
  "*",
  bodyLimit({
    maxSize: 8 * 1024 * 1024,
    onError: (c) =>
      c.json({ error: "Request is too large. Use an image below 5 MB." }, 413),
  }),
);
app.onError((err, c) => {
  if (err instanceof z.ZodError)
    return c.json(
      {
        error: err.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      },
      400,
    );
  if (err instanceof AppError)
    return c.json({ error: err.message }, err.status as any);
  console.error(err);
  return c.json({ error: "Something went wrong. Please try again." }, 500);
});
app.get("/api/health", async (c) => {
  await sql`SELECT 1`;
  return c.json({ status: "ok", mode: "default-user" });
});
app.get("/api/diary", async (c) =>
  c.json(await getDiary(dateSchema.parse(c.req.query("date")))),
);
app.get("/api/foods", async (c) =>
  c.json(await foods((c.req.query("q") ?? "").slice(0, 180))),
);
app.post("/api/foods", async (c) => {
  const input = foodSchema
    .extend({
      source: z.enum(["user_entry", "label_extraction"]).default("user_entry"),
      derivedFromFoodId: z.uuid().optional(),
    })
    .parse(await c.req.json());
  return c.json(
    await mutate(c.req.header("Idempotency-Key"), "create-food", input, (db) =>
      insertFood(input, db),
    ),
    201,
  );
});
app.post("/api/foods/label", async (c) => {
  const input = z
    .object({
      image: z
        .string()
        .max(7_000_000)
        .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
    })
    .parse(await c.req.json());
  return c.json(await extractLabel(input.image));
});
app.get("/api/foods/search", async (c) => {
  const provider = z
    .enum(["usda", "open_food_facts"])
    .parse(c.req.query("provider"));
  const query = z.string().trim().min(2).max(180).parse(c.req.query("q"));
  return c.json(await searchProvider(provider, query));
});
app.get("/api/foods/barcode/:code", async (c) =>
  c.json(await barcodeLookup(c.req.param("code"))),
);
app.post("/api/foods/import", async (c) => {
  const input = candidateSchema.parse(await c.req.json());
  return c.json(await importCandidate(input), 201);
});
app.get("/api/defaults", async (c) => c.json(await defaults()));
app.post("/api/defaults", async (c) => {
  const input = z
    .object({ concept: z.string().trim().min(1).max(120), foodId: z.uuid() })
    .parse(await c.req.json());
  return c.json(await setDefault(input.concept, input.foodId));
});
app.delete("/api/defaults/:id", async (c) => {
  const id = z.uuid().parse(c.req.param("id"));
  await sql`DELETE FROM user_food_default WHERE user_id=${userId} AND food_concept_id=${id}`;
  return c.json({ ok: true });
});
app.get("/api/saved-meals", async (c) => c.json(await savedMeals()));
app.post("/api/saved-meals", async (c) => {
  const input = z
    .object({
      name: z.string().trim().min(1).max(180),
      description: z.string().max(1000).optional(),
      yieldCount: quantitySchema.default(1),
      items: z
        .array(z.object({ foodId: z.uuid(), quantity: quantitySchema }))
        .min(1)
        .max(50),
    })
    .parse(await c.req.json());
  return c.json(
    await mutate(c.req.header("Idempotency-Key"), "save-meal", input, (db) =>
      createSavedMeal(input, db),
    ),
    201,
  );
});
app.patch("/api/saved-meals/:id", async (c) => {
  const id = z.uuid().parse(c.req.param("id"));
  const input = z
    .object({
      name: z.string().trim().min(1).max(180),
      yieldCount: quantitySchema,
      items: z
        .array(z.object({ foodId: z.uuid(), quantity: quantitySchema }))
        .min(1)
        .max(50),
    })
    .parse(await c.req.json());
  return c.json(
    await mutate(
      c.req.header("Idempotency-Key"),
      "edit-saved",
      { id, ...input },
      async (db) => {
        const [m] =
          await db`SELECT id FROM saved_meal WHERE id=${id} AND user_id=${userId} AND archived_at IS NULL FOR UPDATE`;
        if (!m) throw new AppError(404, "Saved meal not found");
        for (const i of input.items) await getFood(i.foodId, db);
        await db`UPDATE saved_meal SET name=${input.name},yield_count=${input.yieldCount},updated_at=now() WHERE id=${id}`;
        await db`DELETE FROM saved_meal_item WHERE saved_meal_id=${id}`;
        for (const [position, i] of input.items.entries())
          await db`INSERT INTO saved_meal_item(saved_meal_id,food_id,quantity,position) VALUES(${id},${i.foodId},${i.quantity},${position})`;
        return { id };
      },
    ),
  );
});
app.delete("/api/saved-meals/:id", async (c) => {
  const id = z.uuid().parse(c.req.param("id"));
  const r =
    await sql`UPDATE saved_meal SET archived_at=now() WHERE id=${id} AND user_id=${userId} AND archived_at IS NULL RETURNING id`;
  if (!r.length) throw new AppError(404, "Saved meal not found");
  return c.json({ ok: true });
});
app.post("/api/saved-meals/:id/log", async (c) => {
  const id = z.uuid().parse(c.req.param("id"));
  const input = z
    .object({
      date: dateSchema,
      category: z.enum(categories),
      servings: quantitySchema.default(1),
    })
    .parse(await c.req.json());
  return c.json(
    await mutate(
      c.req.header("Idempotency-Key"),
      "log-saved",
      { id, ...input },
      (db) =>
        logSaved(id, input.date, input.category, input.servings, "ui", db),
    ),
    201,
  );
});
app.post("/api/meals", async (c) => {
  const input = mealInputSchema.parse(await c.req.json());
  return c.json(
    await mutate(c.req.header("Idempotency-Key"), "create-meal", input, (db) =>
      createMeal(input, db),
    ),
    201,
  );
});
app.patch("/api/meals/:id/items/:itemId", async (c) => {
  const id = z.uuid().parse(c.req.param("id")),
    itemId = z.uuid().parse(c.req.param("itemId"));
  const input = z
    .object({
      quantity: quantitySchema,
      version: z.number().int().positive(),
      foodId: z.uuid().optional(),
    })
    .parse(await c.req.json());
  return c.json(
    await mutate(
      c.req.header("Idempotency-Key"),
      "update-item",
      { id, itemId, ...input },
      (db) => updateLoggedItem(db, id, itemId, input),
    ),
  );
});
app.delete("/api/meals/:id/items/:itemId", async (c) => {
  const id = z.uuid().parse(c.req.param("id")),
    itemId = z.uuid().parse(c.req.param("itemId"));
  const version = z.coerce
    .number()
    .int()
    .positive()
    .parse(c.req.query("version"));
  return c.json(
    await mutate(
      c.req.header("Idempotency-Key"),
      "delete-item",
      { id, itemId, version },
      (db) => removeLoggedItem(db, id, itemId, version),
    ),
  );
});
app.delete("/api/meals/:id", async (c) => {
  const id = z.uuid().parse(c.req.param("id"));
  const version = z.coerce
    .number()
    .int()
    .positive()
    .parse(c.req.query("version"));
  return c.json(
    await mutate(
      c.req.header("Idempotency-Key"),
      "delete-meal",
      { id, version },
      async (db) => {
        await ownMeal(id, version, db);
        await db`DELETE FROM meal_log WHERE id=${id}`;
        return { ok: true };
      },
    ),
  );
});
app.post("/api/targets", async (c) => {
  const input = z
    .object({
      effectiveFromDate: dateSchema,
      calories: z.number().positive().max(20000),
      protein: z.number().min(0).max(2000).nullable(),
      carbs: z.number().min(0).max(2000).nullable(),
      fat: z.number().min(0).max(2000).nullable(),
    })
    .parse(await c.req.json());
  return c.json(
    await mutate(c.req.header("Idempotency-Key"), "set-target", input, (db) =>
      setTarget(input as Target, db),
    ),
  );
});
app.post("/api/assistant", async (c) => {
  const input = z
    .object({
      message: z.string().trim().min(1).max(4000),
      date: dateSchema,
      category: z.enum(categories),
      image: z
        .string()
        .max(7_000_000)
        .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
        .optional(),
    })
    .parse(await c.req.json());
  const result = await mutate(
    c.req.header("Idempotency-Key"),
    "assistant",
    input,
    async (db) => {
      const plan = await assistantPlan(
        input.message,
        input.date,
        input.category,
        input.image,
      );
      if (plan.action === "reply")
        return { message: plan.message, logged: false };
      if (plan.action === "update" || plan.action === "remove") {
        if (plan.action === "update")
          await updateLoggedItem(db, plan.mealId, plan.itemId, plan);
        else await removeLoggedItem(db, plan.mealId, plan.itemId, plan.version);
        return { message: plan.message, logged: true };
      }
      if (plan.action === "saved") {
        await logSaved(
          plan.savedMealId,
          input.date,
          plan.category,
          plan.servings,
          "assistant",
          db,
        );
        return { message: plan.message, logged: true };
      }
      await createMeal(
        mealInputSchema.parse({
          date: input.date,
          category: plan.category,
          name: plan.name,
          items: plan.items,
          channel: "assistant",
        }),
        db,
      );
      return { message: plan.message, logged: true };
    },
  );
  return c.json(result);
});
app.get("/api/history", async (c) => {
  const end = dateSchema.parse(c.req.query("end"));
  const rows =
    await sql`SELECT DISTINCT local_date::text AS date FROM meal_log WHERE user_id=${userId} AND local_date BETWEEN ${end}::date-6 AND ${end}::date ORDER BY date`;
  return c.json(await Promise.all(rows.map((r) => getDiary(r.date))));
});
app.route("/api", chatRoutes);
app.notFound((c) => c.json({ error: "Endpoint not found" }, 404));
