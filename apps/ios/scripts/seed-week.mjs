// Logs saved meals on the six days before today so the Insights chart has a week of data.
// Usage: node apps/ios/scripts/seed-week.mjs [http://127.0.0.1:3001]
const base = (process.argv[2] ?? "http://127.0.0.1:3001").replace(/\/$/, "");

async function api(path, body) {
  const response = await fetch(`${base}/api${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(body ? { "Idempotency-Key": crypto.randomUUID() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
const saved = await api("/saved-meals");
if (saved.length < 3) throw new Error("Seed the database first");
const plan = [
  ["breakfast", 0, 1], ["lunch", 1, 1], ["dinner", 2, 1.5],
];
for (let offset = 1; offset <= 6; offset++) {
  const day = new Date(`${today}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - offset);
  const date = day.toISOString().slice(0, 10);
  for (const [category, index, servings] of plan) {
    if (offset === 3 && category === "dinner") continue;
    const extra = offset % 2 === 0 && category === "dinner" ? 0.5 : 0;
    await api(`/saved-meals/${saved[index].id}/log`, { date, category, servings: servings + extra });
  }
}
console.log(`Logged saved meals for the six days before ${today}.`);
