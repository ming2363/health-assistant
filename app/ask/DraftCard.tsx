"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/components/api";
import { DRAFT_GROUPS, MULTI_FIELDS } from "@/lib/calc/draft-groups";
import { WORKOUT_KINDS } from "@/lib/server/workout-detail";

export type DraftOp = Record<string, any>;
export type Draft = { id: number; kind: "import" | "goal" | "delete"; ops: DraftOp[]; status: "pending" | "confirmed" | "cancelled" };

// 数值字段提交前转 number，其余保持字符串
// 时间类字段（HH:mm）保持字符串，其余多指标键转数值
const NUM = new Set(["kg", "totalMin", "sys", "dia", "value", "cm", "ml", "minutes", "kcal", "targetWeight", "planDays", ...Object.values(MULTI_FIELDS).flat().map(([k]) => k).filter((k) => k !== "bedTime" && k !== "wakeTime")]);
const FIELD: Record<string, string> = { weight: "kg", sleep: "totalMin", glucose: "value", waist: "cm", water: "ml" };
const UNIT: Record<string, string> = { weight: "kg", sleep: "分钟", glucose: "mmol/L", waist: "cm", water: "ml" };

const okIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9.5" /><path d="M8 12.5l2.8 2.8L16.5 9" /></svg>;
const chev = <svg className="dg-chev" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M2 4l4 4 4-4" /></svg>;

