"use client";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/components/api";
import { DateInput } from "@/components/DateInput";
import { Shell } from "@/components/Shell";
import { today } from "@/lib/server/time";
import { WORKOUT_KINDS, type WorkoutDetail } from "@/lib/server/workout-detail";
import "./workouts.css";

type Workout = { id: number; date: string; kind: string; minutes: number; kcal: number; detail?: WorkoutDetail | null };
type Act = { date: string; steps?: number; activeKcal?: number; distanceKm?: number };
const MET: Record<string, number> = { 快走: 4.3, 跑步: 9, 骑行: 6.8, 力量训练: 5, 游泳: 8, 跳绳: 11, 瑜伽: 3, 徒步: 6, 球类: 7, 其他: 4 };
const ZONES: Array<[string, string]> = [["热身", "#32ADE6"], ["燃脂", "var(--green)"], ["有氧", "var(--yellow)"], ["无氧", "var(--orange)"], ["极限", "var(--red)"]];
const pad2 = (n: number) => String(n).padStart(2, "0");
const md = (d: string) => { const p = d.split("-"); return `${Number(p[1])}月${Number(p[2])}日`; };
const fmtClock = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h > 0 ? `${h}:${pad2(m)}:${pad2(x)}` : `${m}:${pad2(x)}`; };
const fmtPace = (s: number) => `${Math.floor(s / 60)}'${pad2(s % 60)}"`;
const fmtDay = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
function mondayOf(d: Date): Date { const x = new Date(d); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); return x; }

// 逐点曲线：SVG 折线，纵轴自适应 min/max
function Curve({ data, color, fmt }: { data: number[]; color: string; fmt: (n: number) => string }) {
  if (data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data), span = max - min || 1;
  const W = 300, H = 72, p = 4;
  const pts = data.map((v, i) => `${(p + (i / (data.length - 1)) * (W - 2 * p)).toFixed(1)},${(p + (1 - (v - min) / span) * (H - 2 * p)).toFixed(1)}`).join(" ");
  return (
    <div className="wd-curve">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        <polyline points={pts} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="wd-curve-axis num"><span>{fmt(max)}</span><span>{fmt(min)}</span></div>
    </div>
  );
}

