"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { MEAL_LABEL, type MealType } from "@/lib/calc/meal-type";
import { sumTotals } from "@/lib/calc/nutrition";
import { compressImage } from "@/components/compress";
import { api } from "@/components/api";
import { Shell } from "@/components/Shell";
import { Sheet } from "@/components/Sheet";
import { Icon as BaseIcon } from "@/components/Icons";
import "./food.css";

type Meal = { id: number; date: string; mealType: MealType; time: string; items: Array<{ name: string; grams: number; kcal: number; source: string }>; totals: { kcal: number; protein: number; carb: number; fat: number } };
type Dish = { id: number; name: string; portionGrams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number; source: "photo" | "auto"; useCount: number; images: Array<{ id: number; path: string }> };
type Tab = "records" | "dishes" | "recipes";
type Day = { date: string; meals: Meal[] };
export type RecipesRes = { mealType: MealType; date: string; recipes: Recipe[] };
export type Recipe = { id: string; name: string; kcal: number; proteinG: number; carbG: number; fatG: number; note: string; ingredients: string; steps: string[] };

const MEAL_ICON: Record<MealType, string> = { breakfast: "sunrise", lunch: "sun", dinner: "moon", snack: "cup" };
const WEEK = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const num = (v: number) => Math.round(v).toLocaleString();
const tint = (s: string) => `t${[...s].reduce((h, c) => h + c.charCodeAt(0), 0) % 4}`;
const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number) as [number, number, number]; return new Date(y, m - 1, d); };
const dayDiff = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const chev = <svg className="chev" viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M1 1l5 5-5 5" /></svg>;
const dayLabel = (date: string, today: string) => { const diff = dayDiff(today, date); if (diff === 0) return "今天"; if (diff === -1) return "昨天"; const d = parse(date); return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`; };
const groupByDay = (meals: Meal[], today: string): Day[] => [...new Map(meals.map((m) => [m.date, m.date])).keys()].sort().reverse().map((date) => ({ date, meals: meals.filter((m) => m.date === date) }));

// 标记与样式移植自 prototype/v2/health/food.html
export function FoodClient({ today, meals: initialMeals, olderDate: initialOlderDate, budgetKcal, leftKcal }: { today: string; meals: Meal[]; olderDate: string | null; budgetKcal: number; leftKcal: number }) {
  const [tab, setTab] = useState<Tab>("records");
  const [meals, setMeals] = useState(initialMeals);
  const [open, setOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [dishes, setDishes] = useState<Dish[] | null>(null);
  const [editing, setEditing] = useState<Dish | "new" | null>(null);
  // 更早的最近一条记录日期：有值就显示「更早的记录」，点击直接加载它所在的 14 天
  const [olderDate, setOlderDate] = useState<string | null>(initialOlderDate);
  // 已加载到的起始日期：每次往前取它之前的 14 天
  const [loadedFrom, setLoadedFrom] = useState(() => iso(addDaysLocal(parse(today), -13)));
  const [loadingOlder, setLoadingOlder] = useState(false);
  const days = useMemo(() => groupByDay(meals, today), [meals, today]);

  // 直达 #records / #dishes / #recipes，切换时同步 hash
  useEffect(() => {
    const fromHash = () => setTab(location.hash === "#dishes" || location.hash === "#recipes" ? (location.hash.slice(1) as Tab) : "records");
    fromHash();
    addEventListener("hashchange", fromHash);
    return () => removeEventListener("hashchange", fromHash);
  }, []);
  const switchTab = (t: Tab) => { setTab(t); history.replaceState(null, "", `#${t}`); };
  const loadDishes = () => api<{ dishes: Dish[] }>("/api/dishes").then((r) => setDishes(r.dishes)).catch(() => {});
  useEffect(() => { if (tab === "dishes" && dishes === null) void loadDishes(); }, [tab, dishes]);

  async function older() {
    if (loadingOlder) return;
    setLoadingOlder(true);
    if (!olderDate) return;
    const to = olderDate;
    const from = iso(addDaysLocal(parse(olderDate), -13));
    try {
      const r = await api<{ meals: Meal[]; olderDate: string | null }>(`/api/meals?from=${from}&to=${to}`);
      setMeals((xs) => [...xs, ...r.meals]);
      setOlderDate(r.olderDate);
      setLoadedFrom(from);
    } finally { setLoadingOlder(false); }
  }
  async function delMeal(id: number) {
    await api(`/api/meals/${id}`, { method: "DELETE" });
    setMeals((xs) => xs.filter((m) => m.id !== id));
  }

  return (
    <Shell active="food" title="饮食" withRail={tab === "records"} navRight={<Link className="icon-btn mobile-only" href="/meal" aria-label="记一餐"><BaseIcon name="plus" size={22} /></Link>} actions={<><button type="button" className="btn btn-gray btn-sm" onClick={() => { switchTab("dishes"); setEditing("new"); }}>添加菜品</button><Link className="btn btn-fill btn-sm" href="/meal">记一餐</Link></>}>
      <div className="wrap"><div className="top-seg-wrap"><div className="seg">{(["records", "dishes", "recipes"] as const).map((t) => <button key={t} type="button" className={tab === t ? "on" : ""} onClick={() => switchTab(t)}>{{ records: "记录", dishes: "我的菜品", recipes: "食谱" }[t]}</button>)}</div></div></div>

      {tab === "records" && (
        <div className="wrap content" style={{ marginTop: 16 }}>
          <div className="stack">
            {days.map((d, di) => {
              const sum = sumTotals(d.meals.map((m) => m.totals)).kcal;
              return (
                <section className={`day-block${di === selected ? " active-day" : ""}`} key={d.date}>
                  <div className="sec-h"><h2>{dayLabel(d.date, today)}</h2><span className="meta num">{d.date}</span><span className="link num" style={{ color: "var(--label)" }}>{num(sum)} / {num(budgetKcal)} 千卡</span></div>
                  <div className="group">
                    {d.meals.map((m) => {
                      const key = `${d.date}-${m.id}`;
                      return (
                        <div className={`meal-item${open === key ? " open" : ""}`} key={m.id}>
                          <button type="button" className="row meal" onClick={() => { setOpen(open === key ? null : key); setSelected(di); }}>
                            <span className="time num">{m.time}</span><span className="mono" data-i={MEAL_ICON[m.mealType]} />
                            <span className="body"><span className="title" style={{ display: "block" }}>{MEAL_LABEL[m.mealType]}</span><span className="sub" style={{ display: "block" }}>{m.items.map((i) => i.name).join("、")}</span></span>
                            <span className="kcal num">{num(m.totals.kcal)}</span>{chev}
                          </button>
                          <div className="foods"><div>
                            {m.items.map((f, i) => <div className="food" key={i}><span>{f.name}<span className="from">{f.grams} 克{f.source === "dish" ? " · 我的菜品" : ""}</span></span><span className="num muted">{f.kcal} 千卡</span></div>)}
                            <div className="food"><button type="button" className="text-btn" style={{ padding: "4px 0" }} onClick={() => void delMeal(m.id)}>删除这条记录</button></div>
                          </div></div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {!days.length && <div className="group"><div className="state-box"><div className="st-sub">{olderDate ? "最近 14 天没有饮食记录" : "还没有饮食记录"}</div></div></div>}
            {olderDate && <button type="button" className="btn btn-gray btn-block" disabled={loadingOlder} onClick={() => void older()}>更早的记录</button>}
          </div>
          <aside className="rail stack rail-only">
            <section>
              <div className="sec-h"><h2>当日明细</h2><span className="meta">{days[selected] ? `${dayLabel(days[selected].date, today)} · ${days[selected].date.slice(5).replace("-", "月")}日` : ""}</span></div>
              <div className="group day-detail">
                {days[selected] && (() => {
                  const d = days[selected];
                  const t = sumTotals(d.meals.map((m) => m.totals));
                  return (
                    <>
                      <div className="dd-head"><h3>{dayLabel(d.date, today)}摄入汇总</h3><div className="dd-kcal num">{num(t.kcal)}<small>/ {num(budgetKcal)} 千卡</small></div></div>
                      <div className="dd-macros num"><div>蛋白质<b>{Math.round(t.protein)} 克</b></div><div>碳水<b>{Math.round(t.carb)} 克</b></div><div>脂肪<b>{Math.round(t.fat)} 克</b></div></div>
                      <table className="dd-table"><thead><tr><th>餐次</th><th>食物</th><th>份量</th><th className="r">千卡</th></tr></thead><tbody>{d.meals.map((m) => m.items.map((f, i) => <tr key={`${m.id}-${i}`}><td>{MEAL_LABEL[m.mealType]}</td><td>{f.name}{f.source === "dish" && <span className="muted" style={{ fontSize: 12 }}> · 菜品</span>}</td><td className="num muted">{f.grams} 克</td><td className="r num">{f.kcal}</td></tr>))}</tbody></table>
                    </>
                  );
                })()}
              </div>
            </section>
          </aside>
        </div>
      )}

      {tab === "recipes" && <RecipesView today={today} leftKcal={leftKcal} />}

      {tab === "dishes" && (
        <div className="wrap" style={{ marginTop: 16 }}>
          <div className="sec-h"><h2>我的菜品</h2><span className="meta num">{dishes ? `${dishes.length} 道` : ""}</span><button type="button" className="link" onClick={() => setEditing("new")}>添加菜品</button></div>
          <div className="dishes-grid">
            {(dishes ?? []).map((d) => (
              <button type="button" className="dish-card" key={d.id} onClick={() => setEditing(d)}>
                <span className={`mono ${tint(d.name)}`} data-i="bowl" />
                <div className="info"><div className="name">{d.name}</div><div className="meta num">一份 {d.portionGrams} 克</div><div className="macros num">蛋白 {((d.proteinPer100g * d.portionGrams) / 100).toFixed(1)}g · 碳水 {((d.carbPer100g * d.portionGrams) / 100).toFixed(1)}g · 脂肪 {((d.fatPer100g * d.portionGrams) / 100).toFixed(1)}g</div></div>
                <div className="right"><div className="kcal num">{Math.round((d.kcalPer100g * d.portionGrams) / 100)}<small>千卡/份</small></div><div className="pics num">{d.images.length} 张参考图</div></div>
              </button>
            ))}
          </div>
          {editing && <DishSheet dish={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void loadDishes(); }} />}
        </div>
      )}
    </Shell>
  );
}
function addDaysLocal(d: Date, n: number) { return new Date(d.getTime() + n * 86_400_000); }

// 添加 / 编辑菜品面板
function DishSheet({ dish, onClose, onSaved }: { dish: Dish | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(dish?.name ?? "");
  const [grams, setGrams] = useState(dish?.portionGrams ?? 200);
  const [n, setN] = useState({ kcalPer100g: dish?.kcalPer100g ?? 0, proteinPer100g: dish?.proteinPer100g ?? 0, carbPer100g: dish?.carbPer100g ?? 0, fatPer100g: dish?.fatPer100g ?? 0 });
  const [images, setImages] = useState<NonNullable<Dish>["images"]>(dish?.images ?? []);
  const [added, setAdded] = useState<Array<{ file: Blob; url: string }>>([]);
  const [busy, setBusy] = useState<"estimate" | "save" | null>(null);
  const [estErr, setEstErr] = useState(false);
  const [saveErr, setSaveErr] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k: keyof typeof n) => (v: string) => setN((x) => ({ ...x, [k]: Number(v) }));
  const count = images.length + added.length;
  // 新建时没有照片、没有菜名或热量为 0 都不能保存
  const canSave = !!dish || (!!name.trim() && count > 0 && n.kcalPer100g > 0);

  async function pick(files: FileList | null) {
    if (!files) return;
    const next = [...added];
    for (const f of Array.from(files).slice(0, 3 - count)) next.push({ file: await compressImage(f), url: URL.createObjectURL(f) });
    setAdded(next);
  }
  async function estimate() {
    setBusy("estimate"); setEstErr(false);
    try {
      const fd = new FormData(); fd.set("name", name); if (added[0]) fd.set("photo", added[0].file, "dish.jpg"); else if (images[0]) { const img = await fetch(`/health/api/files/${images[0].path}`).then((r) => r.blob()); fd.set("photo", img, "ref.jpg"); }
      setN(await api<typeof n>("/api/dishes/estimate", { method: "POST", body: fd }));
    } catch { setEstErr(true); } finally { setBusy(null); }
  }
  async function save() {
    setBusy("save"); setSaveErr(false);
    try {
      if (dish) {
        await api(`/api/dishes/${dish.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, portionGrams: grams, ...n }) });
        for (const a of added) { const fd = new FormData(); fd.set("photo", a.file, "dish.jpg"); await api(`/api/dishes/${dish.id}/images`, { method: "POST", body: fd }); }
      } else {
        const fd = new FormData();
        fd.set("name", name); fd.set("portionGrams", String(grams)); fd.set("kcalPer100g", String(n.kcalPer100g)); fd.set("proteinPer100g", String(n.proteinPer100g)); fd.set("carbPer100g", String(n.carbPer100g)); fd.set("fatPer100g", String(n.fatPer100g));
        for (const a of added) fd.append("photos", a.file, "dish.jpg");
        await api("/api/dishes", { method: "POST", body: fd });
      }
      onSaved();
    } catch { setSaveErr(true); } finally { setBusy(null); }
  }
  async function removeDish() {
    if (!dish) return;
    await api(`/api/dishes/${dish.id}`, { method: "DELETE" });
    onSaved();
  }
  return (
    <>
    <Sheet open onClose={onClose} title={dish ? "编辑菜品" : "添加菜品"} right={<button className="text-btn" style={{ fontWeight: 600 }} disabled={busy !== null || !canSave} onClick={() => void save()}>保存</button>}>
      <div className="stack" style={{ gap: 14 }}>
        {saveErr && <div className="form-fail">保存失败</div>}
        <div className="group ref-box">
          <div className="ref-head"><span>参考照片（1–3 张）</span><span className="num">{count} / 3</span></div>
          <input type="file" accept="image/*" multiple className="hidden" id="dishPhotoInput" onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
          <div className="ref-list">
            {images.map((im) => <div className="ref-thumb" key={im.id}><img src={`/health/api/files/${im.path}`} alt="参考图" /><button type="button" className="ref-del" aria-label="删除参考图" onClick={() => dish && void api(`/api/dishes/${dish.id}/images/${im.id}`, { method: "DELETE" }).then(() => setImages((xs) => xs.filter((x) => x.id !== im.id))) }><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg></button></div>)}
            {added.map((a, i) => <div className="ref-thumb" key={i}><img src={a.url} alt="参考图" /><button type="button" className="ref-del" aria-label="删除参考图" onClick={() => setAdded((xs) => xs.filter((_, idx) => idx !== i))}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg></button></div>)}
            {count < 3 && <button type="button" className="ref-add" onClick={() => document.getElementById("dishPhotoInput")?.click()}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg><span>选照片</span></button>}
          </div>
        </div>
        <div className="group">
          <div className="field"><label>菜品名称</label><input type="text" placeholder="如：清炒时蔬" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label>一份克数</label><input type="number" inputMode="numeric" value={grams} onChange={(e) => setGrams(Number(e.target.value))} /><span className="unit">克</span></div>
        </div>
        <div>
          <div className="sec-h" style={{ paddingBottom: 6 }}><span className="meta">{estErr ? "估算失败" : "每 100 克营养值"}</span><button type="button" className="link" style={{ fontSize: 14 }} disabled={busy !== null || !name.trim()} onClick={() => void estimate()}>{busy === "estimate" ? "估算中…" : "估算"}</button></div>
          <div className="group">
            <div className="field"><label>热量</label><input type="number" inputMode="numeric" value={n.kcalPer100g || ""} onChange={(e) => set("kcalPer100g")(e.target.value)} /><span className="unit">千卡/100g</span></div>
            <div className="field"><label>蛋白质</label><input type="number" inputMode="decimal" step={0.1} value={n.proteinPer100g || ""} onChange={(e) => set("proteinPer100g")(e.target.value)} /><span className="unit">克/100g</span></div>
            <div className="field"><label>碳水</label><input type="number" inputMode="decimal" step={0.1} value={n.carbPer100g || ""} onChange={(e) => set("carbPer100g")(e.target.value)} /><span className="unit">克/100g</span></div>
            <div className="field"><label>脂肪</label><input type="number" inputMode="decimal" step={0.1} value={n.fatPer100g || ""} onChange={(e) => set("fatPer100g")(e.target.value)} /><span className="unit">克/100g</span></div>
          </div>
        </div>
        {dish && <button type="button" className="btn btn-gray btn-block" style={{ color: "var(--red)" }} onClick={() => setConfirmDel(true)}>删除菜品</button>}
      </div>
    </Sheet>
    <Sheet open={confirmDel} onClose={() => setConfirmDel(false)} title="删除菜品">
      <div className="stack" style={{ gap: 14 }}>
        <p className="muted" style={{ padding: "0 16px" }}>删除「{dish?.name}」？</p>
        <div className="group">
          <button type="button" className="btn btn-block" style={{ color: "var(--red)", fontWeight: 600 }} onClick={() => void removeDish()}>删除</button>
        </div>
      </div>
    </Sheet>
    </>
  );
}

// 食谱页签：标记与样式移植自 prototype/v2/health/food.html 的食谱部分
export function RecipesView({ today: date, leftKcal }: { today: string; leftKcal: number }) {
  const [data, setData] = useState<RecipesRes | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState<"load" | "more" | null>(null);
  const [logged, setLogged] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  async function load(method: "GET" | "POST") {
    setBusy(method === "GET" ? "load" : "more"); setErr(false);
    try { setData(await api<RecipesRes>("/api/recipes", { method })); } catch { setErr(true); } finally { setBusy(null); }
  }
  useEffect(() => { void load("GET"); }, []);
  async function use(r: Recipe) {
    await api("/api/recipes/use", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: data!.date, mealType: data!.mealType, recipeId: r.id }) });
    setLogged((xs) => [...xs, r.id]);
  }
  const label = data ? (data.date !== date && data.mealType === "breakfast" ? "明天早餐" : MEAL_LABEL[data.mealType]) : "";
  const verb = `记为${label}`;
  return (
    <div className="wrap stack" style={{ marginTop: 16 }}>
      <section>
        <div className="sec-h"><h2>{label || "推荐"}</h2>{data && <span className="meta num">还可以吃 {num(Math.max(0, leftKcal))} 千卡</span>}</div>
        {!data && !err && <div className="recipe-grid">{[0, 1].map((i) => <div className="rec-card sk-card" key={i}><div className="rec-main"><span className="mono" /><div className="body"><div className="sk w60" /><div className="sk w90" /></div></div></div>)}</div>}
        {err && <div className="group"><div className="state-box"><div className="st-sub">推荐暂时生成不了</div><button type="button" className="btn btn-gray btn-sm" onClick={() => void load("GET")}>重试</button></div></div>}
        {data && (
          <div className="recipe-grid">
            {data.recipes.map((r) => {
              const done = logged.includes(r.id);
              return (
                <div className={`rec-card${open === r.id ? " open" : ""}`} key={r.id}>
                  <div className="rec-main">
                    <span className="mono" data-i="bowl" />
                    <div className="body"><div className="title">{r.name}</div><div className="sub num">约 {r.kcal} 千卡 · 蛋白质 {r.proteinG} 克 · 碳水 {r.carbG} 克 · 脂肪 {r.fatG} 克</div>{r.note && <div className="sub">{r.note}</div>}</div>
                    <button type="button" className="btn btn-tinted btn-sm" disabled={done} onClick={() => void use(r)}>{done ? "已记录" : verb}</button>
                  </div>
                  <button type="button" className="rec-toggle" onClick={() => setOpen(open === r.id ? null : r.id)}><span>用料与做法</span><svg viewBox="0 0 12 7" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M1 1l5 5 5-5" /></svg></button>
                  <div className="rec-detail"><div><div className="rec-detail-inner"><div className="k">用料</div><div>{r.ingredients}</div><div className="k">做法</div><ol>{r.steps.map((s, i) => <li key={i}>{s}</li>)}</ol></div></div></div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      {data && <button type="button" className="btn btn-gray btn-block" disabled={busy !== null} onClick={() => void load("POST")}>{busy === "more" ? "生成中…" : "换一批"}</button>}
    </div>
  );
}
