"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/components/api";
import { Sheet } from "@/components/Sheet";
import { scale } from "@/lib/calc/nutrition";
import type { CardItem } from "./recognize-logic";

type FoodHit = { id: string; source: string; sourceLabel: string; name: string; nameZh: string; kind: "food" | "dish"; kcal: number; protein: number; fat: number; carb: number; portions: Array<{ label: string; grams: number }>; recipe: Array<[string, number]> | null };
type Dish = { id: number; name: string; portionGrams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number };
const TABS = [["food", "食物库"], ["dish", "我的菜品"], ["manual", "手动填写"]] as const;
type Tab = (typeof TABS)[number][0];
export const cutName = (s: string) => (s.length > 32 ? s.slice(0, 32) : s);

// 从食物库 / 我的菜品 / 手动填写添加一项，不调用 AI
export function AddFoodSheet({ open, initialTab = "food", onClose, onAdd }: { open: boolean; initialTab?: Tab; onClose: () => void; onAdd: (i: CardItem) => void }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  useEffect(() => { if (open) setTab(initialTab); }, [open, initialTab]);
  return (
    <Sheet open={open} onClose={onClose} title="添加食物">
      <div className="seg" style={{ margin: "0 0 12px" }}>{TABS.map(([k, l]) => <button key={k} type="button" className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === "food" && <FoodTab onAdd={onAdd} />}
      {tab === "dish" && <DishTab onAdd={onAdd} />}
      {tab === "manual" && <ManualTab onAdd={onAdd} />}
    </Sheet>
  );
}

function FoodTab({ onAdd }: { onAdd: (i: CardItem) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<FoodHit[] | null>(null);
  const [cur, setCur] = useState<FoodHit | null>(null);
  const [grams, setGrams] = useState(100);
  useEffect(() => {
    const key = q.trim();
    if (!key) { setHits(null); return; }
    const t = setTimeout(() => { api<{ foods: FoodHit[] }>(`/api/foods/search?q=${encodeURIComponent(key)}`).then((r) => setHits(r.foods)).catch(() => setHits([])); }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const pick = (f: FoodHit) => { setCur(f); setGrams(f.portions[0]?.grams ?? 100); };
  const add = () => {
    if (!cur || !(grams >= 1 && grams <= 3000)) return;
    onAdd({ name: cutName(cur.nameZh), grams: Math.round(grams), kcalPer100g: cur.kcal, proteinPer100g: cur.protein, carbPer100g: cur.carb, fatPer100g: cur.fat, source: "food", dishId: null, foodId: cur.id, basis: "food", basisLabel: cur.sourceLabel, gramsBasis: null, portions: cur.portions, ingredients: [], confidence: 1, recipe: cur.recipe, edited: false, pickedFromLibrary: false });
    setCur(null);
  };
  if (cur) {
    return (
      <div className="group">
        <div className="af-head"><button type="button" className="text-btn" onClick={() => setCur(null)}>返回</button><span>{cur.nameZh}</span></div>
        <div className="field"><label>克数</label><input type="number" inputMode="numeric" min={1} max={3000} value={grams} onChange={(e) => setGrams(Number(e.target.value))} /><span className="unit">克</span></div>
        {!!cur.portions.length && <div className="af-portions">{cur.portions.map((p, i) => <button type="button" key={i} className={p.grams === grams ? "on" : ""} onClick={() => setGrams(p.grams)}>{p.label}</button>)}</div>}
        <div className="af-kcal num">热量 {Math.round(scale(cur.kcal, grams))} 千卡</div>
        <button type="button" className="btn btn-fill btn-block" disabled={!(grams >= 1 && grams <= 3000)} onClick={add}>加入</button>
      </div>
    );
  }
  return (
    <div className="group">
      <div className="dish-search"><input className="input" type="search" placeholder="搜索食物库" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {hits && hits.length === 0 && <div className="state-box"><div className="st-sub">没有找到</div></div>}
      <div className="dish-list">
        {hits?.map((f) => (
          <button type="button" key={f.id} className="row" onClick={() => pick(f)}>
            <span className="body" style={{ display: "block" }}><span className="title" style={{ display: "block" }}>{cutName(f.nameZh)}</span><span className="sub" style={{ display: "block" }}>{f.sourceLabel}</span></span>
            <span className="val num">{f.kcal} 千卡/100克</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function DishTab({ onAdd }: { onAdd: (i: CardItem) => void }) {
  const [q, setQ] = useState("");
  const [dishes, setDishes] = useState<Dish[]>([]);
  useEffect(() => { api<{ dishes: Dish[] }>(`/api/dishes${q ? `?q=${encodeURIComponent(q)}` : ""}`).then((r) => setDishes(r.dishes)).catch(() => {}); }, [q]);
  return (
    <div className="group">
      <div className="dish-search"><input className="input" type="search" placeholder="搜索我的菜品" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="dish-list">
        {dishes.map((d) => (
          <button type="button" key={d.id} className="row" onClick={() => onAdd({ name: d.name, grams: d.portionGrams, kcalPer100g: d.kcalPer100g, proteinPer100g: d.proteinPer100g, carbPer100g: d.carbPer100g, fatPer100g: d.fatPer100g, source: "dish", dishId: d.id, foodId: null, basis: "dish", basisLabel: "我的菜品", gramsBasis: null, portions: [{ label: "一份", grams: d.portionGrams }], ingredients: [], confidence: 1, edited: false, pickedFromLibrary: true })}>
            <span className="body" style={{ display: "block" }}><span className="title" style={{ display: "block" }}>{d.name}</span><span className="sub num" style={{ display: "block" }}>{d.portionGrams} 克/份 · {Math.round(scale(d.kcalPer100g, d.portionGrams))} 千卡</span></span>
          </button>
        ))}
        {!dishes.length && <div className="state-box"><div className="st-sub">还没有菜品</div></div>}
      </div>
    </div>
  );
}

// 手动填写：名称、克数、热量必填，三大营养素可空
function ManualTab({ onAdd }: { onAdd: (i: CardItem) => void }) {
  const [err, setErr] = useState(false);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get("name") ?? "").trim();
    const grams = Math.round(Number(fd.get("grams")));
    const kcalPer100g = Number(fd.get("kcal100"));
    if (!name || !(grams >= 1 && grams <= 3000) || !(kcalPer100g >= 0 && kcalPer100g <= 900)) { setErr(true); return; }
    const n = (k: string) => Number(fd.get(k)) || 0;
    onAdd({ name, grams, kcalPer100g, proteinPer100g: n("p100"), carbPer100g: n("c100"), fatPer100g: n("f100"), source: "manual", dishId: null, foodId: null, basis: "manual", basisLabel: "手动", gramsBasis: null, portions: [], ingredients: [], confidence: 1, edited: false, pickedFromLibrary: false });
  }
  return (
    <form className="group" onSubmit={submit}>
      <div className="field"><label>名称</label><input name="name" type="text" placeholder="如：杂粮饭" /></div>
      <div className="field"><label>克数</label><input name="grams" type="number" inputMode="numeric" defaultValue={150} /><span className="unit">克</span></div>
      <div className="field"><label>每100克热量</label><input name="kcal100" type="number" inputMode="numeric" defaultValue={116} /><span className="unit">千卡</span></div>
      <div className="field"><label>蛋白质/100克</label><input name="p100" type="number" inputMode="decimal" step={0.1} /><span className="unit">克</span></div>
      <div className="field"><label>碳水/100克</label><input name="c100" type="number" inputMode="decimal" step={0.1} /><span className="unit">克</span></div>
      <div className="field"><label>脂肪/100克</label><input name="f100" type="number" inputMode="decimal" step={0.1} /><span className="unit">克</span></div>
      <div style={{ padding: 14 }}><button type="submit" className="btn btn-fill btn-block">添加</button></div>
      {err && <div className="form-fail">名称、克数（1–3000）和热量（0–900）必填</div>}
    </form>
  );
}
