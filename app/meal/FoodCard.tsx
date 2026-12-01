"use client";
import { useRef, useState, type PointerEvent } from "react";
import { effectiveGrams, scale } from "@/lib/calc/nutrition";
import { activePortion, commitDraft, type CardItem } from "./recognize-logic";

// 食物卡片：名称 + 来源标签、克数步进（长按连续）、份量快捷选项、热量；点开看营养素、配料和估算依据
export function FoodCard({ item, index, flash, onPatch, onStep, onRemove }: { item: CardItem; index: number; flash: boolean; onPatch: (i: number, p: Partial<CardItem>) => void; onStep: (i: number, delta: number) => void; onRemove: (i: number) => void }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  const press = (e: PointerEvent, delta: number) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    onStep(index, delta);
    stop();
    // 定时器只发步进指令，克数由 MealClient 基于最新状态计算
    timer.current = setInterval(() => onStep(index, delta), 120);
  };
  const active = activePortion(item.portions ?? [], effectiveGrams(item));
  const ingredients = item.ingredients?.length ? item.ingredients.map((g) => `${g.name} ${g.grams} 克`) : (item.recipe ?? []).map(([n, g]) => `${n} ${g} 克`);
  return (
    <div className={`fcard${flash ? " flash" : ""}`} style={{ animationDelay: `${Math.min(index, 8) * 80}ms` }}>
      <div className="fcard-head">
        <span className="fname">{item.name}</span>
        <span className="ftag">{item.basisLabel}</span>
        <button type="button" className="del-btn" aria-label="删除" onClick={() => onRemove(index)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg></button>
      </div>
      <div className="fcard-body">
        <div className="gram-step">
          <button type="button" aria-label="减少 10 克" onPointerDown={(e) => press(e, -10)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}>−</button>
          <input type="number" inputMode="numeric" min={1} max={3000} step={10} aria-label={`${item.name}克数`} value={item.gramDraft ?? item.grams} onChange={(e) => onPatch(index, { gramDraft: e.target.value, edited: true })} onBlur={() => onPatch(index, commitDraft(item))} />
          <span>克</span>
          <button type="button" aria-label="增加 10 克" onPointerDown={(e) => press(e, 10)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}>+</button>
        </div>
        {!!item.portions?.length && (
          <div className="fportions">
            {item.portions.slice(0, 4).map((p, k) => <button type="button" key={k} className={active === k ? "on" : ""} onClick={() => onPatch(index, { grams: p.grams, edited: true, gramDraft: undefined })}>{p.label}</button>)}
          </div>
        )}
        <div className="fkcal num">{Math.round(scale(item.kcalPer100g, effectiveGrams(item))).toLocaleString()}<small>千卡</small></div>
      </div>
      <button type="button" className="fcard-more" onClick={() => setOpen((v) => !v)}>{open ? "收起" : "展开"}</button>
      {open && (
        <div className="fcard-detail">
          <div className="num">每 100 克：热量 {item.kcalPer100g} · 蛋白质 {item.proteinPer100g} 克 · 碳水 {item.carbPer100g} 克 · 脂肪 {item.fatPer100g} 克</div>
          {ingredients.length > 0 && <div>配料：{ingredients.join("、")}</div>}
          {item.gramsBasis && <div>估算依据：{item.gramsBasis}</div>}
        </div>
      )}
    </div>
  );
}
