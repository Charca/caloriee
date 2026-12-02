import {
  sql,
  userId,
  localDate,
  createMeal,
  createSavedMeal,
  setDefault,
} from "./service";
const catalog = [
  ["Greek yogurt (2%)", "Fage", "g", 73, 9.9, 3, 2, "🥣"],
  ["Banana", null, "g", 89, 1.1, 22.8, 0.3, "🍌"],
  ["Honey oat granola", "Homemade", "g", 471, 10, 64, 20, "🌾"],
  ["Mixed berries", "Frozen", "g", 50, 0.7, 12, 0.3, "🫐"],
  ["Chicken breast, grilled", null, "g", 165, 31, 0, 3.6, "🍗"],
  ["Brown rice, cooked", null, "g", 123, 2.7, 25.6, 1, "🍚"],
  ["Avocado", null, "g", 160, 2, 8.5, 14.7, "🥑"],
  ["Mixed salad greens", null, "g", 20, 2, 3, 0.3, "🥬"],
  ["Salmon, cooked", null, "g", 206, 22, 0, 12, "🍣"],
  ["Broccoli, steamed", null, "g", 35, 2.4, 7.2, 0.4, "🥦"],
  ["Olive oil", null, "g", 884, 0, 0, 100, "🫒"],
  ["Whole wheat bread", null, "g", 247, 13, 41, 4.2, "🍞"],
  ["Turkey breast", null, "g", 135, 29, 0, 1.6, "🥪"],
  ["Apple", null, "g", 52, 0.3, 13.8, 0.2, "🍎"],
  ["Oat milk, unsweetened", "Oatly", "ml", 40, 1, 6.5, 1.5, "🥛"],
  ["Egg, cooked", null, "g", 155, 13, 1.1, 11, "🥚"],
  ["Pasta, cooked", null, "g", 158, 5.8, 31, 0.9, "🍝"],
] as const;
const fid = (i: number) =>
  `10000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
let didSeed = false;
try {
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(7821352)`;
    await tx`INSERT INTO app_user(id,display_name,timezone) VALUES(${userId},'Maxi','America/Los_Angeles') ON CONFLICT DO NOTHING`;
    const existing = await tx`SELECT id FROM food WHERE id=${fid(0)}`;
    if (existing.length) {
      console.log("Seed already exists; existing diary preserved.");
      return;
    }
    for (const [
      i,
      [name, brand, unit, calories, protein, carbs, fat, emoji],
    ] of catalog.entries())
      await tx`INSERT INTO food(id,name,brand,unit,calories,protein,carbs,fat,emoji,source,nutrition_notes) VALUES(${fid(i)},${name},${brand},${unit},${calories},${protein},${carbs},${fat},${emoji},'seed','Illustrative development data; verify against your label before real use')`;
    const date = localDate("America/Los_Angeles");
    const items = (entries: [number, number][]) =>
      entries.map(([i, quantity]) => ({
        foodId: fid(i),
        quantity,
        unit: catalog[i][2],
        quantitySource: "user_provided" as const,
        quantityNotes: null,
      }));
    await createMeal(
      {
        date,
        category: "breakfast",
        name: "Yogurt, banana & a little crunch",
        items: items([
          [0, 200],
          [1, 118],
          [2, 45],
          [3, 50],
        ]),
        channel: "ui",
      },
      tx,
    );
    await createMeal(
      {
        date,
        category: "lunch",
        name: "The everyday chicken bowl",
        items: items([
          [4, 170],
          [5, 180],
          [6, 70],
          [7, 80],
          [10, 8],
        ]),
        channel: "ui",
      },
      tx,
    );
    await createMeal(
      {
        date,
        category: "dinner",
        name: "Salmon with rice & greens",
        items: items([
          [8, 140],
          [5, 130],
          [9, 120],
        ]),
        channel: "ui",
      },
      tx,
    );
    await createSavedMeal(
      {
        name: "My yogurt bowl",
        description: "Your usual bright start",
        yieldCount: 1,
        items: items([
          [0, 200],
          [1, 118],
          [2, 45],
          [3, 50],
        ]),
      },
      tx,
    );
    await createSavedMeal(
      {
        name: "Chicken power bowl",
        description: "An everyday favorite",
        yieldCount: 1,
        items: items([
          [4, 170],
          [5, 180],
          [6, 70],
          [7, 80],
        ]),
      },
      tx,
    );
    await createSavedMeal(
      {
        name: "Turkey & avocado toast",
        description: "Simple, filling, delicious",
        yieldCount: 1,
        items: items([
          [11, 80],
          [12, 100],
          [6, 50],
        ]),
      },
      tx,
    );
    await tx`INSERT INTO nutrition_target(user_id,effective_from_date,calories,protein,carbs,fat) VALUES(${userId},'2020-01-01',2300,160,250,75)`;
    didSeed = true;
    console.log("Seeded Maxi, 17 foods, today’s meals, and 3 saved meals.");
  });
  if (didSeed) {
    await setDefault("Greek yogurt", fid(0));
    await setDefault("Mixed berries", fid(3));
  }
} finally {
  await sql.end();
}