// 标记与样式移植自 prototype/v3/health/ask-draft.html
export function DraftCard({ draft, onDone }: { draft: Draft; onDone: (s: "confirmed" | "cancelled") => void }) {
  const [rows, setRows] = useState<DraftOp[]>(() => draft.ops.map((o) => ({ ...o })));
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (draft.status === "cancelled") return <div className="draft"><div className="draft-done off">已取消</div></div>;
  if (draft.status === "confirmed") {
    return (
      <div className="draft"><div className="draft-done ok">{okIcon}
        {draft.kind === "goal" ? (<><span>目标已更新</span><span className="sub">{rows[0]?.targetWeight} kg · {rows[0]?.planDays} 天</span><Link className="ref-link" href="/">今日页</Link></>)
          : draft.kind === "delete" ? (<><span>已删除 {rows.length} 条记录</span><Link className="ref-link" href="/data">查看数据</Link></>)
            : (<><span>已入库 {rows.length} 条</span><Link className="ref-link" href="/data">查看数据</Link></>)}
      </div></div>
    );
  }

  const upd = (i: number, k: string, v: string) => setRows((xs) => xs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const remove = (i: number) => setRows((xs) => xs.filter((_, j) => j !== i));
  const toOps = () => rows.map((r) => {
    const o: DraftOp = {};
    for (const [k, v] of Object.entries(r)) {
      if ((v === "" || v == null) && k !== "g" && k !== "date") continue;
      o[k] = NUM.has(k) ? Number(v) : v;
    }
    return o;
  });

  async function act(path: "confirm" | "cancel") {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      await api(`/api/ask/drafts/${draft.id}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: path === "confirm" ? JSON.stringify({ ops: toOps() }) : "{}" });
      onDone(path === "confirm" ? "confirmed" : "cancelled");
    } catch (e: any) {
      setErr(e?.code === "INVALID_INPUT" ? "格式有误，请检查日期和数值" : "操作失败，请刷新后重试");
    } finally { setBusy(false); }
  }

  const groups = [...new Set(rows.map((r) => r.g))];
  return (
    <div className="draft">
      {draft.kind === "import" && groups.map((g) => {
        const meta = DRAFT_GROUPS[g as keyof typeof DRAFT_GROUPS] ?? { name: g, color: "var(--tint)" };
        const items = rows.map((r, i) => [r, i] as const).filter(([r]) => r.g === g);
        return (
          <div className={`dg${closed[g] ? " closed" : ""}`} key={g}>
            <div className="dg-head" role="button" onClick={() => setClosed((c) => ({ ...c, [g]: !c[g] }))}>
              <span className="dg-dot" style={{ background: meta.color }} /><span className="dg-name">{meta.name}</span><span className="dg-count">{items.length} 条</span>{chev}
            </div>
            <div className="dg-rows">
              {items.map(([r, i]) => (
                <div className="dr" key={i}>
                  <input className="d" value={r.date} onChange={(e) => upd(i, "date", e.target.value)} aria-label="日期" />
                  {r.time != null && <input className="t" value={r.time} onChange={(e) => upd(i, "time", e.target.value)} aria-label="时间" />}
                  {g === "workout" ? (<>
                    <select className="k" value={r.kind} onChange={(e) => upd(i, "kind", e.target.value)} aria-label="运动类型">{WORKOUT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
                    <span className="pair"><input className="n" value={r.minutes ?? ""} placeholder="选填" onChange={(e) => upd(i, "minutes", e.target.value)} aria-label="时长" /><span className="u">分钟</span></span>
                    <span className="pair"><input className="n" value={r.kcal ?? ""} placeholder="选填" onChange={(e) => upd(i, "kcal", e.target.value)} aria-label="消耗" /><span className="u">千卡</span></span>
                  </>) : g === "bp" ? (<>
                    <span className="pair"><input className="n" value={r.sys} onChange={(e) => upd(i, "sys", e.target.value)} aria-label="收缩压" /><span className="u">/</span><input className="n" value={r.dia} onChange={(e) => upd(i, "dia", e.target.value)} aria-label="舒张压" /><span className="u">mmHg</span></span>
                  </>) : MULTI_FIELDS[g] ? (<>
                    {MULTI_FIELDS[g].filter(([k]) => r[k] != null).map(([k, label, unit]) => (
                      <span className="pair" key={k}><span className="u">{label}</span><input className={k === "bedTime" || k === "wakeTime" ? "t" : `n${k === "steps" || k === "bmrKcal" ? " w" : ""}`} value={r[k]} onChange={(e) => upd(i, k, e.target.value)} aria-label={label} />{unit && <span className="u">{unit}</span>}</span>
                    ))}
                  </>) : (<>
                    <span className="pair"><input className="n" value={r[FIELD[g]!]} onChange={(e) => upd(i, FIELD[g]!, e.target.value)} aria-label={meta.name} /><span className="u">{UNIT[g]}</span></span>
                  </>)}
                  <button type="button" className="x" aria-label="移除" onClick={() => remove(i)}>×</button>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {draft.kind === "goal" && (
        <div className="dg">
          <div className="dg-head"><span className="dg-dot" style={{ background: "var(--tint)" }} /><span className="dg-name">减重目标</span></div>
          <div className="dg-rows">
            <div className="dr"><span className="u lbl">目标体重</span><input className="n" value={rows[0]?.targetWeight ?? ""} onChange={(e) => upd(0, "targetWeight", e.target.value)} aria-label="目标体重" /><span className="u">kg</span></div>
            <div className="dr"><span className="u lbl">计划天数</span><input className="n" value={rows[0]?.planDays ?? ""} onChange={(e) => upd(0, "planDays", e.target.value)} aria-label="计划天数" /><span className="u">天</span></div>
          </div>
        </div>
      )}
      {draft.kind === "delete" && (
        <div className="dg">
          <div className="dg-head"><span className="dg-dot" style={{ background: "var(--red)" }} /><span className="dg-name">删除记录</span><span className="dg-count">{rows.length} 条</span></div>
          <div className="dg-rows">
            {rows.map((r, i) => (
              <div className="dr" key={i}><span className="fixed red">{r.label}</span><button type="button" className="x" aria-label="保留此行" onClick={() => remove(i)}>×</button></div>
            ))}
          </div>
        </div>
      )}
      <div className="draft-foot">
        <span className="draft-total">{err ? <span className="draft-err">{err}</span> : draft.kind === "goal" ? "" : `共 ${rows.length} 条`}</span>
        <button type="button" className="text-btn" disabled={busy} onClick={() => void act("cancel")}>取消</button>
        <button type="button" className={`btn btn-sm${draft.kind === "delete" ? "" : " btn-fill"}`} style={draft.kind === "delete" ? { background: "var(--red)", color: "#fff" } : undefined} disabled={busy || !rows.length} onClick={() => void act("confirm")}>
          {draft.kind === "goal" ? "确认修改" : draft.kind === "delete" ? "确认删除" : "确认入库"}
        </button>
      </div>
    </div>
  );
}
