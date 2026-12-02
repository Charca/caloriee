import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Home,
  ChartNoAxesColumn,
  Utensils,
  BookOpen,
  Settings,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  X,
  Search,
  ScanBarcode,
  PenLine,
  Sparkles,
  Camera,
  Send,
  Flame,
  Layers,
  Target,
  Play,
  Check,
  Trash2,
  Bookmark,
  Sun,
  Moon,
  LoaderCircle,
  ArrowUpRight,
  Leaf,
  CalendarDays,
  Image as ImageIcon,
  Info,
  MoreHorizontal,
  BicepsFlexed,
  Wheat,
  Droplet,
  RefreshCw,
} from "lucide-react";
import {
  categories,
  localDate,
  nutrientKeys,
  scaleNutrition,
  totalNutrition,
  type Diary,
  type Food,
  type SavedMeal,
  type Category,
  type Meal,
  type LogItem,
  type Nutrition,
} from "@caloriee/core";
import { api } from "./api";
import { Mascot } from "./Mascot";
import "./styles.css";
type View = "home" | "insights" | "foods" | "saved" | "settings";
type Modal = "add" | "goal" | "save" | "default" | "credits" | null;
type CartItem = { food: Food; quantity: number };
const round = (n: number | null | undefined) =>
  Math.round(n ?? 0).toLocaleString();
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const photos: Record<string, string> = {
  breakfast: "/images/breakfast.jpg",
  lunch: "/images/salad.jpg",
  dinner: "/images/salmon.jpg",
};
function Button({
  children,
  onClick,
  className = "",
  disabled = false,
  type = "button",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      className={`button ${className}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
function IconButton({
  label,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...props}
      type="button"
      className={`icon-button ${props.className ?? ""}`}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}
function ModalShell({
  title: heading,
  subtitle,
  children,
  onClose,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    return () => ref.current?.close();
  }, []);
  return (
    <dialog
      className="modal"
      ref={ref}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-heading">
        <div>
          <h2>{heading}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <IconButton label="Close dialog" onClick={onClose}>
          <X size={20} />
        </IconButton>
      </div>
      {children}
    </dialog>
  );
}
function Quantity({
  item,
  onSave,
}: {
  item: LogItem;
  onSave: (n: number) => Promise<boolean>;
}) {
  const [value, setValue] = useState(String(item.quantity));
  const [saving, setSaving] = useState(false);
  useEffect(() => setValue(String(item.quantity)), [item.quantity]);
  return (
    <label className={`quantity ${saving ? "saving" : ""}`}>
      <input
        aria-label={`Quantity for ${item.snapshot.name}`}
        type="number"
        min="0.1"
        step="any"
        value={value}
        disabled={saving}
        onChange={(e) => setValue(e.target.value)}
        onBlur={async () => {
          if (Number(value) === item.quantity) return;
          if (!Number.isFinite(Number(value)) || Number(value) <= 0) {
            setValue(String(item.quantity));
            return;
          }
          setSaving(true);
          try {
            const success = await onSave(Number(value));
            if (!success) setValue(String(item.quantity));
          } finally {
            setSaving(false);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <span>{item.unit}</span>
    </label>
  );
}
function App() {
  const [date, setDate] = useState(localDate("America/Los_Angeles"));
  const [view, setView] = useState<View>("home");
  const [diary, setDiary] = useState<Diary | null>(null);
  const [foods, setFoods] = useState<Food[]>([]);
  const [saved, setSaved] = useState<SavedMeal[]>([]);
  const [history, setHistory] = useState<Diary[]>([]);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [theme, setTheme] = useState(
    () => localStorage.getItem("caloriee-theme") ?? "light",
  );
  const [category, setCategory] = useState<Category>("snack");
  const [expanded, setExpanded] = useState<string[]>(["breakfast"]);
  const [foodQuery, setFoodQuery] = useState("");
  const [addTab, setAddTab] = useState<"search" | "barcode" | "manual">(
    "search",
  );
  const [cart, setCart] = useState<CartItem[]>([]);
  const [search, setSearch] = useState("");
  const [provider, setProvider] = useState("local");
  const [results, setResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [foodFormInitial, setFoodFormInitial] = useState<Food | null>(null);
  const [selectedFood, setSelectedFood] = useState<Food | null>(null);
  const [concept, setConcept] = useState("");
  const [saveSource, setSaveSource] = useState<Meal | null>(null);
  const [editingSaved, setEditingSaved] = useState<SavedMeal | null>(null);
  const [replacing, setReplacing] = useState<{
    meal: Meal;
    item: LogItem;
  } | null>(null);
  const [draft, setDraft] = useState("");
  const [chat, setChat] = useState<
    { role: "user" | "assistant"; text: string }[]
  >([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatImage, setChatImage] = useState<string>();
  const [chatOpen, setChatOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const chatBottom = useRef<HTMLDivElement>(null);
  const [savedServings, setSavedServings] = useState<Record<string, number>>(
    {},
  );
  const notify = (text: string) => setToast(text);
  const dateRef = useRef(date);
  dateRef.current = date;
  const refresh = async () => {
    const [d, f, s] = await Promise.all([
      api<Diary>(`/diary?date=${date}`),
      api<Food[]>("/foods"),
      api<SavedMeal[]>("/saved-meals"),
    ]);
    if (d.date === dateRef.current) setDiary(d);
    setFoods(f);
    setSaved(s);
    return d;
  };
  useEffect(() => {
    let alive = true;
    setInitialLoading(true);
    Promise.all([
      api<Diary>(`/diary?date=${date}`),
      api<Food[]>("/foods"),
      api<SavedMeal[]>("/saved-meals"),
    ])
      .then(([d, f, s]) => {
        if (alive) {
          setDiary(d);
          setFoods(f);
          setSaved(s);
          setError("");
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setInitialLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [date]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("caloriee-theme", theme);
  }, [theme]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (view === "insights")
      api<Diary[]>(`/history?end=${date}`)
        .then(setHistory)
        .catch((e) => setError(e.message));
  }, [view, date, diary]);
  useEffect(() => {
    chatBottom.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }, [chat, chatBusy]);
  useEffect(() => {
    if (provider === "local")
      setResults(
        foods.filter((f) =>
          `${f.name} ${f.brand ?? ""}`
            .toLowerCase()
            .includes(search.toLowerCase()),
        ),
      );
    else setResults([]);
  }, [search, provider, foods]);
  const perform = async (fn: () => Promise<unknown>, success?: string) => {
    setError("");
    setBusy(true);
    try {
      await fn();
      await refresh();
      if (success) notify(success);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const openAdd = (cat: Category = "snack", tab: typeof addTab = "search") => {
    setFoodFormInitial(null);
    setReplacing(null);
    setCategory(cat);
    setAddTab(tab);
    setCart([]);
    setSearch("");
    setProvider("local");
    setError("");
    setModal("add");
  };
  const shiftDate = (days: number) => {
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() + days);
    setDate(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    );
  };
  const addToCart = (food: Food) => {
    setCart((old) =>
      replacing
        ? [
            {
              food,
              quantity:
                food.unit === replacing.item.unit
                  ? replacing.item.quantity
                  : 100,
            },
          ]
        : old.some((i) => i.food.id === food.id)
          ? old
          : [...old, { food, quantity: 100 }],
    );
  };
  const searchRemote = async () => {
    if (search.trim().length < 2) return;
    setSearching(true);
    setError("");
    try {
      setResults(
        await api(
          `/foods/search?provider=${provider}&q=${encodeURIComponent(search)}`,
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };
  const selectResult = async (result: any) => {
    if (result.id) {
      addToCart(result);
      return;
    }
    setSearching(true);
    try {
      const food = await api<Food>("/foods/import", result);
      addToCart(food);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };
  const lookupBarcode = async () => {
    setSearching(true);
    setError("");
    try {
      const data = await api(`/foods/barcode/${encodeURIComponent(barcode)}`);
      if (data.food) addToCart(data.food);
      else setResults([data.candidate]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };
  const logCart = async () => {
    const success = await perform(
      () =>
        replacing
          ? api(
              `/meals/${replacing.meal.id}/items/${replacing.item.id}`,
              {
                foodId: cart[0].food.id,
                quantity: cart[0].quantity,
                version: replacing.meal.version,
              },
              "PATCH",
            )
          : api("/meals", {
              date,
              category,
              items: cart.map((i) => ({
                foodId: i.food.id,
                quantity: i.quantity,
                unit: i.food.unit,
              })),
            }),
      replacing ? "Ingredient replaced" : "Added to your diary",
    );
    if (success) setModal(null);
  };
  const logSaved = async (m: SavedMeal) => {
    await perform(
      () =>
        api(`/saved-meals/${m.id}/log`, {
          date,
          category,
          servings: savedServings[m.id] ?? 1,
        }),
      `${m.name} added to ${category}`,
    );
  };
  const sendChat = async (text = draft) => {
    if (!text.trim() || chatBusy) return;
    setChat((prev) => [...prev, { role: "user", text }]);
    setDraft("");
    setChatBusy(true);
    const image = chatImage;
    setChatImage(undefined);
    try {
      const result = await api("/assistant", {
        message: text,
        date,
        category,
        ...(image ? { image } : {}),
      });
      setChat((prev) => [...prev, { role: "assistant", text: result.message }]);
      if (result.logged) {
        await refresh();
        setExpanded([...categories]);
      }
    } catch (e) {
      setChat((prev) => [
        ...prev,
        { role: "assistant", text: (e as Error).message },
      ]);
    } finally {
      setChatBusy(false);
    }
  };
  const photo = () => {
    setChatOpen(true);
    fileRef.current?.click();
  };
  const showDefault = (food: Food) => {
    setSelectedFood(food);
    setConcept(food.concept ?? food.name.replace(/\s*\([^)]*\)/g, ""));
    setModal("default");
  };
  const actual = diary?.totals.calories ?? 0;
  const goal = diary?.target?.calories;
  const percentage = goal ? Math.round((actual / goal) * 100) : 0;
  const remaining = goal === undefined || goal === null ? null : goal - actual;
  const today =
    date === localDate(diary?.user.timezone ?? "America/Los_Angeles");
  const dateLabel = new Date(date + "T12:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const renderError = () =>
    error && (
      <div className="error" role="alert">
        <Info size={17} />
        <span>{error}</span>
        <IconButton label="Dismiss error" onClick={() => setError("")}>
          <X size={16} />
        </IconButton>
      </div>
    );
  return (
    <div className="app-shell">
      <aside className="rail">
        <a
          className="brand-mark"
          href="#"
          aria-label="Caloriee home"
          onClick={(e) => {
            e.preventDefault();
            setView("home");
          }}
        >
          <img src="/favicon.svg" alt="" />
        </a>
        <nav>
          {(
            [
              { id: "home", icon: Home, label: "Overview" },
              { id: "insights", icon: ChartNoAxesColumn, label: "Insights" },
              { id: "foods", icon: Utensils, label: "Food library" },
              { id: "saved", icon: BookOpen, label: "Saved meals" },
            ] as const
          ).map((n) => (
            <button
              key={n.id}
              title={n.label}
              aria-label={n.label}
              aria-current={view === n.id ? "page" : undefined}
              className={`nav-button ${view === n.id ? "active" : ""}`}
              onClick={() => setView(n.id)}
            >
              <n.icon size={23} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="rail-bottom">
          <IconButton
            label={
              theme === "light" ? "Switch to dark mode" : "Switch to light mode"
            }
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          >
            {theme === "light" ? <Moon size={21} /> : <Sun size={21} />}
          </IconButton>
          <button
            className={`nav-button ${view === "settings" ? "active" : ""}`}
            aria-label="Settings"
            title="Settings"
            onClick={() => setView("settings")}
          >
            <Settings size={23} />
            <span>Settings</span>
          </button>
          <div className="avatar" title="Maxi · Test account">
            M<span />
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="date-navigation">
            <IconButton label="Previous day" onClick={() => shiftDate(-1)}>
              <ChevronLeft size={18} />
            </IconButton>
            <IconButton label="Next day" onClick={() => shiftDate(1)}>
              <ChevronRight size={18} />
            </IconButton>
            <label className="date-picker">
              <span>
                {today ? "Today, " : ""}
                {dateLabel}
              </span>
              <ChevronDown size={17} />
              <input
                aria-label="Diary date"
                type="date"
                value={date}
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value);
                }}
              />
            </label>
          </div>
          <div className="top-actions">
            <span className="test-badge">Personal workspace</span>
            <Button className="goal-button" onClick={() => setModal("goal")}>
              <Target size={16} />
              <span>Daily goals</span>
            </Button>
          </div>
        </header>
        {renderError()}
        {initialLoading && !diary ? (
          <div className="loading-screen">
            <LoaderCircle className="spin" />
            <p>Getting your day ready…</p>
          </div>
        ) : !diary ? (
          <div className="empty-state">
            <Mascot />
            <h2>Let's get things ready</h2>
            <p>Start the API and seed the database to open your diary.</p>
            <Button onClick={() => window.location.reload()}>
              <RefreshCw size={16} />
              Try again
            </Button>
          </div>
        ) : (
          <>
            <section className="page-heading">
              <div>
                <div className="eyebrow">
                  {view === "home"
                    ? "A LITTLE BETTER, EVERY DAY"
                    : view === "foods"
                      ? "YOUR EVERYDAY INGREDIENTS"
                      : view === "saved"
                        ? "GOOD FOOD, ON REPEAT"
                        : view === "insights"
                          ? "THE BIGGER PICTURE"
                          : "MAKE IT YOURS"}
                </div>
                <h1>
                  {view === "home"
                    ? `Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 18 ? "afternoon" : "evening"}, ${diary.user.displayName}`
                    : view === "foods"
                      ? "Your food library"
                      : view === "saved"
                        ? "Your saved meals"
                        : view === "insights"
                          ? "A week of nourishment"
                          : "Your preferences"}
                  {view === "home" && <span className="wave">✳</span>}
                </h1>
                <p>
                  {view === "home"
                    ? "A little clarity for your everyday nutrition."
                    : view === "foods"
                      ? "Your usual brands. Your exact nutrition. Less guesswork."
                      : view === "saved"
                        ? "The combinations you love, ready whenever you are."
                        : view === "insights"
                          ? "Small, consistent steps add up. Here’s your last seven days."
                          : "A few things to help Caloriee feel like you."}
                </p>
              </div>
              {view === "home" ? (
                <div className="heading-note">
                  <span className="tiny-spark">✦</span>
                  <span>
                    Make room for
                    <br />
                    <strong>feeling good.</strong>
                  </span>
                </div>
              ) : null}
            </section>
            {view === "home" && (
              <>
                <div className="summary-grid">
                  <section className="card calorie-card">
                    <div className="card-topline">
                      <span>
                        <Flame size={17} />
                        Daily energy
                      </span>
                      <span className="muted-label">kcal</span>
                    </div>
                    <div className="calorie-content">
                      <div className="calorie-ring">
                        <svg viewBox="0 0 180 180">
                          <defs>
                            <linearGradient
                              id="progress"
                              x1="0"
                              y1="0"
                              x2="180"
                              y2="180"
                            >
                              <stop stopColor="#d294f5" />
                              <stop offset="1" stopColor="#8853f0" />
                            </linearGradient>
                          </defs>
                          <circle
                            cx="90"
                            cy="90"
                            r="76"
                            className="ring-track"
                          />
                          <circle
                            cx="90"
                            cy="90"
                            r="76"
                            stroke="url(#progress)"
                            className="ring-fill"
                            strokeDasharray={`${(Math.min(percentage, 100) / 100) * 477.52} 477.52`}
                          />
                        </svg>
                        <div className="ring-text">
                          <Flame size={24} />
                          <strong>{round(actual)}</strong>
                          <span>
                            {diary.incomplete.calories
                              ? "known kcal"
                              : goal
                                ? `of ${round(goal)} kcal`
                                : "kcal logged"}
                          </span>
                        </div>
                      </div>
                      <div className="calorie-detail">
                        <strong>
                          {remaining === null
                            ? "—"
                            : round(Math.abs(remaining))}
                          <small> kcal</small>
                        </strong>
                        <p>
                          {remaining === null
                            ? "Set a daily goal"
                            : remaining >= 0
                              ? "remaining today"
                              : "above your goal"}
                        </p>
                        {goal && (
                          <span className="pill">{percentage}% of goal</span>
                        )}
                        <span className="detail-caption">
                          A little balance goes a long way.
                        </span>
                      </div>
                    </div>
                  </section>
                  <section className="card macro-card">
                    <div className="card-topline">
                      <span>
                        <Layers size={18} />
                        Your macros
                      </span>
                      <span className="muted-label">Today</span>
                    </div>
                    <div className="macro-list">
                      {(
                        [
                          {
                            key: "protein",
                            label: "Protein",
                            icon: BicepsFlexed,
                            color: "purple",
                          },
                          {
                            key: "carbs",
                            label: "Carbs",
                            icon: Wheat,
                            color: "orange",
                          },
                          {
                            key: "fat",
                            label: "Fat",
                            icon: Droplet,
                            color: "blue",
                          },
                        ] as const
                      ).map((n) => {
                        const current = diary.totals[n.key] ?? 0,
                          target = diary.target?.[n.key];
                        const percent = target
                          ? Math.round((current / target) * 100)
                          : 0;
                        return (
                          <div className={`macro-row ${n.color}`} key={n.key}>
                            <span className="macro-icon">
                              <n.icon size={20} />
                            </span>
                            <div className="macro-info">
                              <div>
                                <strong>{n.label}</strong>
                                <span>
                                  <b>{round(current)} g</b>
                                  {target !== null && target !== undefined && (
                                    <> / {round(target)} g</>
                                  )}
                                  {diary.incomplete[n.key] ? " *" : ""}
                                </span>
                              </div>
                              <div className="macro-track">
                                <span
                                  style={{
                                    width: `${Math.min(percent, 100)}%`,
                                  }}
                                />
                              </div>
                            </div>
                            <span className="macro-percent">
                              {target ? `${percent}%` : "—"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="macro-foot">
                      <Leaf size={13} />
                      {Object.values(diary.incomplete).some(Boolean)
                        ? "* Known subtotals; some nutrition is missing."
                        : "Nourishment, in all the right proportions."}
                    </div>
                  </section>
                </div>
                <div className="diary-grid">
                  <section className="card meals-card">
                    <div className="section-heading">
                      <h2>
                        <Utensils size={20} />
                        Your meals
                      </h2>
                      <Button
                        className="soft small-button"
                        onClick={() => openAdd()}
                      >
                        <Plus size={17} />
                        Add food
                      </Button>
                    </div>
                    <div className="meal-groups">
                      {categories.map((cat) => {
                        const meals = diary.meals.filter(
                          (m) => m.category === cat,
                        );
                        const total = totalNutrition(
                          meals.map((m) => m.nutrition),
                        ).nutrition.calories;
                        const isOpen = expanded.includes(cat);
                        return (
                          <div
                            className={`meal-group ${isOpen ? "expanded" : ""}`}
                            key={cat}
                          >
                            <button
                              className="meal-group-heading"
                              aria-expanded={isOpen}
                              onClick={() =>
                                setExpanded((old) =>
                                  isOpen
                                    ? old.filter((c) => c !== cat)
                                    : [...old, cat],
                                )
                              }
                            >
                              <div className={`meal-photo ${cat}`}>
                                {photos[cat] ? (
                                  <img src={photos[cat]} alt="" />
                                ) : (
                                  <span>🍎</span>
                                )}
                              </div>
                              <div>
                                <strong>
                                  {cat === "snack" ? "Snacks" : title(cat)}
                                </strong>
                                <span>
                                  {meals.length
                                    ? `${round(total)} kcal`
                                    : "A little room for something good"}
                                </span>
                              </div>
                              <ChevronDown size={18} />
                            </button>
                            {isOpen && (
                              <div className="meal-items">
                                {meals.map((m) => (
                                  <div key={m.id} className="logged-meal">
                                    {meals.length > 1 && (
                                      <div className="meal-name">{m.name}</div>
                                    )}
                                    {m.items.map((i) => (
                                      <div className="food-row" key={i.id}>
                                        <span className="food-emoji">
                                          {i.snapshot.emoji}
                                        </span>
                                        <div className="food-name">
                                          <button
                                            className="ingredient-name"
                                            title="Replace this food"
                                            onClick={() => {
                                              openAdd(m.category);
                                              setReplacing({
                                                meal: m,
                                                item: i,
                                              });
                                            }}
                                          >
                                            {i.snapshot.name}
                                          </button>
                                          {(i.quantitySource ===
                                            "ai_estimated" ||
                                            i.nutritionEstimated) && (
                                            <span className="estimate-label">
                                              {i.nutritionEstimated
                                                ? "Nutrition estimate"
                                                : "Quantity estimate"}
                                            </span>
                                          )}
                                        </div>
                                        <Quantity
                                          item={i}
                                          onSave={async (quantity) => {
                                            return await perform(() =>
                                              api(
                                                `/meals/${m.id}/items/${i.id}`,
                                                {
                                                  quantity,
                                                  version: m.version,
                                                },
                                                "PATCH",
                                              ),
                                            );
                                          }}
                                        />
                                        <span className="item-calories">
                                          {i.nutrition.calories === null
                                            ? "—"
                                            : round(i.nutrition.calories)}{" "}
                                          <small>kcal</small>
                                        </span>
                                        <IconButton
                                          label={`Remove ${i.snapshot.name}`}
                                          disabled={busy}
                                          className="item-delete"
                                          onClick={() =>
                                            perform(
                                              () =>
                                                api(
                                                  `/meals/${m.id}/items/${i.id}?version=${m.version}`,
                                                  undefined,
                                                  "DELETE",
                                                ),
                                              "Food removed",
                                            )
                                          }
                                        >
                                          <X size={14} />
                                        </IconButton>
                                      </div>
                                    ))}
                                    <div className="meal-footer">
                                      <button
                                        className="text-button"
                                        onClick={() => {
                                          setEditingSaved(null);
                                          setSaveSource(m);
                                          setModal("save");
                                        }}
                                      >
                                        <Bookmark size={13} />
                                        Save this meal
                                      </button>
                                      <button
                                        className="text-button subtle"
                                        disabled={busy}
                                        onClick={() =>
                                          perform(
                                            () =>
                                              api(
                                                `/meals/${m.id}?version=${m.version}`,
                                                undefined,
                                                "DELETE",
                                              ),
                                            "Meal removed",
                                          )
                                        }
                                      >
                                        <Trash2 size={12} />
                                        Remove
                                      </button>
                                    </div>
                                  </div>
                                ))}
                                <button
                                  className="add-to-meal"
                                  onClick={() => openAdd(cat)}
                                >
                                  <Plus size={14} />
                                  Add to {cat === "snack" ? "snacks" : cat}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                  <div className="side-stack">
                    <section className="card saved-card">
                      <div className="section-heading">
                        <h2>
                          <BookOpen size={19} />
                          Saved meals
                        </h2>
                        <span className="count">{saved.length}</span>
                      </div>
                      {saved.slice(0, 3).map((m, i) => (
                        <div className="saved-row" key={m.id}>
                          <div className="saved-photo">
                            <img
                              src={
                                i === 0
                                  ? "/images/breakfast.jpg"
                                  : "/images/salad.jpg"
                              }
                              alt=""
                            />
                          </div>
                          <div>
                            <strong>{m.name}</strong>
                            <span>
                              {round(m.nutrition.calories)} kcal <i>·</i>{" "}
                              {round(m.nutrition.protein)} g protein
                            </span>
                          </div>
                          <IconButton
                            label={`Log ${m.name}`}
                            disabled={busy}
                            onClick={() => logSaved(m)}
                          >
                            <Play size={13} />
                          </IconButton>
                        </div>
                      ))}
                      {!saved.length && (
                        <p className="empty-copy">
                          Save a meal from your diary to find it here.
                        </p>
                      )}
                      <Button
                        className="outline full"
                        onClick={() => setView("saved")}
                      >
                        View all meals
                        <ChevronRight size={15} />
                      </Button>
                    </section>
                    <section className="card quick-card">
                      <div className="section-heading">
                        <h2>
                          <Sparkles size={19} />A little shortcut
                        </h2>
                      </div>
                      <div className="quick-actions">
                        <button onClick={photo}>
                          <Camera size={21} />
                          <span>Photo</span>
                        </button>
                        <button onClick={() => openAdd("snack", "barcode")}>
                          <ScanBarcode size={21} />
                          <span>Barcode</span>
                        </button>
                        <button onClick={() => openAdd()}>
                          <Search size={21} />
                          <span>Search</span>
                        </button>
                        <button onClick={() => openAdd("snack", "manual")}>
                          <PenLine size={21} />
                          <span>Manual</span>
                        </button>
                      </div>
                    </section>
                    <div className="gentle-note">
                      <span>✦</span>
                      <p>
                        Progress is a practice.
                        <br />
                        <strong>Not a perfect number.</strong>
                      </p>
                    </div>
                  </div>
                </div>
                <footer className="main-footer">
                  <span>
                    <Leaf size={13} />A little more mindful, one meal at a time.
                  </span>
                  <button onClick={() => setModal("credits")}>
                    Food data & credits
                    <ArrowUpRight size={12} />
                  </button>
                </footer>
              </>
            )}
            {view === "foods" && (
              <section className="card library-card">
                <div className="library-toolbar">
                  <div className="search-field">
                    <Search size={18} />
                    <input
                      aria-label="Filter food library"
                      placeholder="Find an ingredient or brand…"
                      value={foodQuery}
                      onChange={(e) => setFoodQuery(e.target.value)}
                    />
                  </div>
                  <Button
                    className="primary"
                    onClick={() => openAdd("snack", "manual")}
                  >
                    <Plus size={16} />
                    New food
                  </Button>
                </div>
                <div className="food-library">
                  {foods
                    .filter((f) =>
                      `${f.name} ${f.brand ?? ""}`
                        .toLowerCase()
                        .includes(foodQuery.toLowerCase()),
                    )
                    .map((f) => (
                      <div className="library-row" key={f.id}>
                        <div className="food-tile">{f.emoji}</div>
                        <div className="library-info">
                          <strong>
                            {f.name}
                            {f.isDefault && (
                              <span className="default-badge">
                                <Check size={11} />
                                Your usual
                              </span>
                            )}
                          </strong>
                          <span>
                            {f.brand ?? "Generic food"} ·{" "}
                            {f.source === "seed"
                              ? "Sample data"
                              : f.source.replaceAll("_", " ")}{" "}
                            · per 100 {f.unit}
                          </span>
                        </div>
                        <div className="library-nutrition">
                          <b>
                            {f.nutrition.calories === null
                              ? "—"
                              : round(f.nutrition.calories)}
                          </b>
                          <span>kcal</span>
                        </div>
                        <IconButton
                          label={`Correct nutrition for ${f.name}`}
                          onClick={() => {
                            openAdd("snack", "manual");
                            setFoodFormInitial(f);
                          }}
                        >
                          <PenLine size={16} />
                        </IconButton>
                        <IconButton
                          label={`Set default for ${f.name}`}
                          onClick={() => showDefault(f)}
                        >
                          <Bookmark size={17} />
                        </IconButton>
                        <IconButton
                          label={`Add ${f.name}`}
                          onClick={() => {
                            openAdd();
                            setCart([{ food: f, quantity: 100 }]);
                          }}
                        >
                          <Plus size={18} />
                        </IconButton>
                      </div>
                    ))}
                </div>
                {!foods.filter((f) =>
                  `${f.name} ${f.brand ?? ""}`
                    .toLowerCase()
                    .includes(foodQuery.toLowerCase()),
                ).length && (
                  <div className="empty-state compact">
                    <Search />
                    <h3>No foods found</h3>
                    <p>Try another search or add your own food.</p>
                  </div>
                )}
              </section>
            )}
            {view === "saved" && (
              <>
                <div className="saved-toolbar">
                  <label className="inline-select">
                    Log to
                    <select
                      aria-label="Saved meal category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as Category)}
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {title(c)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    className="primary"
                    onClick={() => {
                      setEditingSaved(null);
                      setSaveSource(null);
                      setCart([]);
                      setModal("save");
                    }}
                  >
                    <Plus size={16} />
                    Create saved meal
                  </Button>
                </div>
                <div className="saved-grid">
                  {saved.map((m, i) => (
                    <section className="card saved-detail" key={m.id}>
                      <div className="saved-detail-image">
                        <img
                          src={
                            i === 0
                              ? "/images/breakfast.jpg"
                              : "/images/salad.jpg"
                          }
                          alt=""
                        />
                        <span>
                          {m.yieldCount} serving{m.yieldCount !== 1 ? "s" : ""}{" "}
                          per recipe
                        </span>
                      </div>
                      <div className="saved-detail-content">
                        <h2>{m.name}</h2>
                        <p>{m.description ?? "A favorite worth keeping."}</p>
                        <div className="nutrition-chips">
                          <span>
                            <Flame size={13} />
                            {round(m.nutrition.calories)} kcal
                          </span>
                          <span>{round(m.nutrition.protein)} g protein</span>
                        </div>
                        <ul>
                          {m.items.map((i) => (
                            <li key={i.foodId}>
                              <span>
                                {i.food.emoji} {i.food.name}
                              </span>
                              <b>
                                {i.quantity} {i.food.unit}
                              </b>
                            </li>
                          ))}
                        </ul>
                        <div className="saved-log-controls">
                          <label>
                            Servings
                            <input
                              type="number"
                              min="0.1"
                              step="0.5"
                              value={savedServings[m.id] ?? 1}
                              onChange={(e) =>
                                setSavedServings({
                                  ...savedServings,
                                  [m.id]: Number(e.target.value),
                                })
                              }
                            />
                          </label>
                          <Button
                            className="primary"
                            disabled={busy || !(savedServings[m.id] ?? 1)}
                            onClick={() => logSaved(m)}
                          >
                            <Plus size={15} />
                            Log meal
                          </Button>
                          <IconButton
                            label={`Edit ${m.name}`}
                            onClick={() => {
                              setEditingSaved(m);
                              setSaveSource(null);
                              setCart(
                                m.items.map((i) => ({
                                  food: i.food,
                                  quantity: i.quantity,
                                })),
                              );
                              setModal("save");
                            }}
                          >
                            <PenLine size={16} />
                          </IconButton>
                          <IconButton
                            label={`Archive ${m.name}`}
                            onClick={() =>
                              perform(
                                () =>
                                  api(
                                    `/saved-meals/${m.id}`,
                                    undefined,
                                    "DELETE",
                                  ),
                                "Meal archived",
                              )
                            }
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
                      </div>
                    </section>
                  ))}
                </div>
                {!saved.length && (
                  <div className="empty-state">
                    <BookOpen size={36} />
                    <h2>Your favorites belong here</h2>
                    <p>Create a saved meal, or save one from your diary.</p>
                  </div>
                )}
              </>
            )}
            {view === "insights" && (
              <>
                <div className="insights-summary">
                  <section className="card">
                    <span>Average daily energy</span>
                    <strong>
                      {round(
                        history.length
                          ? history.reduce(
                              (n, d) => n + (d.totals.calories ?? 0),
                              0,
                            ) / history.length
                          : 0,
                      )}{" "}
                      <small>kcal</small>
                    </strong>
                    <p>
                      Across {history.length} logged day
                      {history.length === 1 ? "" : "s"}
                    </p>
                  </section>
                  <section className="card">
                    <span>Average daily protein</span>
                    <strong>
                      {round(
                        history.length
                          ? history.reduce(
                              (n, d) => n + (d.totals.protein ?? 0),
                              0,
                            ) / history.length
                          : 0,
                      )}{" "}
                      <small>g</small>
                    </strong>
                    <p>Small steps, steady progress</p>
                  </section>
                </div>
                <section className="card history-card">
                  <h2>Your daily energy</h2>
                  <p className="muted">
                    Only days with logged meals appear. Incomplete nutrition is
                    marked.
                  </p>
                  <div className="history-bars">
                    {history.map((d) => (
                      <div className="history-row" key={d.date}>
                        <span>
                          {new Date(d.date + "T12:00:00").toLocaleDateString(
                            "en-US",
                            {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                            },
                          )}
                        </span>
                        <div>
                          <span
                            style={{
                              width: `${Math.min(((d.totals.calories ?? 0) / Math.max(...history.map((h) => h.totals.calories ?? 0), 1)) * 100, 100)}%`,
                            }}
                          />
                        </div>
                        <b>
                          {round(d.totals.calories)}
                          {d.incomplete.calories ? " *" : ""} kcal
                        </b>
                      </div>
                    ))}
                  </div>
                  {!history.length && (
                    <p>No meals logged in the last seven days.</p>
                  )}
                </section>
              </>
            )}
            {view === "settings" && (
              <div className="settings-stack">
                <section className="card settings-card">
                  <div>
                    <h2>Your daily goals</h2>
                    <p>A personal target to guide your day.</p>
                  </div>
                  <Button className="soft" onClick={() => setModal("goal")}>
                    <Target size={16} />
                    Edit goals
                  </Button>
                </section>
                <section className="card settings-card">
                  <div>
                    <h2>Appearance</h2>
                    <p>A lighter day or a softer evening.</p>
                  </div>
                  <Button
                    className="outline"
                    onClick={() =>
                      setTheme(theme === "light" ? "dark" : "light")
                    }
                  >
                    {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
                    Use {theme === "light" ? "dark" : "light"} mode
                  </Button>
                </section>
                <section className="card settings-card">
                  <div>
                    <h2>Personal test account</h2>
                    <p>
                      {diary.user.displayName} · {diary.user.timezone}
                    </p>
                    <p className="muted">
                      Authentication is deferred. This local build uses one
                      default user.
                    </p>
                  </div>
                  <span className="pill">Development</span>
                </section>
                <section className="card settings-card">
                  <div>
                    <h2>Food sources</h2>
                    <p>USDA FoodData Central & Open Food Facts.</p>
                  </div>
                  <Button
                    className="outline"
                    onClick={() => setModal("credits")}
                  >
                    View credits
                    <ArrowUpRight size={14} />
                  </Button>
                </section>
              </div>
            )}
          </>
        )}
      </main>
      <button
        className="mobile-chat-toggle"
        aria-label="Open Caloriee assistant"
        onClick={() => setChatOpen(!chatOpen)}
      >
        <Sparkles size={21} />
      </button>
      <aside className={`assistant-panel ${chatOpen ? "mobile-open" : ""}`}>
        <div className="assistant-header">
          <div className="assistant-brand">
            <Sparkles size={24} />
            <strong>
              Caloriee <span>AI</span>
            </strong>
          </div>
          <IconButton
            label="Close assistant"
            className="mobile-close"
            onClick={() => setChatOpen(false)}
          >
            <X size={18} />
          </IconButton>
          <span className="assistant-status">
            <span />
            {diary?.assistantMode === "ai"
              ? "Your daily copilot"
              : "Local helper"}
          </span>
        </div>
        <div className={`assistant-body ${chat.length ? "has-chat" : ""}`}>
          {chat.length === 0 ? (
            <>
              <div className="assistant-welcome">
                <div className="mascot-glow" />
                <Mascot />
                <h2>
                  A little help,
                  <br />a healthier you.
                </h2>
                <p>
                  Your meals, your goals, your everyday.
                  <br />
                  Let’s make tracking feel effortless.
                </p>
              </div>
              <div className="suggestions">
                <button onClick={photo}>
                  <Camera size={18} />
                  <span>Log a meal from a photo</span>
                  <Plus size={14} />
                </button>
                <button
                  onClick={() =>
                    setDraft("Log 150 g of Greek yogurt and 30 g of berries")
                  }
                >
                  <PenLine size={18} />
                  <span>“Yogurt and berries for breakfast”</span>
                  <Plus size={14} />
                </button>
                <button onClick={() => sendChat("How is my protein today?")}>
                  <ChartNoAxesColumn size={18} />
                  <span>How’s my protein today?</span>
                  <Plus size={14} />
                </button>
                <button onClick={() => sendChat("Log half my yogurt bowl")}>
                  <BookOpen size={18} />
                  <span>Add half my usual yogurt bowl</span>
                  <Plus size={14} />
                </button>
              </div>
              <div className="assistant-tip">
                <Sparkles size={14} />
                <p>
                  {diary?.assistantMode === "ai"
                    ? "Your usual foods, already remembered."
                    : "Try the local helper with your food library. Connect an AI key for broader estimates."}
                </p>
              </div>
            </>
          ) : (
            <div className="chat-messages">
              {chat.map((m, i) => (
                <div key={i} className={`chat-message ${m.role}`}>
                  <span>
                    {m.role === "assistant" ? <Sparkles size={14} /> : null}
                    {m.role === "assistant" ? "Caloriee" : "You"}
                  </span>
                  <p>{m.text}</p>
                </div>
              ))}
              {chatBusy && (
                <div className="chat-thinking">
                  <LoaderCircle size={15} className="spin" />
                  Putting your meal together…
                </div>
              )}
              <div ref={chatBottom} />
            </div>
          )}
        </div>
        <div className="composer-wrap">
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              sendChat();
            }}
          >
            {chatImage && (
              <div className="image-attachment">
                <img src={chatImage} alt="Meal attachment" />
                <span>Photo attached</span>
                <IconButton
                  label="Remove attached photo"
                  onClick={() => setChatImage(undefined)}
                >
                  <X size={14} />
                </IconButton>
              </div>
            )}
            <textarea
              aria-label="Message Caloriee"
              placeholder="Log a meal or ask a little question…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendChat();
                }
              }}
            />
            <div className="composer-footer">
              <div>
                <IconButton label="Attach meal photo" onClick={photo}>
                  <ImageIcon size={19} />
                </IconButton>
                <label className="chat-category">
                  <select
                    aria-label="Assistant meal category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as Category)}
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {title(c)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={12} />
                </label>
              </div>
              <button
                className="send-button"
                aria-label="Send message"
                disabled={chatBusy || !draft.trim()}
              >
                {chatBusy ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <Send size={17} />
                )}
              </button>
            </div>
          </form>
          <p className="composer-disclaimer">
            A helpful estimate. Always yours to adjust.
          </p>
        </div>
      </aside>
      <input
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        ref={fileRef}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > 5 * 1024 * 1024) {
            setError("Please choose a photo below 5 MB.");
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            setChatImage(String(reader.result));
            setDraft("Log this meal and estimate the quantities.");
          };
          reader.readAsDataURL(file);
          e.target.value = "";
        }}
      />
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
      {modal === "add" && (
        <ModalShell
          title={
            replacing ? "Replace an ingredient" : "A little something to log"
          }
          subtitle={
            replacing
              ? `Choose what you used instead of ${replacing.item.snapshot.name}.`
              : "Find your food, choose the amount, and make it yours."
          }
          onClose={() => setModal(null)}
        >
          <div className="tabs">
            {(
              [
                { id: "search", label: "Search foods", icon: Search },
                { id: "barcode", label: "Barcode", icon: ScanBarcode },
                { id: "manual", label: "Create food", icon: PenLine },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                className={addTab === t.id ? "active" : ""}
                onClick={() => {
                  setAddTab(t.id);
                  setResults([]);
                }}
              >
                <t.icon size={16} />
                {t.label}
              </button>
            ))}
          </div>
          {renderError()}
          {addTab === "search" && (
            <>
              <div className="modal-search">
                <div className="search-field">
                  <Search size={17} />
                  <input
                    autoFocus
                    placeholder="Yogurt, banana, your favorite brand…"
                    aria-label="Search foods"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && provider !== "local")
                        searchRemote();
                    }}
                  />
                </div>
                <select
                  aria-label="Food search source"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                >
                  <option value="local">My library</option>
                  <option value="open_food_facts">Open Food Facts</option>
                  <option value="usda">USDA</option>
                </select>
                {provider !== "local" && (
                  <Button
                    className="soft"
                    disabled={searching}
                    onClick={searchRemote}
                  >
                    Search
                  </Button>
                )}
              </div>
              <p className="field-hint">
                {provider === "local"
                  ? "Your usual foods appear first. Amounts are per 100 g or ml."
                  : "Search explicitly to respect the food provider’s API limits."}
              </p>
            </>
          )}
          {addTab === "barcode" && (
            <>
              <div className="barcode-intro">
                <ScanBarcode size={34} />
                <div>
                  <h3>Find the exact product</h3>
                  <p>Enter the digits below the barcode on your package.</p>
                </div>
              </div>
              <form
                className="barcode-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  lookupBarcode();
                }}
              >
                <input
                  autoFocus
                  aria-label="Product barcode"
                  placeholder="e.g. 3017620422003"
                  inputMode="numeric"
                  pattern="[0-9]{8,14}"
                  required
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                />
                <Button type="submit" className="primary" disabled={searching}>
                  Look up
                </Button>
              </form>
              <p className="field-hint">
                Powered by Open Food Facts. Check the label when importing.
              </p>
            </>
          )}
          {addTab === "manual" ? (
            <FoodForm
              initialFood={foodFormInitial}
              busy={busy}
              onSubmit={async (input) => {
                const ok = await perform(async () => {
                  const food = await api<Food>("/foods", input);
                  addToCart(food);
                }, "Food saved to your library");
                if (ok) setAddTab("search");
              }}
            />
          ) : (
            <div className="search-results">
              {searching ? (
                <div className="search-loading">
                  <LoaderCircle className="spin" size={20} />
                  Finding your food…
                </div>
              ) : (
                results.map((f: any) => (
                  <div
                    className="search-result-wrap"
                    key={f.id ?? f.externalId}
                  >
                    <button
                      type="button"
                      className="search-result"
                      onClick={() => selectResult(f)}
                    >
                      <span className="food-tile">{f.emoji ?? "📦"}</span>
                      <div>
                        <strong>
                          {f.name}
                          {f.isDefault && (
                            <span className="default-badge">Your usual</span>
                          )}
                        </strong>
                        <span>
                          {f.brand ?? "Generic food"} ·{" "}
                          {f.nutrition.calories === null
                            ? "Unknown calories"
                            : `${round(f.nutrition.calories)} kcal`}{" "}
                          / 100 {f.unit}
                        </span>
                      </div>
                      <Plus size={17} />
                    </button>
                    {!f.id && (
                      <label className="import-basis">
                        Verify label basis
                        <select
                          aria-label={`Nutrition basis for ${f.name}`}
                          value={f.unit}
                          onChange={(e) =>
                            setResults(
                              results.map((r) =>
                                r.externalId === f.externalId
                                  ? { ...r, unit: e.target.value }
                                  : r,
                              ),
                            )
                          }
                        >
                          <option value="g">Per 100 g</option>
                          <option value="ml">Per 100 ml</option>
                        </select>
                      </label>
                    )}
                  </div>
                ))
              )}
              {!searching && results.length === 0 && (
                <div className="empty-state compact">
                  <Search size={24} />
                  <p>
                    {addTab === "barcode"
                      ? "Your product will appear here."
                      : "No results yet. Try another search or create your food."}
                  </p>
                </div>
              )}
            </div>
          )}
          {cart.length > 0 && (
            <div className="cart">
              <h3>
                Your plate <span>{cart.length}</span>
              </h3>
              {cart.map((i) => (
                <div className="cart-row" key={i.food.id}>
                  <span>{i.food.emoji}</span>
                  <strong>{i.food.name}</strong>
                  <label className="quantity">
                    <input
                      type="number"
                      aria-label={`Amount of ${i.food.name}`}
                      min="0.1"
                      step="any"
                      value={i.quantity}
                      onChange={(e) =>
                        setCart(
                          cart.map((c) =>
                            c.food.id === i.food.id
                              ? { ...c, quantity: Number(e.target.value) }
                              : c,
                          ),
                        )
                      }
                    />
                    <span>{i.food.unit}</span>
                  </label>
                  <IconButton
                    label={`Remove ${i.food.name} from plate`}
                    onClick={() =>
                      setCart(cart.filter((c) => c.food.id !== i.food.id))
                    }
                  >
                    <X size={15} />
                  </IconButton>
                </div>
              ))}
            </div>
          )}
          <div className="modal-footer">
            <label className="inline-select">
              Add to
              <select
                aria-label="Meal category"
                value={category}
                onChange={(e) => setCategory(e.target.value as Category)}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {title(c)}
                  </option>
                ))}
              </select>
            </label>
            <Button
              className="primary"
              disabled={
                busy ||
                !cart.length ||
                cart.some(
                  (i) => !Number.isFinite(i.quantity) || i.quantity <= 0,
                )
              }
              onClick={logCart}
            >
              {busy ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <Plus size={16} />
              )}
              {replacing ? "Replace · " : "Log "}
              {cart.length
                ? round(
                    totalNutrition(
                      cart.map((i) =>
                        scaleNutrition(i.food.nutrition, i.quantity),
                      ),
                    ).nutrition.calories,
                  ) + " kcal"
                : "food"}
            </Button>
          </div>
        </ModalShell>
      )}
      {modal === "goal" && (
        <ModalShell
          title="Your daily goals"
          subtitle={`A little direction, starting ${dateLabel}. Earlier days keep their goals.`}
          onClose={() => setModal(null)}
        >
          {renderError()}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const input = Object.fromEntries(
                nutrientKeys.map((k) => [
                  k,
                  data.get(k) === "" ? null : Number(data.get(k)),
                ]),
              );
              const ok = await perform(
                () => api("/targets", { ...input, effectiveFromDate: date }),
                "Your goals are updated",
              );
              if (ok) setModal(null);
            }}
          >
            <div className="goal-fields">
              {nutrientKeys.map((k) => (
                <label className="field" key={k}>
                  {title(k)}
                  <div className="input-suffix">
                    <input
                      name={k}
                      type="number"
                      min={k === "calories" ? 1 : 0}
                      max={k === "calories" ? 20000 : 2000}
                      required={k === "calories"}
                      defaultValue={diary?.target?.[k] ?? ""}
                    />
                    <span>{k === "calories" ? "kcal" : "g"}</span>
                  </div>
                </label>
              ))}
            </div>
            <p className="field-hint">
              Macro targets are optional. Choose goals that suit your needs.
            </p>
            <div className="modal-footer">
              <Button className="outline" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" className="primary" disabled={busy}>
                Save goals
                <Check size={16} />
              </Button>
            </div>
          </form>
        </ModalShell>
      )}
      {modal === "default" && selectedFood && (
        <ModalShell
          title="Make it your usual"
          subtitle="The next time you say this food, we’ll know exactly what you mean."
          onClose={() => setModal(null)}
        >
          {renderError()}
          <div className="selected-product">
            <span className="food-tile">{selectedFood.emoji}</span>
            <div>
              <strong>{selectedFood.name}</strong>
              <p>{selectedFood.brand ?? "Generic food"}</p>
            </div>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await perform(
                () => api("/defaults", { concept, foodId: selectedFood.id }),
                "Your usual food is remembered",
              );
              if (ok) setModal(null);
            }}
          >
            <label className="field">
              When I say…
              <input
                autoFocus
                value={concept}
                required
                maxLength={120}
                onChange={(e) => setConcept(e.target.value)}
              />
            </label>
            <p className="field-hint">
              For example, “Greek yogurt” or “mixed berries.” Existing logs and
              saved meals stay as they are.
            </p>
            <div className="modal-footer">
              <Button className="outline" onClick={() => setModal(null)}>
                Cancel
              </Button>
              {selectedFood.isDefault && (
                <Button
                  className="outline"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await perform(async () => {
                      const prefs = await api<any[]>("/defaults");
                      const pref = prefs.find(
                        (p) =>
                          p.foodId === selectedFood.id &&
                          p.name === selectedFood.concept,
                      );
                      if (pref)
                        await api(
                          `/defaults/${pref.conceptId}`,
                          undefined,
                          "DELETE",
                        );
                    }, "Default cleared");
                    if (ok) setModal(null);
                  }}
                >
                  Clear default
                </Button>
              )}
              <Button type="submit" className="primary" disabled={busy}>
                Set default
                <Bookmark size={15} />
              </Button>
            </div>
          </form>
        </ModalShell>
      )}
      {modal === "save" && (
        <ModalShell
          title="Keep a good thing going"
          subtitle="Save this combination for next time. Ingredients use specific foods."
          onClose={() => setModal(null)}
        >
          {renderError()}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const items = saveSource
                ? saveSource.items
                    .filter((i) => i.foodId)
                    .map((i) => ({ foodId: i.foodId, quantity: i.quantity }))
                : cart.map((i) => ({
                    foodId: i.food.id,
                    quantity: i.quantity,
                  }));
              if (saveSource?.items.some((i) => !i.foodId)) {
                setError(
                  "Save one-off estimates as personal foods before creating a reusable meal.",
                );
                return;
              }
              const ok = await perform(
                () =>
                  api(
                    editingSaved
                      ? `/saved-meals/${editingSaved.id}`
                      : "/saved-meals",
                    {
                      name: data.get("name"),
                      yieldCount: Number(data.get("yield")),
                      items,
                    },
                    editingSaved ? "PATCH" : "POST",
                  ),
                editingSaved
                  ? "Saved meal updated"
                  : "Meal saved for another day",
              );
              if (ok) setModal(null);
            }}
          >
            <div className="form-grid">
              <label className="field">
                Meal name
                <input
                  name="name"
                  placeholder="My yogurt bowl"
                  defaultValue={editingSaved?.name ?? saveSource?.name}
                  required
                  maxLength={180}
                />
              </label>
              <label className="field">
                Recipe makes
                <input
                  name="yield"
                  type="number"
                  min="0.1"
                  step="any"
                  defaultValue={editingSaved?.yieldCount ?? 1}
                  required
                />
                <span className="field-hint">servings</span>
              </label>
            </div>
            {saveSource ? (
              <div className="saved-ingredients">
                {saveSource.items.map((i) => (
                  <div key={i.id}>
                    <span>
                      {i.snapshot.emoji} {i.snapshot.name}
                    </span>
                    <b>
                      {i.quantity} {i.unit}
                    </b>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <label className="field">
                  Add an ingredient
                  <select
                    aria-label="Recipe ingredient"
                    value=""
                    onChange={(e) => {
                      const food = foods.find((f) => f.id === e.target.value);
                      if (food) addToCart(food);
                    }}
                  >
                    <option value="">Choose a food…</option>
                    {foods.map((f) => (
                      <option value={f.id} key={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
                {cart.map((i) => (
                  <div className="cart-row" key={i.food.id}>
                    <span>{i.food.emoji}</span>
                    <strong>{i.food.name}</strong>
                    <label className="quantity">
                      <input
                        aria-label={`Recipe quantity for ${i.food.name}`}
                        type="number"
                        min="0.1"
                        step="any"
                        value={i.quantity}
                        onChange={(e) =>
                          setCart(
                            cart.map((c) =>
                              c.food.id === i.food.id
                                ? { ...c, quantity: Number(e.target.value) }
                                : c,
                            ),
                          )
                        }
                      />
                      <span>{i.food.unit}</span>
                    </label>
                    <IconButton
                      label={`Remove recipe ingredient ${i.food.name}`}
                      onClick={() =>
                        setCart(cart.filter((c) => c.food.id !== i.food.id))
                      }
                    >
                      <X size={15} />
                    </IconButton>
                  </div>
                ))}
              </>
            )}
            <div className="modal-footer">
              <Button className="outline" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="primary"
                disabled={busy || (!saveSource && !cart.length)}
              >
                Save meal
                <Bookmark size={15} />
              </Button>
            </div>
          </form>
        </ModalShell>
      )}
      {modal === "credits" && (
        <ModalShell
          title="A little credit where it’s due"
          onClose={() => setModal(null)}
        >
          <div className="credits">
            <h3>USDA FoodData Central</h3>
            <p>
              Food data published under CC0. U.S. Department of Agriculture,
              Agricultural Research Service.
            </p>
            <a
              href="https://fdc.nal.usda.gov/"
              target="_blank"
              rel="noreferrer"
            >
              Visit FoodData Central
              <ArrowUpRight size={14} />
            </a>
            <h3>Open Food Facts</h3>
            <p>
              Product database available under the Open Database License (ODbL).
              Source records remain attributed to Open Food Facts.
            </p>
            <a
              href="https://world.openfoodfacts.org/terms-of-use"
              target="_blank"
              rel="noreferrer"
            >
              Data and reuse terms
              <ArrowUpRight size={14} />
            </a>
            <h3>Development foods</h3>
            <p>
              The initial library contains illustrative sample values. Verify
              these against your product labels before using them for actual
              tracking.
            </p>
            <h3>Photography</h3>
            <p>
              Food photographs from Unsplash and Pexels. Images are decorative;
              they do not represent the exact ingredients logged.
            </p>
            <p className="field-hint">
              AI estimates can be imperfect. All logged quantities can be
              adjusted.
            </p>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
function FoodForm({
  busy,
  onSubmit,
  initialFood,
}: {
  busy: boolean;
  initialFood: Food | null;
  onSubmit: (food: unknown) => void;
}) {
  const [label, setLabel] = useState<Food | null>(initialFood);
  const [labelRead, setLabelRead] = useState(false);
  const [reading, setReading] = useState(false);
  const [labelError, setLabelError] = useState("");
  const labelInput = useRef<HTMLInputElement>(null);
  async function readLabel(file: File) {
    if (file.size > 5 * 1024 * 1024) {
      setLabelError("Choose a label photo smaller than 5 MB.");
      return;
    }
    setReading(true);
    setLabelError("");
    try {
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setLabel(await api<Food>("/foods/label", { image }));
      setLabelRead(true);
    } catch (e) {
      setLabelError((e as Error).message);
    } finally {
      setReading(false);
    }
  }
  return (
    <form
      key={JSON.stringify(label)}
      className="manual-form"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        onSubmit({
          name: data.get("name"),
          brand: data.get("brand") || null,
          unit: data.get("unit"),
          emoji: label?.emoji ?? "🥣",
          source: labelRead ? "label_extraction" : "user_entry",
          derivedFromFoodId: initialFood?.id,
          nutrition: Object.fromEntries(
            nutrientKeys.map((k) => [
              k,
              data.get(k) === "" ? null : Number(data.get(k)),
            ]),
          ),
        });
      }}
    >
      <div className="label-reader">
        <Button
          className="outline"
          disabled={reading}
          onClick={() => labelInput.current?.click()}
        >
          {reading ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Camera size={16} />
          )}
          Read a nutrition label
        </Button>
        <span>Review every value before saving.</span>
      </div>
      <input
        type="file"
        hidden
        ref={labelInput}
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) readLabel(file);
          e.target.value = "";
        }}
      />
      {labelError && (
        <p className="error" role="alert">
          {labelError}
        </p>
      )}
      {labelRead && (
        <p className="field-hint">
          Label values extracted. Check the product name, measurement basis and
          nutrition below.
        </p>
      )}
      <div className="form-grid">
        <label className="field">
          Food name
          <input
            defaultValue={label?.name}
            name="name"
            required
            placeholder="Plain Greek yogurt"
            maxLength={180}
          />
        </label>
        <label className="field">
          Brand <span className="muted">optional</span>
          <input
            defaultValue={label?.brand ?? ""}
            name="brand"
            placeholder="Your favorite brand"
            maxLength={120}
          />
        </label>
      </div>
      <label className="field">
        Nutrition basis
        <select name="unit" defaultValue={label?.unit ?? "g"}>
          <option value="g">Per 100 grams</option>
          <option value="ml">Per 100 milliliters</option>
        </select>
      </label>
      <div className="goal-fields">
        {nutrientKeys.map((k) => (
          <label className="field" key={k}>
            {title(k)}
            <div className="input-suffix">
              <input
                defaultValue={label?.nutrition[k] ?? ""}
                name={k}
                type="number"
                min="0"
                step="any"
                placeholder="Unknown"
              />
              <span>{k === "calories" ? "kcal" : "g"}</span>
            </div>
          </label>
        ))}
      </div>
      <p className="field-hint">
        Use the values on your nutrition label. Leave missing values blank.
      </p>
      <Button type="submit" className="soft" disabled={busy || reading}>
        <Plus size={16} />
        Save food & add to plate
      </Button>
    </form>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
