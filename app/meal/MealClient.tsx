"use client";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { MEAL_LABEL, MEAL_TYPES, mealTypeAt, type MealType } from "@/lib/calc/meal-type";
import { effectiveGrams, itemTotals, scale, settleGrams } from "@/lib/calc/nutrition";
import { compressImage } from "@/components/compress";
import { VoiceButton } from "@/components/VoiceButton";
import { ModelPicker } from "@/components/ModelPicker";
import { api } from "@/components/api";
import { readEvents } from "@/components/sse-client";
import { Icon } from "@/components/Icons";
import { AddFoodSheet } from "./AddFoodSheet";
import { FoodCard } from "./FoodCard";
import { PhotoStrip, StagePanel } from "./RecognizeView";
import { fetchFollow, mergeItems, stepItem, type CardItem, type StageState } from "./recognize-logic";
import "./meal.css";

type Dish = { id: number; name: string; portionGrams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number };
const MODES = [["photo", "拍照"], ["text", "文字"], ["dish", "我的菜品"], ["food", "食物库"]] as const;
type Mode = (typeof MODES)[number][0];
const num = (v: number) => Math.round(v).toLocaleString();
const tint = (s: string) => `t${[...s].reduce((h, c) => h + c.charCodeAt(0), 0) % 4}`;
const IDLE: Record<"look" | "match" | "calc", StageState> = { look: { state: "wait" }, match: { state: "wait" }, calc: { state: "wait" } };
const fileUrl = (p: string) => `/health/api/files/${p.split("/").map(encodeURIComponent).join("/")}`;