export function WorkoutsClient() {
  const T = today();
  const [rows, setRows] = useState<Workout[]>([]);
  const [act, setAct] = useState<Act | null>(null);
  const [weight, setWeight] = useState(70);
  const [kind, setKind] = useState("跑步");
  const [minutes, setMinutes] = useState("30");
  const [kcal, setKcal] = useState("");
  const [kcalDirty, setKcalDirty] = useState(false);
  const [date, setDate] = useState(T);
  const [editingId, setEditingId] = useState<number | null>(null);
  const sp = useSearchParams();
  // 当日详情页带 ?id= 进入时直接展开对应运动详情
  const [detailId, setDetailId] = useState<number | null>(() => (/^\d+$/.test(sp.get("id") ?? "") ? Number(sp.get("id")) : null));
  const [busy, setBusy] = useState(false);

  const weekStart = useMemo(() => fmtDay(mondayOf(new Date())), []);
  const prevStart = useMemo(() => { const d = mondayOf(new Date()); d.setDate(d.getDate() - 7); return fmtDay(d); }, []);

  async function load() {
    const from = sp.get("id") ? "2000-01-01" : prevStart;
    const [w, m] = await Promise.all([
      api<{ rows: Workout[] }>(`/api/workouts?from=${from}&to=${T}`),
      api<{ weights: Array<{ kg: number }>; activities: Act[] }>("/api/metrics?range=week").catch(() => ({ weights: [], activities: [] })),
    ]);
    setRows(w.rows.slice().reverse());
    setAct(m.activities.find((a) => a.date === T) ?? null);
    if (m.weights.length) setWeight(m.weights[m.weights.length - 1]!.kg);
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const est = Math.round((MET[kind] ?? 4) * weight * (Number(minutes) || 0) / 60);
  const shownKcal = kcalDirty ? kcal : String(est);

  async function save() {
    if (busy) return;
    setBusy(true);
    const body = { date, kind, minutes: Math.max(1, Number(minutes) || 0), kcal: Math.max(0, Number(shownKcal) || 0) };
    try {
      if (editingId) {
        const prev = rows.find((r) => r.id === editingId);
        await api(`/api/workouts/${editingId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, detail: prev?.detail ?? null }) });
      } else {
        await api("/api/workouts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      }
      setEditingId(null); setKcalDirty(false); setMinutes("30"); setDate(T); setKcal("");
      await load();
    } finally { setBusy(false); }
  }
  async function remove(id: number) { await api(`/api/workouts/${id}`, { method: "DELETE" }); if (detailId === id) setDetailId(null); await load(); }
  function edit(r: Workout) {
    setEditingId(r.id); setKind(r.kind); setMinutes(String(r.minutes)); setKcal(String(r.kcal)); setKcalDirty(true); setDate(r.date);
    document.getElementById("woForm")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const week = rows.filter((r) => r.date >= weekStart && r.date <= T);
  const prevWeek = rows.filter((r) => r.date >= prevStart && r.date < weekStart);
  const wkMin = week.reduce((s, r) => s + r.minutes, 0);
  const wkKcal = week.reduce((s, r) => s + r.kcal, 0);
  const cmpMin = wkMin - prevWeek.reduce((s, r) => s + r.minutes, 0);
  const weekDates = Array.from({ length: 7 }, (_, i) => { const d = mondayOf(new Date()); d.setDate(d.getDate() + i); return fmtDay(d); });
  const dayMin = weekDates.map((d) => rows.filter((r) => r.date === d).reduce((s, r) => s + r.minutes, 0));
  const barMax = Math.max(...dayMin, 1);
  const todayManual = rows.filter((r) => r.date === T).reduce((s, r) => s + r.kcal, 0);
  const days = ["一", "二", "三", "四", "五", "六", "日"];

  const detail = detailId != null ? rows.find((r) => r.id === detailId) ?? null : null;

  const list = (
    <div className="wo-layout" id="woLayout">
      <section className="group wo-act">
        <div className="sec-h"><h2>今日活动</h2><span className="meta">{md(T)}</span></div>
        <div className="wo-metrics">
          <div className="wo-metric"><div className="k" style={{ color: "var(--orange)" }}>步数</div><div className="v num">{act?.steps != null ? act.steps.toLocaleString() : "—"}</div></div>
          <div className="wo-metric"><div className="k" style={{ color: "var(--teal)" }}>距离</div><div className="v num">{act?.distanceKm != null ? act.distanceKm : "—"}<small> 公里</small></div></div>
          <div className="wo-metric"><div className="k" style={{ color: "var(--red)" }}>活动消耗</div><div className="v num">{act?.activeKcal != null ? act.activeKcal : "—"}<small> 千卡</small></div></div>
        </div>
        <div className="wo-sum">手动运动 <b className="num">+{todayManual}</b> 千卡 · 合计消耗 <b className="num">{(act?.activeKcal ?? 0) + todayManual}</b> 千卡</div>
      </section>

      <section className="group wo-form" id="woForm">
        <div className="sec-h"><h2>{editingId ? "编辑运动" : "记录运动"}</h2></div>
        <div className="wo-kinds">{WORKOUT_KINDS.map((k) => <button key={k} type="button" className={`chipk${k === kind ? " on" : ""}`} onClick={() => { setKind(k); }}>{k}</button>)}</div>
        <div className="field"><label>时长</label><input type="text" inputMode="numeric" className="num" value={minutes} onChange={(e) => setMinutes(e.target.value)} /><span className="unit">分钟</span></div>
        <div className="wo-quick">{[15, 30, 45, 60].map((m) => <button key={m} type="button" className={`chipq${Number(minutes) === m ? " on" : ""}`} onClick={() => setMinutes(String(m))}>{m}</button>)}</div>
        <div className="field"><label>消耗{!kcalDirty && <span className="est-tag">估算</span>}</label><input type="text" inputMode="numeric" className="num" value={shownKcal} onChange={(e) => { setKcal(e.target.value); setKcalDirty(true); }} /><span className="unit">千卡</span></div>
        <div className="field"><label>日期</label><DateInput value={date} onChange={setDate} ariaLabel="日期" /><div className="wo-quick" style={{ padding: 0, marginLeft: "auto" }}><button type="button" className={`chipq${date === T ? " on" : ""}`} onClick={() => setDate(T)}>今天</button></div></div>
        <div className="pad"><button type="button" className="btn btn-fill btn-block" disabled={busy} onClick={() => void save()}>{editingId ? "保存修改" : "保存"}</button></div>
      </section>

      <section className="group wo-week">
        <div className="sec-h"><h2>本周概览</h2><span className="meta">{md(weekStart)} 起</span></div>
        <div className="wo-stats">
          <div className="wo-stat"><div className="v num">{week.length}<small> 次</small></div><div className="k">运动次数</div></div>
          <div className="wo-stat"><div className="v num">{wkMin}<small> 分钟</small></div><div className="k">总时长</div></div>
          <div className="wo-stat"><div className="v num">{wkKcal}<small> 千卡</small></div><div className="k">总消耗</div></div>
        </div>
        <div className="wo-bars">{dayMin.map((m, i) => <div key={i} className={`wo-bar${weekDates[i] === T ? " today" : ""}`}><div className="b" style={{ height: `${Math.round(m / barMax * 72)}px` }} /><div className="d">{days[i]}</div></div>)}</div>
        <div className="wo-cmp">{cmpMin === 0 ? "与上周持平" : cmpMin > 0 ? `比上周多 ${cmpMin} 分钟` : `比上周少 ${-cmpMin} 分钟`}</div>
      </section>

      <section className="group wo-hist">
        <div className="sec-h"><h2>历史记录</h2><span className="meta">近两周</span></div>
        {rows.length === 0 && <div className="state-box"><div className="st-sub">还没有运动记录</div></div>}
        {rows.map((r, i) => (
          <div key={r.id}>
            {(i === 0 || rows[i - 1]!.date !== r.date) && <div className="wo-day">{md(r.date)}{r.date === T ? " · 今天" : ""}</div>}
            <div className="row" style={{ cursor: "pointer" }} onClick={() => setDetailId(r.id)}>
              <div className="body"><div className="title">{r.detail?.name || r.kind}</div><div className="sub num">{r.minutes} 分钟{r.detail?.main ? ` · ${r.detail.main.v} ${r.detail.main.u}` : ""}</div></div>
              <span className="val num">{r.kcal} 千卡</span>
              <button type="button" className="edit-btn" onClick={(e) => { e.stopPropagation(); edit(r); }}>编辑</button>
              <button type="button" className="del-btn" aria-label="删除" onClick={(e) => { e.stopPropagation(); void remove(r.id); }}>×</button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );

  return (
    <Shell active="data" title="运动" back={{ href: "/data", label: "数据" }}>
      <div className="wrap">
        {detail ? <DetailView r={detail} onBack={() => setDetailId(null)} /> : list}
      </div>
    </Shell>
  );
}

function DetailView({ r, onBack }: { r: Workout; onBack: () => void }) {
  const d = r.detail ?? {};
  const zones = d.zones ?? [];
  const zmax = Math.max(...zones, 1);
  const splits = d.splits ?? [];
  const smax = Math.max(...splits, 1), smin = Math.min(...splits);
  const laps = d.laps ?? [];
  const lmax = Math.max(...laps.map((l) => l.s), 1), lmin = Math.min(...laps.map((l) => l.s));
  const main = d.main ? `${d.main.v}` : fmtClock(d.seconds ?? r.minutes * 60);
  const mainUnit = d.main ? d.main.u : "时长";
  const series = d.series ?? {};
  const curves: Array<[string, number[] | undefined, string, (n: number) => string]> = [
    ["心率", series.hr, "var(--red)", (n) => `${Math.round(n)}`],
    ["配速", series.pace, "var(--green)", (n) => fmtPace(Math.round(n))],
    ["步频", series.cadence, "var(--orange)", (n) => `${Math.round(n)}`],
    ["速度", series.speed, "var(--teal)", (n) => n.toFixed(1)],
  ];
  return (
    <div className="wo-detail">
      <div className="wd-head span2">
        <button type="button" className="wd-back" aria-label="返回" onClick={onBack}><svg viewBox="0 0 11 19" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M9.5 1.5l-8 8 8 8" /></svg></button>
        <div><h2>{d.name || r.kind}</h2><div className="sub">{md(r.date)}{d.time ? ` ${d.time}` : ""}</div></div>
      </div>

      <section className="group span2">
        <div className="wd-main"><div className="v num">{main}<small> {mainUnit}</small></div></div>
        <div className="wd-sums">
          {d.main && <div className="c"><div className="v num">{fmtClock(d.seconds ?? r.minutes * 60)}</div><div className="k">时长</div></div>}
          <div className="c"><div className="v num">{r.kcal}<small> 千卡</small></div><div className="k">活动消耗</div></div>
          <div className="c"><div className="v num">{d.kcalTotal ?? r.kcal}<small> 千卡</small></div><div className="k">总消耗</div></div>
        </div>
      </section>

      {d.hr && (
        <section className="group">
          <div className="sec-h"><h2>心率</h2><span className="meta">次/分</span></div>
          <div className="wd-pair"><div><div className="v num">{d.hr.avg}</div><div className="k">平均心率</div></div><div><div className="v num">{d.hr.max}</div><div className="k">最大心率</div></div></div>
          {zones.length > 0 && <div className="wd-zones">{zones.map((t, i) => <div className="wd-zone" key={i}><span className="n">{ZONES[i]?.[0]}</span><div className="bar"><i style={{ width: `${Math.round(t / zmax * 100)}%`, background: ZONES[i]?.[1] }} /></div><span className="t num">{fmtClock(t)}</span></div>)}</div>}
        </section>
      )}

      {d.pace && (
        <section className="group">
          <div className="sec-h"><h2>配速</h2><span className="meta">/{d.pace.per}</span></div>
          <div className="wd-pair"><div><div className="v num">{fmtPace(d.pace.avg)}</div><div className="k">平均配速</div></div><div><div className="v num">{fmtPace(d.pace.best)}</div><div className="k">最快配速</div></div></div>
          {splits.length > 0 && <div className="wd-splits">{splits.map((s, i) => <div className="wd-split" key={i}><span className="n">{i + 1} {d.pace!.per}</span><div className="bar"><i style={{ width: `${Math.round(s / smax * 100)}%` }} /></div>{s === smin && <span className="tag">最快</span>}<span className="p num">{fmtPace(s)}</span></div>)}</div>}
          {laps.length > 0 && <div className="wd-splits">{laps.map((l, i) => <div className="wd-split" key={i}><span className="n">第{i + 1}趟</span><div className="bar"><i style={{ width: `${Math.round(l.s / lmax * 100)}%` }} /></div>{l.s === lmin && <span className="tag">最快</span>}<span className="p num">{fmtClock(l.s)}</span>{l.swolf != null && <span className="sw num">SWOLF {l.swolf}</span>}</div>)}</div>}
        </section>
      )}

      {(series.hr || series.pace || series.cadence || series.speed) && (
        <section className="group span2">
          <div className="sec-h"><h2>逐点曲线</h2></div>
          <div className="wd-curves">{curves.filter(([, data]) => data && data.length > 1).map(([label, data, color, fmt]) => (
            <div className="wd-curve-block" key={label}><div className="wd-curve-title">{label}</div><Curve data={data!} color={color} fmt={fmt} /></div>
          ))}</div>
        </section>
      )}

      {d.cadence && (
        <section className="group span2">
          <div className="sec-h"><h2>步数与步频</h2></div>
          <div className="wd-foot">
            {d.steps != null && <div><div className="v num">{d.steps}<small> 步</small></div><div className="k">步数</div></div>}
            <div><div className="v num">{d.cadence.avg}<small> 步/分</small></div><div className="k">平均步频</div></div>
            <div><div className="v num">{d.cadence.max}<small> 步/分</small></div><div className="k">最大步频</div></div>
            {d.stride && <><div><div className="v num">{d.stride.avg}<small> 厘米</small></div><div className="k">平均步幅</div></div><div><div className="v num">{d.stride.max}<small> 厘米</small></div><div className="k">最大步幅</div></div></>}
          </div>
        </section>
      )}

      {d.swim && (
        <section className="group span2">
          <div className="sec-h"><h2>泳姿与划水</h2></div>
          <div className="wd-foot">
            {d.swim.stroke && <div><div className="v num">{d.swim.stroke}</div><div className="k">主泳姿</div></div>}
            {d.swim.laps != null && <div><div className="v num">{d.swim.laps}<small> 趟</small></div><div className="k">趟数</div></div>}
            {d.swim.strokes != null && <div><div className="v num">{d.swim.strokes}<small> 次</small></div><div className="k">划水次数</div></div>}
            {d.swim.rateAvg != null && <div><div className="v num">{d.swim.rateAvg}<small> 次/分</small></div><div className="k">平均划频</div></div>}
            {d.swim.swolfAvg != null && <div><div className="v num">{d.swim.swolfAvg}</div><div className="k">平均 SWOLF</div></div>}
            {d.swim.swolfBest != null && <div><div className="v num">{d.swim.swolfBest}</div><div className="k">最佳 SWOLF</div></div>}
          </div>
        </section>
      )}

      {d.effect && (
        <section className="group span2">
          <div className="sec-h"><h2>训练效果</h2></div>
          <div className="wd-rings">
            {([["aer", "有氧", "var(--red)"], ["ana", "无氧", "var(--orange)"]] as const).map(([key, label, color]) => {
              const e = d.effect![key];
              if (!e) return null;
              return <div className="wd-ring" key={key}><div className="r" style={{ background: `conic-gradient(${color} ${Math.round(e.v / 5 * 100)}%, var(--fill) 0)` }}><i><span><b className="num">{e.v}</b><small>{e.t}</small></span></i></div><div className="k">{label}训练效果</div></div>;
            })}
          </div>
          <div className="wd-foot">
            {d.load != null && <div><div className="v num">{d.load}</div><div className="k">训练负荷</div></div>}
            {d.rec != null && <div><div className="v num">{d.rec}<small> 小时</small></div><div className="k">恢复时间</div></div>}
            {d.vit != null && <div><div className="v num">+{d.vit}</div><div className="k">元气值</div></div>}
          </div>
        </section>
      )}
    </div>
  );
}
