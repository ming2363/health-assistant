"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/components/api";
import { BarChart } from "@/components/BarChart";
import { DateInput } from "@/components/DateInput";
import { Sheet } from "@/components/Sheet";
import { Shell } from "@/components/Shell";
import { today } from "@/lib/server/time";
import { WORKOUT_KINDS, type WorkoutDetail } from "@/lib/server/workout-detail";
import { dayBars, inRange, kindShare, monthBars, periodOf, stats, streak, type Range } from "@/lib/calc/workout-stats";
import "./workouts.css";

type Workout = { id: number; date: string; kind: string; minutes: number; kcal: number; detail?: WorkoutDetail | null };
type Act = { date: string; steps?: number; activeKcal?: number; distanceKm?: number };
const MET: Record<string, number> = { 快走: 4.3, 跑步: 9, 骑行: 6.8, 力量训练: 5, 游泳: 8, 跳绳: 11, 瑜伽: 3, 徒步: 6, 球类: 7, 其他: 4 };
const ZONES: Array<[string, string]> = [["热身", "#32ADE6"], ["燃脂", "var(--green)"], ["有氧", "var(--yellow)"], ["无氧", "var(--orange)"], ["极限", "var(--red)"]];
const pad2 = (n: number) => String(n).padStart(2, "0");
const md = (d: string) => { const p = d.split("-"); return `${Number(p[1])}月${Number(p[2])}日`; };
const fmtClock = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h > 0 ? `${h}:${pad2(m)}:${pad2(x)}` : `${m}:${pad2(x)}`; };
const fmtPace = (s: number) => `${Math.floor(s / 60)}'${pad2(s % 60)}"`;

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
  const router = useRouter();
  const [rows, setRows] = useState<Workout[]>([]);
  const [act, setAct] = useState<Act | null>(null);
  const [weight, setWeight] = useState(70);
  const [range, setRange] = useState<Range>("week");
  const [filter, setFilter] = useState("全部");
  const [sel, setSel] = useState<string | null>(null);
  const [kind, setKind] = useState("跑步");
  const [minutes, setMinutes] = useState("30");
  const [kcal, setKcal] = useState("");
  const [kcalDirty, setKcalDirty] = useState(false);
  const [date, setDate] = useState(T);
  const [editingId, setEditingId] = useState<number | null>(null);
  const sp = useSearchParams();
  // 记录弹层：?new=1 直达；当日详情页带 ?id= 进入时直接展开对应运动详情
  const [formOpen, setFormOpen] = useState(sp.get("new") === "1");
  const [detailId, setDetailId] = useState<number | null>(() => (/^\d+$/.test(sp.get("id") ?? "") ? Number(sp.get("id")) : null));
  const [busy, setBusy] = useState(false);

  async function load() {
    const [w, m] = await Promise.all([
      api<{ rows: Workout[] }>(`/api/workouts?from=2000-01-01&to=${T}`),
      api<{ weights: Array<{ kg: number }>; activities: Act[] }>("/api/metrics?range=week").catch(() => ({ weights: [], activities: [] })),
    ]);
    setRows(w.rows);
    setAct(m.activities.find((a) => a.date === T) ?? null);
    if (m.weights.length) setWeight(m.weights[m.weights.length - 1]!.kg);
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 回到标签页自动刷新，避免停留在导入前的旧数据
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const est = Math.round((MET[kind] ?? 4) * weight * (Number(minutes) || 0) / 60);
  const shownKcal = kcalDirty ? kcal : String(est);

  function openForm(r?: Workout) {
    if (r) { setEditingId(r.id); setKind(r.kind); setMinutes(String(r.minutes)); setKcal(String(r.kcal)); setKcalDirty(true); setDate(r.date); }
    else { setEditingId(null); setKind("跑步"); setMinutes("30"); setKcal(""); setKcalDirty(false); setDate(T); }
    setFormOpen(true);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    const body = { date, kind, minutes: Math.max(0, Number(minutes) || 0), kcal: Math.max(0, Number(shownKcal) || 0) };
    try {
      if (editingId) {
        const prev = rows.find((r) => r.id === editingId);
        await api(`/api/workouts/${editingId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, detail: prev?.detail ?? null }) });
      } else {
        await api("/api/workouts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      }
      setFormOpen(false);
      await load();
    } finally { setBusy(false); }
  }
  async function remove(id: number) { await api(`/api/workouts/${id}`, { method: "DELETE" }); if (detailId === id) setDetailId(null); await load(); }

  const period = periodOf(range, T);
  const cur = inRange(rows, period.from, period.to);
  const prev = inRange(rows, period.prevFrom, period.prevTo);
  const s = stats(cur), p = stats(prev);
  const wk = stats(inRange(rows, periodOf("week", T).from, T));
  const st = streak(rows, T);
  const share = kindShare(cur);
  const bars = range === "year" ? monthBars(cur) : dayBars(cur);
  const kinds = ["全部", ...share.map((k) => k.kind)];
  const hist = (filter === "全部" ? cur : cur.filter((r) => r.kind === filter)).slice().reverse();
  const todayManual = rows.filter((r) => r.date === T).reduce((sum, r) => sum + r.kcal, 0);
  const detail = detailId != null ? rows.find((r) => r.id === detailId) ?? null : null;
  const goalPct = Math.min(100, Math.round((wk.minutes / 150) * 100));

  const list = (
    <div className="wo-layout" id="woLayout">
      <div className="wo-dash">
        <div className="range-bar"><div className="seg">{(["week", "month", "year"] as const).map((r) => <button key={r} className={range === r ? "on" : ""} onClick={() => { setRange(r); setSel(null); setFilter("全部"); void load(); }}>{r === "week" ? "周" : r === "month" ? "月" : "年"}</button>)}</div></div>
        <section className="group">
          <div className="sec-h"><h2>{period.label}概览</h2><span className="meta num">{md(period.from)} – {md(period.to)}</span></div>
          <div className="wo-stats4">
            <Stat v={s.count} u="次" k="运动次数" d={s.count - p.count} du="次" pl={period.prevLabel} />
            <Stat v={s.minutes} u="分钟" k="总时长" d={s.minutes - p.minutes} du="分钟" pl={period.prevLabel} />
            <Stat v={s.kcal} u="千卡" k="总消耗" d={s.kcal - p.kcal} du="千卡" pl={period.prevLabel} />
            <Stat v={s.activeDays} u="天" k="活跃天数" d={s.activeDays - p.activeDays} du="天" pl={period.prevLabel} />
          </div>
          {range === "week" ? (
            <div className="wo-goal">
              <div className="g-row"><span>周目标 150 分钟</span><b className="num">{wk.minutes} / 150</b></div>
              <div className="g-bar"><i style={{ width: `${goalPct}%` }} /></div>
              <div className="g-sub">{wk.minutes >= 150 ? "本周目标已达成" : `还差 ${150 - wk.minutes} 分钟达成目标`}{st > 0 ? ` · 已连续运动 ${st} 天` : ""}</div>
            </div>
          ) : st > 0 ? <div className="wo-streak num">已连续运动 {st} 天</div> : null}
        </section>
        <div className="wo-charts">
          <section className="group">
            <div className="sec-h"><h2>运动时长</h2><span className="meta">分钟</span></div>
            <div className="wo-chart"><BarChart bars={bars} from={period.from} to={period.to} color="var(--green)" unit=" 分钟" weekday={range === "week"} selected={sel} onSelect={setSel} onOpen={(d) => router.push(`/data/day/${d}#steps`)} /></div>
          </section>
          <section className="group">
            <div className="sec-h"><h2>类型分布</h2><span className="meta">按时长</span></div>
            {share.length === 0 ? <div className="pad muted">本期还没有运动</div> : (
              <div className="wo-share">{share.map((k) => (
                <div className="wo-kind" key={k.kind}><span className="n">{k.kind}</span><div className="bar"><i style={{ width: `${k.pct}%` }} /></div><span className="t num">{k.minutes} 分钟 · {k.pct}%</span></div>
              ))}</div>
            )}
          </section>
        </div>
      </div>

      <section className="group wo-act">
        <div className="sec-h"><h2>今日活动</h2><span className="meta">{md(T)}</span></div>
        <div className="wo-metrics">
          <div className="wo-metric"><div className="k" style={{ color: "var(--orange)" }}>步数</div><div className="v num">{act?.steps != null ? act.steps.toLocaleString() : "—"}</div></div>
          <div className="wo-metric"><div className="k" style={{ color: "var(--teal)" }}>距离</div><div className="v num">{act?.distanceKm != null ? act.distanceKm : "—"}<small> 公里</small></div></div>
          <div className="wo-metric"><div className="k" style={{ color: "var(--red)" }}>活动消耗</div><div className="v num">{act?.activeKcal != null ? act.activeKcal : "—"}<small> 千卡</small></div></div>
        </div>
        <div className="wo-sum">手动运动 <b className="num">+{todayManual}</b> 千卡 · 合计消耗 <b className="num">{(act?.activeKcal ?? 0) + todayManual}</b> 千卡</div>
      </section>

      <section className="group wo-hist">
        <div className="sec-h"><h2>运动记录</h2><span className="meta num">{hist.length} 条</span></div>
        {kinds.length > 1 && <div className="wo-filter">{kinds.map((k) => <button key={k} type="button" className={`chipk${k === filter ? " on" : ""}`} onClick={() => setFilter(k)}>{k}</button>)}</div>}
        {hist.length === 0 && <div className="state-box"><div className="st-sub">{cur.length === 0 ? "本期还没有运动记录" : "该类型暂无记录"}</div><button type="button" className="btn btn-fill btn-sm" onClick={() => openForm()}>记录运动</button></div>}
        {hist.map((r, i) => (
          <div key={r.id}>
            {(i === 0 || hist[i - 1]!.date !== r.date) && <div className="wo-day">{md(r.date)}{r.date === T ? " · 今天" : ""}</div>}
            <div className="row" style={{ cursor: "pointer" }} onClick={() => setDetailId(r.id)}>
              <div className="body"><div className="title">{r.detail?.name || r.kind}</div><div className="sub num">{r.minutes > 0 ? `${r.minutes} 分钟` : "时长未记录"}{r.detail?.main ? ` · ${r.detail.main.v} ${r.detail.main.u}` : ""}</div></div>
              <span className="val num">{r.kcal > 0 ? `${r.kcal} 千卡` : "—"}</span>
              <button type="button" className="edit-btn" onClick={(e) => { e.stopPropagation(); openForm(r); }}>编辑</button>
              <button type="button" className="del-btn" aria-label="删除" onClick={(e) => { e.stopPropagation(); void remove(r.id); }}>×</button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );

  return (
    <Shell active="workout" title="运动" navRight={<button type="button" className="btn btn-fill btn-sm" onClick={() => openForm()}>记录运动</button>}>
      <div className="wrap">
        {detail ? <DetailView r={detail} onBack={() => setDetailId(null)} /> : list}
        <Sheet open={formOpen} onClose={() => setFormOpen(false)} title={editingId ? "编辑运动" : "记录运动"} right={<button type="button" className="text-btn" style={{ fontWeight: 600 }} disabled={busy} onClick={() => void save()}>{editingId ? "保存修改" : "保存"}</button>}>
          <div className="wo-kinds">{WORKOUT_KINDS.map((k) => <button key={k} type="button" className={`chipk${k === kind ? " on" : ""}`} onClick={() => setKind(k)}>{k}</button>)}</div>
          <div className="field"><label>时长</label><input type="text" inputMode="numeric" className="num" value={minutes} onChange={(e) => setMinutes(e.target.value)} /><span className="unit">分钟</span></div>
          <div className="wo-quick">{[15, 30, 45, 60].map((m) => <button key={m} type="button" className={`chipq${Number(minutes) === m ? " on" : ""}`} onClick={() => setMinutes(String(m))}>{m}</button>)}</div>
          <div className="field"><label>消耗{!kcalDirty && <span className="est-tag">估算</span>}</label><input type="text" inputMode="numeric" className="num" value={shownKcal} onChange={(e) => { setKcal(e.target.value); setKcalDirty(true); }} /><span className="unit">千卡</span></div>
          <div className="field"><label>日期</label><DateInput value={date} onChange={setDate} ariaLabel="日期" /><div className="wo-quick" style={{ padding: 0, marginLeft: "auto" }}><button type="button" className={`chipq${date === T ? " on" : ""}`} onClick={() => setDate(T)}>今天</button></div></div>
        </Sheet>
      </div>
    </Shell>
  );
}

// 概览统计格：数值 + 与上一自然期的涨跌
function Stat({ v, u, k, d, du, pl }: { v: number; u: string; k: string; d: number; du: string; pl: string }) {
  return (
    <div className="wo-stat">
      <div className="v num">{v.toLocaleString()}<small> {u}</small></div>
      <div className="k">{k}</div>
      <div className={`wo-delta num${d > 0 ? " up" : d < 0 ? " down" : ""}`}>{d === 0 ? `与${pl}持平` : `${pl} ${d > 0 ? "↑" : "↓"}${Math.abs(d).toLocaleString()} ${du}`}</div>
    </div>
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
  const main = d.main ? `${d.main.v}` : (d.seconds != null || r.minutes > 0 ? fmtClock(d.seconds ?? r.minutes * 60) : "—");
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
          {d.main && (d.seconds != null || r.minutes > 0) && <div className="c"><div className="v num">{fmtClock(d.seconds ?? r.minutes * 60)}</div><div className="k">时长</div></div>}
          <div className="c"><div className="v num">{r.kcal > 0 ? r.kcal : "—"}<small> 千卡</small></div><div className="k">活动消耗</div></div>
          <div className="c"><div className="v num">{d.kcalTotal ?? (r.kcal > 0 ? r.kcal : "—")}<small> 千卡</small></div><div className="k">总消耗</div></div>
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