// 标记与样式移植自 prototype/v2/health/meal.html；识别视图按设计文档 6 节「记一餐」
export function MealClient({ today, initialMode, initialMeal, initialDate, initialId }: { today: string; initialMode?: string; initialMeal?: string; initialDate?: string; initialId?: string }) {
  const [meal, setMeal] = useState<MealType>(() => (MEAL_TYPES.includes(initialMeal as MealType) ? (initialMeal as MealType) : mealTypeAt(new Date().getHours())));
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(initialDate ?? "") ? initialDate! : today);
  const [mode, setMode] = useState<Mode>(() => (MODES.some(([k]) => k === initialMode) ? (initialMode as Mode) : "photo"));
  const [photos, setPhotos] = useState<Array<{ file: Blob; url: string }>>([]);
  const [note, setNote] = useState("");
  const [text, setText] = useState("");
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [q, setQ] = useState("");
  const [model, setModel] = useState<string | null>(null);
  const [items, setItems] = useState<CardItem[]>([]);
  const [mealId, setMealId] = useState<number | null>(null);
  const [state, setState] = useState<"input" | "recognizing" | "error" | "normal">("input");
  const [stages, setStages] = useState(IDLE);
  const [thought, setThought] = useState("");
  const [refs, setRefs] = useState<Array<{ index: number; label: string }>>([]);
  const [flash, setFlash] = useState<Set<number>>(new Set());
  const [remotePhotos, setRemotePhotos] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<"food" | "dish" | "manual">("food");
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [collapsed, setCollapsed] = useState(true);
  const aborter = useRef<AbortController | null>(null);

  // 「我的菜品」页签：进入或搜索时拉取列表（接口已按使用次数排序）
  useEffect(() => { if (mode === "dish") api<{ dishes: Dish[] }>("/api/dishes" + (q ? `?q=${encodeURIComponent(q)}` : "")).then((r) => setDishes(r.dishes)).catch(() => {}); }, [mode, q]);
  const picked = useMemo(() => new Set(items.map((i) => i.dishId).filter((x): x is number => x != null)), [items]);
  const totals = useMemo(() => itemTotals(items.map((i) => ({ grams: effectiveGrams(i), kcal_per100g: i.kcalPer100g, protein_per100g: i.proteinPer100g, carb_per100g: i.carbPer100g, fat_per100g: i.fatPer100g }))), [items]);
  const scanning = state === "recognizing" && stages.look.state === "run";
  const showStages = state !== "input" && (mealId != null || stages.look.state !== "wait");

  // 从记录进入或刷新：接着看识别中的草稿
  useEffect(() => {
    if (!initialId) return;
    api<{ meal: { id: number; status: string; date: string; mealType: MealType; text: string | null; photos: string[]; recognizeLog: { items: CardItem[]; thought?: string; refs?: Array<{ index: number; label: string }>; stagesMs?: Record<"look" | "match" | "calc", number> } | null } }>(`/api/meals/${initialId}`)
      .then(({ meal: m }) => {
        setMealId(m.id); setDate(m.date); setMeal(m.mealType);
        setRemotePhotos(m.photos.map(fileUrl));
        if (m.text && m.photos.length) setNote(m.text); else if (m.text) setText(m.text);
        setMode(m.photos.length ? "photo" : "text");
        if (m.status === "saved") { location.href = "/health"; return; }
        if (m.status === "recognizing") { setState("recognizing"); void follow(`/api/meals/${m.id}/events`); return; }
        if (m.status === "failed") { setState("error"); return; }
        setItems((m.recognizeLog?.items ?? []).map((i) => ({ ...i, edited: false, pickedFromLibrary: false })));
        const ms = m.recognizeLog?.stagesMs;
        setThought(m.recognizeLog?.thought ?? ""); setRefs(m.recognizeLog?.refs ?? []);
        setStages({ look: { state: "done", ms: ms?.look }, match: { state: "done", ms: ms?.match }, calc: { state: "done", ms: ms?.calc } });
        setState("normal");
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => aborter.current?.abort(), []);

  function apply(e: { event: string; data: any }) {
    const d = e.data;
    if (e.event === "stage") {
      setStages((s) => ({ ...s, [d.key]: d.state === "done" ? { state: "done", ms: d.ms } : { state: "run" } }));
      if (d.key === "look" && d.state === "start") setState("recognizing");
    } else if (e.event === "thought") setThought((t) => (d.reset ? "" : t) + d.text);
    else if (e.event === "matches") setRefs(d.refs ?? []);
    else if (e.event === "items") {
      const { items: merged, changed } = mergeItems(itemsRef.current, d.items);
      itemsRef.current = merged;
      setItems(merged);
      setFlash(changed);
      if (changed.size) setTimeout(() => setFlash(new Set()), 600);
    } else if (e.event === "done") setState(d.status === "pending_confirm" ? "normal" : "error");
  }
  const itemsRef = useRef<CardItem[]>([]);
  itemsRef.current = items;

  // 读事件流：POST 提交用 fetch 读表单响应；刷新后用 GET 接着看
  async function follow(path: string, init?: RequestInit) {
    aborter.current?.abort();
    const ctrl = new AbortController();
    aborter.current = ctrl;
    const res = await fetchFollow(`/health${path}`, { credentials: "same-origin", ...init, signal: ctrl.signal });
    if (!res) return;
    if (!res.ok) { setState("error"); return; }
    // 草稿 id 写进地址：刷新、重试都靠它
    const id = Number(res.headers.get("x-meal-id"));
    if (id) { setMealId(id); history.replaceState(null, "", `${location.pathname}?id=${id}`); }
    try { for await (const e of readEvents(res)) apply(e); } catch { /* 页面离开或网络断开：草稿在服务端继续 */ }
  }

  async function recognize(again: boolean) {
    const fd = new FormData();
    fd.set("date", date); fd.set("mealType", meal);
    if (model) fd.set("model", model);
    if (again && mealId) fd.set("mealId", String(mealId));
    else if (mode === "photo") { if (!photos.length) return; fd.set("text", note); for (const p of photos) fd.append("photos", p.file, "meal.jpg"); }
    else { if (!text.trim()) return; fd.set("text", text); }
    setThought(""); setRefs([]); setFlash(new Set()); setItems([]); itemsRef.current = []; setStages(IDLE); setCollapsed(true);
    setState("recognizing");
    await follow("/api/meals/recognize", { method: "POST", body: fd });
  }

  const patch = (idx: number, p: Partial<CardItem>) => setItems((xs) => xs.map((x, i) => (i === idx ? { ...x, ...p, grams: p.grams != null ? Math.max(1, Math.round(p.grams)) : x.grams, edited: true } : x)));
  // 长按时每次都基于最新状态步进
  const step = (idx: number, delta: number) => setItems((xs) => xs.map((x, i) => (i === idx ? { ...x, ...stepItem(x, delta), edited: true } : x)));
  function toggleDish(d: Dish) {
    setItems((xs) => (xs.some((x) => x.dishId === d.id) ? xs.filter((x) => x.dishId !== d.id) : [...xs, { name: d.name, grams: d.portionGrams, kcalPer100g: d.kcalPer100g, proteinPer100g: d.proteinPer100g, carbPer100g: d.carbPer100g, fatPer100g: d.fatPer100g, source: "dish", dishId: d.id, foodId: null, basis: "dish", basisLabel: "我的菜品", gramsBasis: null, portions: [{ label: "一份", grams: d.portionGrams }], ingredients: [], confidence: 1, edited: false, pickedFromLibrary: true }]));
  }
  async function addPhotos(files: FileList | File[]) {
    const list = [...files].slice(0, 3 - photos.length);
    const next = [...photos];
    for (const f of list) { const blob = await compressImage(f); next.push({ file: blob, url: URL.createObjectURL(blob) }); }
    setPhotos(next);
  }
  const pickFile = () => document.querySelector<HTMLInputElement>('#panelPhoto input[type="file"]')?.click();

  async function save() {
    const settled = items.map(({ gramDraft: _d, ...it }) => ({ ...it, grams: settleGrams(it) }));
    if (settled.some((it) => !it.name.trim() || it.grams < 1 || it.grams > 3000)) { setSaveErr("每项需要名称，克数在 1–3000 之间"); return; }
    setItems(settled); setSaveErr(null); setSaving(true);
    try {
      const body = JSON.stringify({ items: settled, date, mealType: meal });
      if (mealId) await api(`/api/meals/${mealId}/confirm`, { method: "POST", headers: { "content-type": "application/json" }, body });
      else await api("/api/meals", { method: "POST", headers: { "content-type": "application/json" }, body });
      location.href = "/health";
    } catch { setSaveErr("保存失败"); } finally { setSaving(false); }
  }

  const photoUrls = mealId && remotePhotos.length ? remotePhotos : photos.map((p) => p.url);
  const done = state === "normal";

  return (
    <div className="wrap">
      {state === "input" && (
        <div className="meal-grid stack">
          <div className="stack">
            <section className="group pad meal-meta">
              <div className="seg">{MEAL_TYPES.map((k) => <button key={k} type="button" className={meal === k ? "on" : ""} onClick={() => setMeal(k)}>{MEAL_LABEL[k]}</button>)}</div>
              <div className="meal-bar" style={{ padding: "2px 0 0" }}><label htmlFor="mealDate">日期</label><input id="mealDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            </section>
            <section className="stack" style={{ gap: 12 }}>
              <div className="seg">{MODES.map(([k, l]) => <button key={k} type="button" className={mode === k ? "on" : ""} onClick={() => (k === "food" ? (setAddTab("food"), setAddOpen(true)) : setMode(k))}>{l}</button>)}</div>
              {mode === "photo" && (
                <div className="group pad stack" id="panelPhoto" style={{ gap: 14 }}>
                  <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { void addPhotos(e.target.files ?? []); e.target.value = ""; }} />
                  {photos.length === 0 ? (
                    <div className={`dropzone${drag ? " drag" : ""}`} onClick={pickFile} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e: DragEvent) => { e.preventDefault(); setDrag(false); void addPhotos(e.dataTransfer.files); }}>
                      <Icon name="camera" size={36} />
                      <div className="dz-title"><span className="mobile-txt">拍照</span><span className="desktop-txt">选择图片</span></div>
                      <div className="dz-sub"><span className="mobile-txt">拍摄餐食或从相册选图，最多 3 张</span><span className="desktop-txt">点击选择或将餐食图片拖拽到这里，最多 3 张</span></div>
                    </div>
                  ) : (
                    <div className="photo-strip editing">
                      {photos.map((p, i) => <div className="photo-thumb" key={p.url}><img src={p.url} alt={`餐食照片 ${i + 1}`} /><button type="button" className="photo-del" aria-label="删除照片" onClick={() => setPhotos((xs) => xs.filter((_, k) => k !== i))}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg></button></div>)}
                      {photos.length < 3 && <button type="button" className="photo-add" onClick={pickFile}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></button>}
                    </div>
                  )}
                  <input className="input" type="text" placeholder="补充说明（可选，如：米饭只吃了一半）" value={note} onChange={(e) => setNote(e.target.value)} />
                  <button type="button" className="btn btn-fill btn-block" onClick={() => void recognize(false)}>识别</button>
                  <ModelPicker purpose="vision" value={model} onChange={setModel} />
                </div>
              )}
              {mode === "text" && (
                <div className="group">
                  <div className="voice-box">
                    <textarea placeholder="写下吃了什么和大概份量，例如：一碗白粥，一个煮鸡蛋，半盘番茄炒蛋" value={text} onChange={(e) => setText(e.target.value)} />
                    <div className="voice-bar"><VoiceButton onText={(t) => setText((s) => (s ? `${s}，${t}` : t))} /><button type="button" className="btn btn-fill btn-sm" onClick={() => void recognize(false)}>识别</button></div>
                    <div style={{ padding: "0 16px 14px" }}><ModelPicker purpose="text" value={model} onChange={setModel} /></div>
                  </div>
                </div>
              )}
              {mode === "dish" && (
                <div className="group">
                  <div className="dish-search"><input className="input" type="search" placeholder="搜索我的菜品" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                  <div className="dish-list">
                    {dishes.map((d) => (
                      <button type="button" key={d.id} className={`row${picked.has(d.id) ? " checked" : ""}`} onClick={() => toggleDish(d)}>
                        <span className={`mono ${tint(d.name)}`} data-i="bowl" />
                        <span className="body"><span className="title" style={{ display: "block" }}>{d.name}</span><span className="sub num" style={{ display: "block" }}>{d.portionGrams} 克/份 · {Math.round(scale(d.kcalPer100g, d.portionGrams))} 千卡</span></span>
                        <span className="dish-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg></span>
                      </button>
                    ))}
                    {!dishes.length && <div className="state-box"><div className="st-sub">还没有菜品</div></div>}
                  </div>
                </div>
              )}
            </section>
          </div>
          {(mode === "dish" || mode === "food" || items.length > 0) && (
            <section className="stack">
              <div className="sec-h"><h2>食物清单</h2><span className="meta num">{items.length} 项</span><button type="button" className="link" onClick={() => setAddOpen(true)}>添加一项</button></div>
              <div className="group">{items.length === 0 ? <div className="state-box"><div className="st-sub">还没有食物</div></div> : items.map((it, idx) => <FoodCard key={idx} item={it} index={idx} flash={false} onPatch={patch} onStep={step} onRemove={(i) => setItems((xs) => xs.filter((_, k) => k !== i))} />)}</div>
              <SaveBar items={items} totals={totals} saving={saving} saveErr={saveErr} onSave={save} disabled={false} />
            </section>
          )}
        </div>
      )}

      {(state === "recognizing" || state === "normal" || state === "error") && (
        <div className="recog-grid">
          <div className="recog-left stack">
            <section className="group pad meal-meta">
              <div className="seg">{MEAL_TYPES.map((k) => <button key={k} type="button" className={meal === k ? "on" : ""} onClick={() => setMeal(k)}>{MEAL_LABEL[k]}</button>)}</div>
              <div className="meal-bar" style={{ padding: "2px 0 0" }}><label htmlFor="mealDate">日期</label><input id="mealDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            </section>
            <PhotoStrip photos={photoUrls} scanning={scanning} />
            {showStages && <StagePanel stages={stages} thought={thought} refs={refs} collapsed={collapsed && done} onToggle={() => setCollapsed((v) => !v)} />}
          </div>
          <section className="recog-right stack">
            {state === "error" && (
              <div className="group"><div className="state-box">
                <div className="state-actions">
                  <button type="button" className="btn btn-fill btn-sm" onClick={() => void recognize(true)}>重试</button>
                  <button type="button" className="btn btn-gray btn-sm" onClick={() => { setAddTab("food"); setAddOpen(true); }}>从食物库添加</button>
                  <button type="button" className="btn btn-gray btn-sm" onClick={() => { setAddTab("manual"); setAddOpen(true); }}>手动填写</button>
                </div>
              </div></div>
            )}
            {(state === "recognizing" || state === "normal") && (
              <>
                <div className="sec-h"><h2>食物清单</h2><span className="meta num">{items.length} 项</span></div>
                <div className="fcards">
                  {state === "normal" && items.length === 0 && <div className="group"><div className="state-box"><div className="st-sub">清单为空</div></div></div>}
                  {items.map((it, idx) => <FoodCard key={idx} item={it} index={idx} flash={flash.has(idx)} onPatch={patch} onStep={step} onRemove={(i) => setItems((xs) => xs.filter((_, k) => k !== i))} />)}
                  <button type="button" className="fcard-add" onClick={() => setAddOpen(true)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>添加食物</button>
                </div>
                <SaveBar items={items} totals={totals} saving={saving} saveErr={saveErr} onSave={save} disabled={!done} />
              </>
            )}
          </section>
        </div>
      )}

      <AddFoodSheet open={addOpen} initialTab={addTab} onClose={() => setAddOpen(false)} onAdd={(i) => { setItems((xs) => [...xs, i]); if (state === "error") setState("normal"); }} />
    </div>
  );
}

