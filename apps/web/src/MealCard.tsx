import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Flame,
  LoaderCircle,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  scaleNutrition,
  totalNutrition,
  type Food,
  type Meal,
  type LogItem,
} from "@caloriee/core";
import { api } from "./api";
const fmt = (n: number | null) =>
  n === null
    ? "—"
    : new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(n);
type Props = {
  mealId: string;
  meal: Meal | null | undefined;
  onUpdate: (id: string, meal: Meal | null) => void;
  onDiaryChanged: () => Promise<unknown>;
};
export function MealCard({ mealId, meal, onUpdate, onDiaryChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [foods, setFoods] = useState<Food[]>([]);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [previews, setPreviews] = useState<Record<string, number>>({});
  useEffect(() => {
    setPreviews({});
  }, [meal?.version, meal?.id]);
  async function refresh() {
    try {
      onUpdate(mealId, await api<Meal>(`/meals/${mealId}`));
    } catch (e) {
      if ((e as Error).message === "Meal not found") onUpdate(mealId, null);
      else throw e;
    }
  }
  async function mutate(operation: () => Promise<unknown>) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await operation();
      await refresh();
      await onDiaryChanged();
      setReplacing(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      await refresh().catch(() => {});
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
      setPreviews({});
    }
  }
  async function chooseReplacement(itemId: string) {
    setError("");
    try {
      const results = await api<Food[]>("/foods");
      setFoods(results);
      setQuery("");
      setReplacing(itemId);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const replaceItem = meal?.items.find((i) => i.id === replacing);
  if (meal === null)
    return (
      <section className="chat-meal-card removed" aria-label="Removed meal">
        <Check size={16} />
        <span>Removed from diary</span>
      </section>
    );
  if (!meal)
    return (
      <section className="chat-meal-card">
        <LoaderCircle size={16} className="spin" />
        Loading meal…
      </section>
    );
  const totals = totalNutrition(
    meal.items.map((i) =>
      scaleNutrition(i.snapshot.nutrition, previews[i.id] ?? i.quantity),
    ),
  );
  return (
    <section
      className={`chat-meal-card ${busy ? "is-saving" : ""}`}
      aria-label={`Logged meal: ${meal.name}`}
    >
      <header>
        <div>
          <span className="meal-card-status">
            <Check size={12} />
            Logged · {meal.category}
          </span>
          <strong>
            {meal.items.length === 1
              ? meal.items[0].snapshot.name
              : meal.name === "Logged with Caloriee"
                ? "Your meal"
                : meal.name}
          </strong>
          <span className="meal-card-date">
            {new Date(meal.localDate + "T12:00:00").toLocaleDateString(
              "en-US",
              { month: "short", day: "numeric", year: "numeric" },
            )}
          </span>
        </div>
        <button
          className="icon-button"
          disabled={busy}
          aria-label="Remove logged meal"
          title="Remove meal"
          onClick={() =>
            mutate(() =>
              api(
                `/meals/${meal.id}?version=${meal.version}`,
                undefined,
                "DELETE",
              ),
            )
          }
        >
          <Trash2 size={15} />
        </button>
      </header>
      <div className="meal-card-nutrition" aria-live="polite">
        <strong>
          <Flame size={15} />
          {fmt(totals.nutrition.calories)}{" "}
          <small>kcal{totals.incomplete.calories ? " *" : ""}</small>
        </strong>
        <span>
          P {fmt(totals.nutrition.protein)}
          {totals.incomplete.protein ? "*" : ""} g
        </span>
        <span>
          C {fmt(totals.nutrition.carbs)}
          {totals.incomplete.carbs ? "*" : ""} g
        </span>
        <span>
          F {fmt(totals.nutrition.fat)}
          {totals.incomplete.fat ? "*" : ""} g
        </span>
      </div>
      {meal.items.map((item) => (
        <IngredientEditor
          key={item.id}
          item={item}
          version={meal.version}
          disabled={busy}
          onPreview={(quantity) =>
            setPreviews((old) => ({ ...old, [item.id]: quantity }))
          }
          onCommit={async (quantity, version) =>
            mutate(() =>
              api(
                `/meals/${meal.id}/items/${item.id}`,
                { quantity, version },
                "PATCH",
              ),
            )
          }
          onReplace={() => chooseReplacement(item.id)}
          onRemove={() =>
            mutate(() =>
              api(
                `/meals/${meal.id}/items/${item.id}?version=${meal.version}`,
                undefined,
                "DELETE",
              ),
            )
          }
        />
      ))}
      {replaceItem && (
        <div className="meal-card-replace">
          <div>
            <strong>Change {replaceItem.snapshot.name}</strong>
            <button
              className="icon-button"
              aria-label="Close food replacement"
              onClick={() => setReplacing(null)}
            >
              <X size={14} />
            </button>
          </div>
          <input
            aria-label="Search replacement food"
            placeholder="Search your food library…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="meal-card-foods">
            {foods
              .filter((f) =>
                `${f.name} ${f.brand ?? ""}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((food) => (
                <button
                  key={food.id}
                  disabled={busy}
                  onClick={() =>
                    mutate(() =>
                      api(
                        `/meals/${meal.id}/items/${replaceItem.id}`,
                        {
                          foodId: food.id,
                          quantity:
                            food.unit === replaceItem.unit
                              ? replaceItem.quantity
                              : 100,
                          version: meal.version,
                        },
                        "PATCH",
                      ),
                    )
                  }
                >
                  <span>{food.emoji}</span>
                  <div>
                    <strong>{food.name}</strong>
                    <small>
                      {food.brand ?? "Generic food"}
                      {food.isDefault ? " · Your usual" : ""} ·{" "}
                      {food.unit === replaceItem.unit
                        ? "Keep quantity"
                        : `Use 100 ${food.unit}`}
                    </small>
                  </div>
                </button>
              ))}
          </div>
          <p>Changes this entry only. Your defaults stay the same.</p>
        </div>
      )}
      {error && (
        <div className="meal-card-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            onClick={() =>
              refresh()
                .then(() => setError(""))
                .catch((e) => setError(e.message))
            }
          >
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>
      )}
      <footer>
        {busy ? (
          <>
            <LoaderCircle className="spin" size={12} />
            Saving…
          </>
        ) : meal.items.some(
            (i) =>
              previews[i.id] !== undefined && previews[i.id] !== i.quantity,
          ) ? (
          <span>Preview · release to save</span>
        ) : (
          <span>Adjust amounts anytime</span>
        )}
        {Object.values(totals.incomplete).some(Boolean) && (
          <span>* Incomplete nutrition</span>
        )}
      </footer>
    </section>
  );
}
function IngredientEditor({
  item,
  version,
  disabled,
  onPreview,
  onCommit,
  onReplace,
  onRemove,
}: {
  item: LogItem;
  version: number;
  disabled: boolean;
  onPreview: (q: number) => void;
  onCommit: (q: number, version: number) => Promise<boolean>;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const [value, setValue] = useState(String(item.quantity));
  const dirty = useRef(false);
  const baseVersion = useRef(version);
  const valueRef = useRef(value);
  const saving = useRef(false);
  const latestQuantity = useRef(item.quantity);
  latestQuantity.current = item.quantity;
  useEffect(() => {
    if (!dirty.current) {
      setValue(String(item.quantity));
      valueRef.current = String(item.quantity);
    }
  }, [item.quantity, version]);
  const update = (v: string) => {
    if (!dirty.current) baseVersion.current = version;
    dirty.current = true;
    valueRef.current = v;
    setValue(v);
    const q = Number(v);
    if (Number.isFinite(q) && q > 0 && q <= 100000) onPreview(q);
  };
  const commit = async () => {
    const n = Number(valueRef.current);
    if (!dirty.current || saving.current || disabled) return;
    if (!Number.isFinite(n) || n <= 0 || n > 100000) {
      dirty.current = false;
      valueRef.current = String(item.quantity);
      setValue(String(item.quantity));
      onPreview(item.quantity);
      return;
    }
    if (n === item.quantity) {
      dirty.current = false;
      return;
    }
    saving.current = true;
    let success = false;
    try {
      success = await onCommit(n, baseVersion.current);
    } finally {
      if (!success) {
        setValue(String(latestQuantity.current));
        valueRef.current = String(latestQuantity.current);
      }
      dirty.current = false;
      saving.current = false;
    }
  };
  // Keep a convenient range without restricting exact amounts entered numerically.
  const max = Math.min(
    100000,
    Math.max(
      item.unit === "ml" ? 1000 : 300,
      Math.ceil((item.quantity * 2) / 50) * 50,
    ),
  );
  return (
    <div className="meal-card-item">
      <div className="meal-card-item-heading">
        <span>{item.snapshot.emoji}</span>
        <div>
          <strong>{item.snapshot.name}</strong>
          {item.snapshot.brand && <small>{item.snapshot.brand}</small>}
        </div>
        <button
          className="icon-button"
          disabled={disabled}
          aria-label={`Remove ${item.snapshot.name} from chat meal`}
          onClick={onRemove}
        >
          <X size={13} />
        </button>
      </div>
      <div className="meal-card-amount">
        <label>
          Amount
          <div>
            <input
              aria-label={`Chat quantity for ${item.snapshot.name}`}
              type="number"
              min="0.1"
              max="100000"
              step="any"
              disabled={disabled}
              value={value}
              onChange={(e) => update(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  dirty.current = false;
                  setValue(String(item.quantity));
                  valueRef.current = String(item.quantity);
                  onPreview(item.quantity);
                }
              }}
            />
            <span>{item.unit}</span>
          </div>
        </label>
        <button className="text-button" disabled={disabled} onClick={onReplace}>
          Change food
          <ChevronDown size={12} />
        </button>
      </div>
      <input
        className="meal-card-slider"
        aria-label={`Adjust ${item.snapshot.name} ${item.unit==='ml'?'volume':'weight'}`}
        type="range"
        min="0.1"
        max={max}
        step="0.1"
        disabled={disabled}
        value={Math.min(max, Math.max(0.1, Number(value) || 0.1))}
        onChange={(e) => update(e.target.value)}
        onPointerUp={commit}
        onBlur={commit}
        onKeyUp={(e) => {
          if (
            [
              "ArrowLeft",
              "ArrowRight",
              "ArrowUp",
              "ArrowDown",
              "Home",
              "End",
              "PageUp",
              "PageDown",
            ].includes(e.key)
          )
            void commit();
        }}
      />
      <div className="meal-card-assumptions">
        {item.quantitySource === "ai_estimated" && (
          <span title={item.quantityNotes ?? undefined}>
            Estimated quantity
            {item.quantityNotes ? ` · ${item.quantityNotes}` : ""}
          </span>
        )}
        {item.nutritionEstimated && (
          <span>
            Estimated nutrition
            {item.snapshot.source === "ai_estimate"
              ? " · Review ingredients if needed"
              : ""}
          </span>
        )}
      </div>
    </div>
  );
}
