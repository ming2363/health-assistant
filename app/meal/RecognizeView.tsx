"use client";
import { useState } from "react";
import { formatSeconds, type StageState } from "./recognize-logic";

const STEPS: Array<{ key: "look" | "match" | "calc"; label: string }> = [{ key: "look", label: "看图" }, { key: "match", label: "查食物库" }, { key: "calc", label: "算营养" }];

// 阶段进度：等待（灰点）、进行中（转圈）、完成（打勾 + 用时）；看图下方逐字显示观察文字，查食物库下方列出匹配到的条目
export function StagePanel({ stages, thought, refs, collapsed, onToggle }: { stages: Record<"look" | "match" | "calc", StageState>; thought: string; refs: Array<{ index: number; label: string }>; collapsed: boolean; onToggle: () => void }) {
  const total = (["look", "match", "calc"] as const).reduce((s, k) => s + (stages[k].ms ?? 0), 0);
  const allDone = STEPS.every((s) => stages[s.key].state === "done");
  return (
    <section className="group stage-panel">
      <button type="button" className="stage-summary" onClick={onToggle}>{allDone ? `识别完成 · 用时 ${formatSeconds(total)}` : "识别中"}<span className="chev" style={{ transform: collapsed ? "rotate(90deg)" : "rotate(-90deg)" }} /></button>
      <div className={`stage-list${collapsed ? " collapsed" : ""}`}>
        {STEPS.map((s) => {
          const st = stages[s.key];
          return (
            <div className="stage-row" key={s.key}>
              <div className="stage-line">
                <span className={`stage-dot ${st.state}`}>{st.state === "done" && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>}{st.state === "run" && <svg className="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M12 3a9 9 0 1 0 9 9" /></svg>}</span>
                <span className="stage-name">{s.label}</span>
                {st.state === "done" && st.ms != null && <span className="stage-ms num">{formatSeconds(st.ms)}</span>}
              </div>
              {s.key === "look" && (thought || st.state === "run") && <div className="stage-thought">{thought}<span className={`caret${st.state === "run" ? "" : " hide"}`} /></div>}
              {s.key === "match" && refs.length > 0 && <div className="stage-refs">{refs.map((r) => <div key={r.index}>{r.label}</div>)}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// 照片缩略图：识别中有一道从上往下的浅色扫光
export function PhotoStrip({ photos, scanning }: { photos: string[]; scanning: boolean }) {
  if (!photos.length) return null;
  return (
    <div className="photo-strip">
      {photos.map((p, i) => <div className={`photo-thumb${scanning ? " scanning" : ""}`} key={i}><img src={p} alt={`餐食照片 ${i + 1}`} /></div>)}
    </div>
  );
}

export function useCollapsed() {
  const [collapsed, setCollapsed] = useState(false);
  return { collapsed, toggle: () => setCollapsed((v) => !v) };
}