// 底部固定栏：合计热量（数字滚动）和保存
type Totals = { kcal: number; protein: number; carb: number; fat: number };
function SaveBar({ items, totals, saving, saveErr, onSave, disabled }: { items: CardItem[]; totals: Totals; saving: boolean; saveErr: string | null; onSave: () => void; disabled: boolean; totalMs?: number }) {
  const shown = useRolling(totals.kcal);
  return (
    <div className="recog-bar">
      {saveErr && <div className="form-fail" style={{ margin: "0 0 10px" }}>{saveErr}</div>}
      <div className="rb-total"><span>合计</span><span className="rb-kcal num">{num(shown)}<small>千卡</small></span></div>
      <div className="rb-macros num"><span>蛋白质<b>{Math.round(totals.protein)} 克</b></span><span>碳水<b>{Math.round(totals.carb)} 克</b></span><span>脂肪<b>{Math.round(totals.fat)} 克</b></span></div>
      <button type="button" className="btn btn-fill btn-block" disabled={disabled || !items.length || saving} onClick={onSave}>保存</button>
    </div>
  );
}

// 合计热量从旧值滚动到新值，300 毫秒
function useRolling(value: number): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now(); const a = from.current; const b = value;
    if (a === b) return;
    let raf = 0;
    const tick = (t: number) => { const k = Math.min(1, (t - start) / 300); setShown(a + (b - a) * k); if (k < 1) raf = requestAnimationFrame(tick); else from.current = b; };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}
