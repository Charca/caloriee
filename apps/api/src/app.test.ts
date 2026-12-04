import { afterAll, describe, it, expect, vi } from "vitest";
import { app } from "./app";
import { sql, userId, diaryNoon } from "./service";
import { randomUUID } from "node:crypto";
vi.stubEnv("AI_API_KEY", "");
const prefix = `test-${randomUUID()}-`;
const conversationIds: string[] = [];
const foodIds: string[] = [],
  mealIds: string[] = [],
  savedIds: string[] = [];
async function request(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  key = prefix + randomUUID(),
) {
  const response = await app.request("/api" + path, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = (await response.json()) as any;
  if (data.conversationId) conversationIds.push(data.conversationId);
  return { status: response.status, data };
}
async function newFood(unit: "g" | "ml" = "g", fat: number | null = 2) {
  const { data, status } = await request("/foods", {
    name: "Integration test food",
    unit,
    nutrition: { calories: 100, protein: 10, carbs: 15, fat },
  });
  expect(status).toBe(201);
  foodIds.push(data.id);
  return data;
}
const day = "2098-07-17";
afterAll(async () => {
  vi.unstubAllGlobals();
  await sql`DELETE FROM mutation_request WHERE user_id=${userId} AND idempotency_key LIKE ${prefix + "%"}`;
  for (const id of mealIds) await sql`DELETE FROM meal_log WHERE id=${id}`;
  for (const id of savedIds) await sql`DELETE FROM saved_meal WHERE id=${id}`;
  await sql`DELETE FROM nutrition_target WHERE user_id=${userId} AND effective_from_date IN ('2098-07-16','2098-07-18')`;
  for (const id of [...foodIds].reverse()) {
    await sql`DELETE FROM food_barcode WHERE food_id=${id}`;
    await sql`DELETE FROM food WHERE id=${id}`;
  }
  for (const id of new Set(conversationIds)) {
    const runs =
      await sql`SELECT id FROM agent_run WHERE conversation_id=${id}`;
    for (const r of runs)
      await sql`DELETE FROM mutation_request WHERE idempotency_key LIKE ${"agent:" + r.id + ":%"}`;
    await sql`DELETE FROM conversation WHERE id=${id}`;
  }
  vi.unstubAllEnvs();
  await sql.end();
});
describe("PostgreSQL-backed API", () => {
  it("creates personal nutrition corrections without overwriting their source", async () => {
    const original = await newFood();
    const corrected = await request("/foods", {
      name: "Corrected integration food",
      unit: "g",
      derivedFromFoodId: original.id,
      nutrition: { calories: 200, protein: 20, carbs: 10, fat: 5 },
    });
    expect(corrected.status).toBe(201);
    foodIds.push(corrected.data.id);
    expect(corrected.data.ownerUserId).toBe(userId);
    const [row] =
      await sql`SELECT derived_from_food_id FROM food WHERE id=${corrected.data.id}`;
    expect(row.derivedFromFoodId).toBe(original.id);
    expect(
      (await sql`SELECT calories FROM food WHERE id=${original.id}`)[0]
        .calories,
    ).toBe("100");
  });
  it("replaces one logged product with a fresh snapshot", async () => {
    const original = await newFood(),
      replacement = await newFood("ml");
    const result = await request("/meals", {
      date: day,
      category: "snack",
      items: [{ foodId: original.id, quantity: 100, unit: "g" }],
    });
    mealIds.push(result.data.id);
    const meal = (await request(`/diary?date=${day}`)).data.meals.find(
      (m: any) => m.id === result.data.id,
    );
    expect(
      (
        await request(
          `/meals/${meal.id}/items/${meal.items[0].id}`,
          { foodId: replacement.id, quantity: 250, version: meal.version },
          "PATCH",
        )
      ).status,
    ).toBe(200);
    const changed = (await request(`/diary?date=${day}`)).data.meals.find(
      (m: any) => m.id === meal.id,
    );
    expect(changed.items[0].foodId).toBe(replacement.id);
    expect(changed.items[0].unit).toBe("ml");
    expect(changed.nutrition.calories).toBe(250);
  });

  it("logs through personal defaults, then edits quantity through the same assistant service", async () => {
    const before = (await request(`/diary?date=${day}`)).data.meals.map(
      (m: any) => m.id,
    );
    const response = await request("/assistant", {
      date: day,
      category: "snack",
      message: "Log 150 g of Greek yogurt and 30 g of berries",
    });
    expect(response.status).toBe(200);
    expect(response.data.logged).toBe(true);
    const diary = (await request(`/diary?date=${day}`)).data;
    const added = diary.meals.filter((m: any) => !before.includes(m.id));
    mealIds.push(...added.map((m: any) => m.id));
    expect(added.length).toBe(1);
    expect(added[0].items.length).toBe(2);
    const pref = (await request("/defaults")).data.find(
      (d: any) => d.name === "Greek yogurt",
    );
    expect(added[0].items[0].foodId).toBe(pref.foodId);
    expect(added[0].items[0].quantity).toBe(150);
    const edit = await request("/assistant", {
      date: day,
      category: "snack",
      message: "Change Greek yogurt to 175 g",
    });
    expect(edit.status).toBe(200);
    expect(edit.data.logged).toBe(true);
    const after = (await request(`/diary?date=${day}`)).data.meals.find(
      (m: any) => m.id === added[0].id,
    );
    expect(after.items[0].quantity).toBe(175);
  });
  it("declines partially recognized local-helper meals without logging anything", async () => {
    const before = (await request(`/diary?date=${day}`)).data.meals.length;
    const response = await request("/assistant", {
      date: day,
      category: "snack",
      message: "Log rice and mystery stew",
    });
    expect(response.data.logged).toBe(false);
    expect(response.data.message).toContain("Nothing was logged");
    expect((await request(`/diary?date=${day}`)).data.meals.length).toBe(
      before,
    );
  });
  it("assigns backdated occurrences at local noon through daylight saving changes", () => {
    expect(diaryNoon("2026-12-01", "America/Los_Angeles").toISOString()).toBe(
      "2026-12-01T20:00:00.000Z",
    );
    expect(diaryNoon("2026-07-01", "America/Los_Angeles").toISOString()).toBe(
      "2026-07-01T19:00:00.000Z",
    );
  });

  it("replays duplicate submissions and rejects conflicting idempotency payloads", async () => {
    const food = await newFood();
    const key = prefix + randomUUID();
    const body = {
      date: day,
      category: "snack",
      items: [{ foodId: food.id, quantity: 150, unit: "g" }],
    };
    const [a, b] = await Promise.all([
      request("/meals", body, "POST", key),
      request("/meals", body, "POST", key),
    ]);
    expect(a.status).toBe(201);
    expect(b.data.id).toBe(a.data.id);
    mealIds.push(a.data.id);
    const conflict = await request(
      "/meals",
      { ...body, category: "lunch" },
      "POST",
      key,
    );
    expect(conflict.status).toBe(409);
  });
  it("preserves snapshots after catalog changes and rejects stale updates", async () => {
    const food = await newFood();
    const logged = await request("/meals", {
      date: day,
      category: "breakfast",
      items: [{ foodId: food.id, quantity: 150, unit: "g" }],
    });
    mealIds.push(logged.data.id);
    await sql`UPDATE food SET calories=999 WHERE id=${food.id}`;
    let diary = (await request(`/diary?date=${day}`)).data;
    const meal = diary.meals.find((m: any) => m.id === logged.data.id);
    expect(meal.nutrition.calories).toBe(150);
    const path = `/meals/${meal.id}/items/${meal.items[0].id}`;
    expect(
      (await request(path, { quantity: 200, version: 1 }, "PATCH")).status,
    ).toBe(200);
    expect(
      (await request(path, { quantity: 250, version: 1 }, "PATCH")).status,
    ).toBe(409);
    diary = (await request(`/diary?date=${day}`)).data;
    expect(
      diary.meals.find((m: any) => m.id === meal.id).nutrition.calories,
    ).toBe(200);
  });
  it("rejects incompatible units and rolls back the entire log", async () => {
    const food = await newFood("ml");
    const logged = await request("/meals", {
      date: day,
      category: "lunch",
      items: [{ foodId: food.id, quantity: 100, unit: "g" }],
    });
    expect(logged.status).toBe(400);
    const records =
      await sql`SELECT id FROM meal_log WHERE local_date=${day} AND category='lunch' AND user_id=${userId}`;
    expect(records.length).toBe(0);
  });
  it("keeps missing nutrients unknown and protects another user’s foods", async () => {
    const food = await newFood("g", null);
    const logged = await request("/meals", {
      date: day,
      category: "dinner",
      items: [{ foodId: food.id, quantity: 100, unit: "g" }],
    });
    mealIds.push(logged.data.id);
    const diary = (await request(`/diary?date=${day}`)).data;
    expect(diary.incomplete.fat).toBe(true);
    const other = randomUUID();
    await sql`INSERT INTO app_user(id,display_name) VALUES(${other},'Other test user')`;
    try {
      await sql`UPDATE food SET owner_user_id=${other} WHERE id=${food.id}`;
      expect(
        (
          await request("/meals", {
            date: day,
            category: "dinner",
            items: [{ foodId: food.id, quantity: 100, unit: "g" }],
          })
        ).status,
      ).toBe(404);
    } finally {
      await sql`UPDATE food SET owner_user_id=${userId} WHERE id=${food.id}`;
      await sql`DELETE FROM app_user WHERE id=${other}`;
    }
  });
  it("scales saved meals and does not change previously logged copies", async () => {
    const food = await newFood();
    const saved = (
      await request("/saved-meals", {
        name: "Test recipe",
        yieldCount: 2,
        items: [{ foodId: food.id, quantity: 400 }],
      })
    ).data;
    savedIds.push(saved.id);
    const logged = (
      await request(`/saved-meals/${saved.id}/log`, {
        date: day,
        category: "snack",
        servings: 0.5,
      })
    ).data;
    mealIds.push(logged.id);
    expect(
      (
        await request(
          `/saved-meals/${saved.id}`,
          {
            name: "Revised test recipe",
            yieldCount: 2,
            items: [{ foodId: food.id, quantity: 800 }],
          },
          "PATCH",
        )
      ).status,
    ).toBe(200);
    const diary = (await request(`/diary?date=${day}`)).data;
    expect(
      diary.meals.find((m: any) => m.id === logged.id).items[0].quantity,
    ).toBe(100);
  });
  it("selects effective-dated targets without rewriting earlier days", async () => {
    for (const [effectiveFromDate, calories] of [
      ["2098-07-16", 2000],
      ["2098-07-18", 2200],
    ] as const)
      expect(
        (
          await request("/targets", {
            effectiveFromDate,
            calories,
            protein: null,
            carbs: null,
            fat: null,
          })
        ).status,
      ).toBe(200);
    expect((await request("/diary?date=2098-07-17")).data.target.calories).toBe(
      2000,
    );
    expect((await request("/diary?date=2098-07-19")).data.target.calories).toBe(
      2200,
    );
  });
  it("normalizes and durably imports an Open Food Facts barcode result", async () => {
    vi.stubEnv("OFF_MODE", "hybrid");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              status: 1,
              product: {
                code: "9999999999999",
                product_name: "Barcode test product",
                brands: "Test",
                nutrition_data_per: "100g",
                nutriments: {
                  "energy-kcal_100g": 125,
                  proteins_100g: 8,
                  carbohydrates_100g: 12,
                  fat_100g: 4,
                },
              },
            }),
            { status: 200 },
          ),
      ),
    );
    try {
      const lookup = await request("/foods/barcode/9999999999999");
      expect(lookup.status).toBe(200);
      const imported = await request("/foods/import", lookup.data.candidate);
      expect(imported.status).toBe(201);
      foodIds.push(imported.data.id);
      expect(imported.data.nutrition.calories).toBe(125);
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw new Error("offline");
        }),
      );
      const cached = await request("/foods/barcode/9999999999999");
      expect(cached.status).toBe(200);
      expect(cached.data.food.id).toBe(imported.data.id);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("searches and imports the local OFF catalog without contacting the network", async () => {
    vi.stubEnv("OFF_MODE", "local");
    const fetch = vi.fn(() => {
      throw new Error("Network must not be used");
    });
    vi.stubGlobal("fetch", fetch);
    const barcode = "9999999999998";
    try {
      await sql`INSERT INTO off_catalog(barcode,name,brand,unit,calories,protein,carbs,fat)
        VALUES(${barcode},'CalorieeFixture Cocoa','Fixture Brand','ml',42,null,5,0)`;
      const result = await request(
        "/foods/search?provider=open_food_facts&q=calorieefixture%20cocoa",
      );
      expect(result.status).toBe(200);
      expect(result.data).toHaveLength(1);
      expect(result.data[0]).toMatchObject({
        barcode,
        unit: "ml",
        sourceLicense: "ODbL-1.0",
        nutrition: { calories: 42, protein: null, carbs: 5, fat: 0 },
      });
      const lookup = await request(`/foods/barcode/${barcode}`);
      expect(lookup.data.candidate).toEqual(result.data[0]);
      const imported = await request("/foods/import", lookup.data.candidate);
      expect(imported.status).toBe(201);
      foodIds.push(imported.data.id);
      expect(imported.data.nutrition.protein).toBeNull();
      expect((await request(`/foods/barcode/${barcode}`)).data.food.id).toBe(
        imported.data.id,
      );
      expect(
        (
          await request(
            "/foods/search?provider=open_food_facts&q=calorieenomatch",
          )
        ).data,
      ).toEqual([]);
      expect((await request("/foods/barcode/9999999999997")).status).toBe(404);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await sql`DELETE FROM off_catalog WHERE barcode=${barcode}`;
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it("reports provider DNS failures without exposing the API key", async () => {
    vi.stubEnv("USDA_API_KEY", "private-test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
      }),
    );
    try {
      const result = await request(
        "/foods/search?provider=usda&q=dnsfailurefixture",
      );
      expect(result.status).toBe(502);
      expect(result.data.error).toContain("Cannot resolve api.nal.usda.gov");
      expect(result.data.error).not.toContain("private-test-key");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it("validates dates and quantities before mutation", async () => {
    expect((await request("/diary?date=2026-02-30")).status).toBe(400);
    expect(
      (await request("/meals", { date: day, category: "snack", items: [] }))
        .status,
    ).toBe(400);
  });
});
