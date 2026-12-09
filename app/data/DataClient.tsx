"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/components/api";
import { Sheet } from "@/components/Sheet";
import { DateInput } from "@/components/DateInput";
import { Shell } from "@/components/Shell";
import { ProfileImportSheet } from "@/components/ProfileImportSheet";
import { LineChart } from "@/components/LineChart";
import { BarChart } from "@/components/BarChart";
import { formatMinutes } from "@/lib/calc/format";
import { dayDelta, type Delta as DeltaInfo } from "@/lib/calc/delta";
import { addDays, today as todayStr } from "@/lib/server/time";
import type { ActivityData, BodyData, SleepData } from "@/lib/server/repo/metrics";
import type { Goal } from "@/lib/server/repo/goal";
import type { Profile } from "@/lib/server/repo/profile";
import type { ExtractedProfile } from "@/lib/server/profile-extract";
import type { WeekStats } from "@/lib/server/weekly";
import "./data.css";

type Metrics = {
  range: { from: string; to: string };
  weights: Array<{ date: string; kg: number }>;
  goal: Goal | null;
  body: { date: string; measuredAt: string; data: BodyData } | null;
  bodyPrev: { date: string; data: BodyData } | null;
  sleeps: Array<SleepData & { date: string }>;
  activities: Array<ActivityData & { date: string }>;
};
type Range = "week" | "month" | "year";

const RANGE_TITLE: Record<Range, string> = { week: "本周变化", month: "近30天变化", year: "今年变化" };
const md = (date: string) => { const [, m, d] = date.split("-"); return `${Number(m)}月${Number(d)}日`; };
const signed = (v: number) => (v > 0 ? `+${v.toFixed(1)}` : v < 0 ? `−${Math.abs(v).toFixed(1)}` : "0.0");
const chev = <svg className="chev" viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M1 1l5 5-5 5" /></svg>;
// 年视图按月聚合：睡眠取月均、步数取月累计
const byMonth = (rows: Array<{ date: string; y: number }>, mode: "avg" | "sum") => {
  const m = new Map<string, number[]>();
  for (const r of rows) { const k = r.date.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k)!.push(r.y); }
  return [...m].map(([k, xs]) => ({ date: `${k}-01`, y: xs.reduce((a, b) => a + b, 0) / (mode === "avg" ? xs.length : 1) }));
};
const hours = (v: number) => `${(v / 60).toFixed(1)}时`;

// 身体成分字段：中文名与单位
export const BODY_FIELDS: Array<[keyof BodyData, string, string, (v: number) => string]> = [
  ["weightKg", "体重", "公斤", (v) => v.toFixed(1)],
  ["bmi", "BMI", "", (v) => v.toFixed(1)],
  ["bodyFatPct", "体脂率", "%", (v) => v.toFixed(1)],
  ["bodyScore", "身体得分", "分", (v) => String(v)],
  ["muscleKg", "肌肉量", "公斤", (v) => v.toFixed(1)],
  ["skeletalMuscleKg", "骨骼肌量", "公斤", (v) => v.toFixed(1)],
  ["fatFreeKg", "去脂体重", "公斤", (v) => v.toFixed(1)],
  ["fatKg", "脂肪量", "公斤", (v) => v.toFixed(1)],
  ["waterKg", "体水分量", "公斤", (v) => v.toFixed(1)],
  ["proteinKg", "蛋白质量", "公斤", (v) => v.toFixed(1)],
  ["muscleRatePct", "肌肉率", "%", (v) => v.toFixed(1)],
  ["waterPct", "身体水分", "%", (v) => v.toFixed(1)],
  ["proteinPct", "蛋白质率", "%", (v) => v.toFixed(1)],
  ["boneKg", "骨盐量", "公斤", (v) => v.toFixed(1)],
  ["bonePct", "骨盐率", "%", (v) => v.toFixed(1)],
  ["visceralFat", "内脏脂肪等级", "", (v) => String(v)],
  ["bmrKcal", "基础代谢", "千卡", (v) => v.toLocaleString()],
  ["waistHipRatio", "推测腰臀比", "", (v) => v.toFixed(2)],
  ["bodyAge", "身体年龄", "岁", (v) => String(v)],
  ["heartRate", "心率", "次/分", (v) => String(v)],
];
export const STAGES: Array<[keyof SleepData, string, string]> = [["deepMin", "深睡", "var(--indigo)"], ["lightMin", "浅睡", "var(--teal)"], ["remMin", "快速眼动", "var(--blue)"], ["awakeMin", "清醒", "var(--orange)"]];
const EXPORT_TYPES = [["body", "体重体脂"], ["meals", "饮食"], ["sleep", "睡眠"], ["activity", "运动与心率"], ["manual", "血压血糖腰围"], ["checkup", "体检报告"]] as const;

const exportIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M7.5 10.5L12 15l4.5-4.5" /><path d="M5 15v4h14v-4" /></svg>;
const importIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 15l4.5-4 4 3.5L15 12l5 4" /></svg>;

function Empty() {
  return (
    <div className="group">
      <div className="empty-row"><span className="muted">还没有数据</span></div>
    </div>
  );
}

// 涨跌小标签：较昨日 ↑0.3 公斤；箭头与数值按股市惯例涨红跌绿
export const deltaDir = (a: DeltaInfo["arrow"]) => (a === "↑" ? "up" : a === "↓" ? "down" : "");
export function Delta({ d, unit }: { d: DeltaInfo | null; unit?: string }) {
  if (!d) return null;
  return <span className="delta num">{d.label}<b className={deltaDir(d.arrow)}><i>{d.arrow}</i>{d.text}{unit}</b></span>;
}
export const bodyDigits = (k: keyof BodyData) => (k === "waistHipRatio" ? 2 : k === "bodyScore" || k === "visceralFat" || k === "bodyAge" || k === "heartRate" ? 0 : 1);

// 标记与样式移植自 prototype/v2/health/data.html
type EntryType = "bp" | "glucose" | "waist" | "workout";
type ManualRow = { id: number; type: "bp" | "glucose" | "waist"; measuredAt: string; v1: number; v2: number | null; context: string | null };
type Workout = { id: number; date: string; kind: string; minutes: number; kcal: number };
const MANUAL_LABEL: Record<string, string> = { bp: "血压", glucose: "血糖", waist: "腰围" };
const WORKOUT_KINDS = ["快走", "跑步", "骑行", "力量训练", "游泳", "其他"];
const nowLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

export function DataClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [range, setRange] = useState<Range>("week");
  // 图表点按选中的日期：气泡显示当日数值，卡片其余区域点击进当日详情
  const [selW, setSelW] = useState<string | null>(null);
  const [selS, setSelS] = useState<string | null>(null);
  const [selA, setSelA] = useState<string | null>(null);
  const [selH, setSelH] = useState<string | null>(null);
  const openDay = (date: string, anchor: string) => router.push(`/data/day/${date}#${anchor}`);
  const [data, setData] = useState<Metrics | null>(null);
  const [manual, setManual] = useState<ManualRow[]>([]);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [manualLoaded, setManualLoaded] = useState(false);
  const [weekly, setWeekly] = useState<{ stats: WeekStats } | null>(null);
  useEffect(() => { void api<{ stats: WeekStats }>("/api/weekly").then(setWeekly).catch(() => setWeekly(null)); }, []);
  const [checkup, setCheckup] = useState<{ reportDate: string | null; abnormalCount: number } | null>(null);
  useEffect(() => { void api<{ checkups: Array<{ reportDate: string | null; abnormalCount: number; status: string }> }>("/api/checkups").then((r) => setCheckup(r.checkups.find((c) => c.status === "done") ?? null)).catch(() => setCheckup(null)); }, []);
  const [exportOpen, setExportOpen] = useState(false);
  const [profileImportOpen, setProfileImportOpen] = useState(false);
  const [profileInfo, setProfileInfo] = useState<{ profile: Profile | null; goal: Goal | null } | null>(null);
  useEffect(() => { void api<{ profile: Profile | null; goal: Goal | null }>("/api/profile").then(setProfileInfo).catch(() => setProfileInfo(null)); }, []);
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null);
  const [entry, setEntry] = useState<EntryType | null>(null);
  // 「记录」面板等入口带 ?sheet=manual / export 进入：打开对应面板后去掉参数
  const sheet = searchParams.get("sheet");
  useEffect(() => {
    if (sheet !== "manual" && sheet !== "export") return;
    if (sheet === "manual") setEntry("bp"); else setExportOpen(true);
    router.replace("/data");
  }, [sheet, router]);
  const [form, setForm] = useState({ at: nowLocal(), v1: "", v2: "", context: "空腹", kind: "快走", minutes: "", kcal: "", date: "" });
  const [formErr, setFormErr] = useState("");
  const [types, setTypes] = useState<string[]>(EXPORT_TYPES.map(([k]) => k));
  const [exRange, setExRange] = useState("30");
  const [exFormat, setExFormat] = useState("xlsx");

  useEffect(() => { void api<Metrics>(`/api/metrics?range=${range}`).then(setData); }, [range]);
  // 手动记录按当前范围拉取
  async function loadManual() {
    const to = new Date(), from = new Date(); from.setDate(from.getDate() - (range === "week" ? 6 : range === "month" ? 29 : 364));
    const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const q = `from=${fmt(from)}&to=${fmt(to)}`;
    setManual((await api<{ rows: ManualRow[] }>(`/api/manual?${q}`)).rows.reverse());
    setWorkouts((await api<{ rows: Workout[] }>(`/api/workouts?${q}`)).rows.reverse());
    setManualLoaded(true);
  }
  useEffect(() => { void loadManual(); }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  async function saveEntry() {
    const at = form.at.replace("T", " ");
    const body = entry === "bp" ? { type: "bp", measuredAt: at, v1: Number(form.v1), v2: Number(form.v2) }
      : entry === "glucose" ? { type: "glucose", measuredAt: at, v1: Number(form.v1), context: form.context }
      : entry === "waist" ? { type: "waist", measuredAt: at, v1: Number(form.v1) }
      : { date: form.date || data?.range.to || "", kind: form.kind, minutes: Number(form.minutes), kcal: Number(form.kcal) };
    try {
      await api(entry === "workout" ? "/api/workouts" : "/api/manual", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      setEntry(null); setFormErr(""); setForm({ at: nowLocal(), v1: "", v2: "", context: "空腹", kind: "快走", minutes: "", kcal: "", date: "" });
      await loadManual();
    } catch { setFormErr("请检查数值"); }
  }
  async function remove(kind: "manual" | "workout", id: number) {
    await api(`/api/${kind === "manual" ? "manual" : "workouts"}/${id}`, { method: "DELETE" });
    await loadManual();
  }
  function openEntry(t: EntryType) { setMenuAnchor(null); setFormErr(""); setEntry(t); }
  // 直达 #weight 等分区：首次要等数据渲染完再滚
  const jumped = useRef(false);
  const jump = () => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "center" });
  useEffect(() => {
    if (data && manualLoaded && !jumped.current) { jumped.current = true; jump(); }
    addEventListener("hashchange", jump);
    return () => removeEventListener("hashchange", jump);
  }, [data, manualLoaded]);

  const weights = data?.weights ?? [];
  const sleeps = data?.sleeps ?? [];
  const activities = (data?.activities ?? []).filter((a) => a.steps != null);
  const lastSleep = sleeps.at(-1);
  const lastAct = activities.at(-1);
  const rf = data?.range.from ?? todayStr();
  const rt = data?.range.to ?? todayStr();
  // 「昨晚」只在睡眠日期是昨天/今天（今晨醒来）时才显示，与今日页口径一致
  const sleepIsLastNight = lastSleep != null && (lastSleep.date === todayStr() || lastSleep.date === todayStr(addDays(new Date(), -1)));
  const sleepLabel = lastSleep ? (sleepIsLastNight ? "昨晚" : "最近") : "";
  // 心率折线：优先静息心率，缺失时用睡眠平均心率
  const hrPoints = (data?.activities ?? [])
    .map((a) => ({ date: a.date, y: a.restingHr ?? a.avgHr ?? null }))
    .filter((p): p is { date: string; y: number } => p.y != null);
  const wLast = weights.at(-1);
  const wDiff = weights.length > 1 ? wLast!.kg - weights[0]!.kg : null;
  const prevWeight = weights.at(-2);
  const prevSleep = sleeps.at(-2);
  const prevAct = activities.at(-2);
  const bodyPrev = data?.bodyPrev ?? null;
  // 手动记录按时间倒序展示：每条的「上一次」是它后面第一条同类型记录
  const manualPrev = manual.map((m, idx) => manual.slice(idx + 1).find((x) => x.type === m.type) ?? null);
  const stageTotal = lastSleep ? STAGES.reduce((s, [k]) => s + (Number(lastSleep[k]) || 0), 0) : 0;
  const recent7 = new Date(); recent7.setDate(recent7.getDate() - 6);
  const resting = data?.activities.filter((a) => a.date >= `${recent7.getFullYear()}-${String(recent7.getMonth() + 1).padStart(2, "0")}-${String(recent7.getDate()).padStart(2, "0")}` && a.restingHr != null) ?? [];
  const restingAvg = resting.length ? Math.round(resting.reduce((s, a) => s + a.restingHr!, 0) / resting.length) : null;

  async function applyProfileImport(d: ExtractedProfile) {
    const today = todayStr();
    const cur = profileInfo?.profile;
    const curGoal = profileInfo?.goal;
    const nextProfile: Profile = {
      sex: d.sex ?? cur?.sex ?? "male",
      birthday: d.birthday ?? cur?.birthday ?? "1990-01-01",
      heightCm: d.heightCm ?? cur?.heightCm ?? 170,
      activity: d.activity ?? cur?.activity ?? 1.375,
      kcalOverride: d.kcalOverride !== null ? d.kcalOverride : (cur?.kcalOverride ?? null),
      waterOverride: d.waterOverride !== null ? d.waterOverride : (cur?.waterOverride ?? null),
    };
    await api("/api/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(nextProfile) });
    if (d.weight !== null) {
      await api("/api/weights", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: today, kg: d.weight }) });
    }
    if (d.targetWeight !== null || d.planDays !== null || !curGoal) {
      await api("/api/goal", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          startDate: curGoal?.startDate ?? today,
          startWeight: curGoal?.startWeight ?? d.weight ?? wLast?.kg ?? 70,
          targetWeight: d.targetWeight ?? curGoal?.targetWeight ?? d.weight ?? wLast?.kg ?? 70,
          planDays: d.planDays ?? curGoal?.planDays ?? 140,
        }),
      });
    }
    const [m, p] = await Promise.all([
      api<Metrics>(`/api/metrics?range=${range}`),
      api<{ profile: Profile | null; goal: Goal | null }>("/api/profile"),
    ]);
    setData(m);
    setProfileInfo(p);
  }

  function doExport() {
    if (!types.length) return;
    location.href = `/health/api/export?types=${types.join(",")}&range=${exRange}&format=${exFormat}`;
  }

  const actions = (
    <>
      <button className="btn btn-gray btn-sm" onClick={(e) => setMenuAnchor(e.currentTarget.getBoundingClientRect())}>记录</button>
      <button className="btn btn-gray btn-sm" onClick={() => setExportOpen(true)}>导出</button>
      <Link className="btn btn-fill btn-sm" href="/import">导入健康数据</Link>
    </>
  );
  return (
    <Shell active="data" title="数据" actions={actions} navRight={
      <button className="icon-btn mobile-only" aria-label="导出" onClick={() => setExportOpen(true)}>{exportIcon}</button>
    }>
      <div className="wrap stack">
        <div className="range-bar">
          <div className="seg">
            {(["week", "month", "year"] as const).map((r) => <button key={r} className={range === r ? "on" : ""} onClick={() => setRange(r)}>{r === "week" ? "周" : r === "month" ? "月" : "年"}</button>)}
          </div>
        </div>
        <div className="data-grid stack">
          <section id="weight">
            <div className="sec-h"><h2>体重</h2>{data?.goal && <span className="meta">目标 {data.goal.targetWeight.toFixed(1)} 公斤</span>}</div>
            {wLast ? (
              <div className="group tap" onClick={() => openDay(selW ?? wLast.date, "weight")}>
                <div className="chart-head">
                  <div><div className="k">{md(wLast.date)}（最新）</div><div className="big num">{wLast.kg.toFixed(1)}<small>公斤</small></div></div>
                  {wDiff != null && <div className="right"><span>{RANGE_TITLE[range]}</span><b className={`num ${wDiff > 0 ? "up" : wDiff < 0 ? "down" : ""}`}>{signed(wDiff)} 公斤</b></div>}
                </div>
                <Delta d={dayDelta(wLast.kg, prevWeight?.kg, wLast.date, prevWeight?.date)} unit="公斤" />
                <div className="svg-wrap"><LineChart points={weights.map((w) => ({ date: w.date, y: w.kg }))} from={rf} to={rt} target={data?.goal?.targetWeight} color="var(--purple)" unit="公斤" selected={selW} onSelect={setSelW} onOpen={(d) => openDay(d, "weight")} /></div>
              </div>
            ) : <Empty />}
          </section>

          <section id="sleep">
            <div className="sec-h"><h2>睡眠</h2>{lastSleep?.score != null && <span className="meta">{sleepLabel}评分 {lastSleep.score}{lastSleep.efficiencyPct != null ? ` · 效率 ${lastSleep.efficiencyPct}%` : ""}</span>}</div>
            {lastSleep ? (
              <div className="group tap" onClick={() => openDay(selS ?? lastSleep.date, "sleep")}>
                <div className="chart-head">
                  <div><div className="k">{md(lastSleep.date)}（{sleepLabel}）</div><div className="big num">{Math.floor(lastSleep.totalMin / 60)}<small>时</small>{String(lastSleep.totalMin % 60).padStart(2, "0")}<small>分</small></div></div>
                  {(lastSleep.bedTime || lastSleep.wakeTime) && <div className="right"><span>入睡 — 起床</span><b className="num">{lastSleep.bedTime?.slice(0, 5) ?? "--"} — {lastSleep.wakeTime?.slice(0, 5) ?? "--"}</b></div>}
                </div>
                <Delta d={dayDelta(lastSleep.totalMin, prevSleep?.totalMin, lastSleep.date, prevSleep?.date, 0)} unit="分钟" />
                <div className="svg-wrap"><BarChart bars={range === "year" ? byMonth(sleeps.map((s) => ({ date: s.date, y: s.totalMin })), "avg") : sleeps.map((s) => ({ date: s.date, y: s.totalMin }))} from={rf} to={rt} line={480} fmt={hours} selected={selS} onSelect={setSelS} onOpen={(d) => openDay(d, "sleep")} /></div>
                {stageTotal > 0 && (
                  <div className="sleep-stage-wrap">
                    <div className="stage-meta num">
                      {lastSleep.score != null && <span>评分<b>{lastSleep.score}</b></span>}
                      {lastSleep.efficiencyPct != null && <span>效率<b>{lastSleep.efficiencyPct}%</b></span>}
                      {lastSleep.deepMin != null && <span>深睡占比<b>{Math.round((lastSleep.deepMin / stageTotal) * 100)}%</b></span>}
                    </div>
                    <div className="stage-bar">
                      {STAGES.filter(([k]) => Number(lastSleep[k]) > 0).map(([k, , color]) => <i key={k} style={{ width: `${(Number(lastSleep[k])! / stageTotal) * 100}%`, background: color }} />)}
                    </div>
                    <div className="stage-legend num">
                      {STAGES.filter(([k]) => Number(lastSleep[k]) > 0).map(([k, label, color]) => (
                        <div className="stage-item" key={k}>
                          <span><i className="dot" style={{ background: color }} />{label}</span>
                          <span><span className="v">{formatMinutes(Number(lastSleep[k]))}</span>{k === "awakeMin" && lastSleep.awakeCount != null ? <span className="pct">{lastSleep.awakeCount}次</span> : <span className="pct">{Math.round((Number(lastSleep[k]) / stageTotal) * 100)}%</span>}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : <Empty />}
          </section>

          <section id="body" className="span-2">
            <div className="sec-h"><h2>身体成分</h2>{data?.body && <span className="meta">{md(data.body.date)} {data.body.measuredAt.slice(11)}</span>}</div>
            {data?.body ? (
              <div className="group body-grid num tap" onClick={() => openDay(data.body!.date, "weight")}>
                {BODY_FIELDS.filter(([k]) => data.body!.data[k] != null).map(([k, label, unit, fmt]) => (
                  <div className="body-cell" key={k}><div className="k">{label}</div><div className="v">{fmt(data.body!.data[k]!)}{unit && <small>{unit}</small>}</div><Delta d={dayDelta(data.body!.data[k]!, bodyPrev?.data[k], data.body!.date, bodyPrev?.date, bodyDigits(k))} unit={unit} /></div>
                ))}
              </div>
            ) : <Empty />}
          </section>

          <section id="steps">
            <div className="sec-h"><h2>步数</h2></div>
            {lastAct ? (
              <div className="group tap" onClick={() => openDay(selA ?? lastAct.date, "steps")}>
                <div className="chart-head">
                  <div><div className="k">{md(lastAct.date)}（最新）</div><div className="big num">{lastAct.steps!.toLocaleString()}<small>步</small></div></div>
                  {lastAct.activeKcal != null && <div className="right"><span>活动消耗</span><b className="num">{lastAct.activeKcal} 千卡</b></div>}
                </div>
                <Delta d={dayDelta(lastAct.steps!, prevAct?.steps, lastAct.date, prevAct?.date, 0)} unit="步" />
                <div className="svg-wrap"><BarChart bars={range === "year" ? byMonth(activities.map((a) => ({ date: a.date, y: a.steps! })), "sum") : activities.map((a) => ({ date: a.date, y: a.steps! }))} from={rf} to={rt} color="var(--orange)" fmt={(v) => Math.round(v).toLocaleString()} unit="步" selected={selA} onSelect={setSelA} onOpen={(d) => openDay(d, "steps")} /></div>
              </div>
            ) : <Empty />}
          </section>

          <section id="heart">
            <div className="sec-h"><h2>心率、血氧与呼吸</h2>{lastSleep?.avgHr != null && <span className="meta">{md(lastSleep.date)}睡眠监测</span>}</div>
            {lastSleep?.avgHr != null || restingAvg != null || data?.body?.data.heartRate != null ? (
              <div className="group tap" onClick={() => openDay(selH ?? lastSleep?.date ?? lastAct?.date ?? rt, "heart")}>
                {hrPoints.length > 1 && <div className="svg-wrap"><LineChart points={hrPoints} from={rf} to={rt} color="var(--red)" unit="次/分" selected={selH} onSelect={setSelH} onOpen={(d) => openDay(d, "heart")} /></div>}
                {lastSleep?.avgHr != null && (
                  <div className="vital-grid num">
                    <div className="vital-cell"><div className="k" style={{ color: "var(--red)" }}>睡眠平均心率</div><div className="v">{lastSleep.avgHr}<small>次/分</small></div><Delta d={dayDelta(lastSleep.avgHr, prevSleep?.avgHr, lastSleep.date, prevSleep?.date, 0)} /></div>
                    {lastSleep.avgSpo2 != null && <div className="vital-cell"><div className="k" style={{ color: "var(--blue)" }}>平均血氧</div><div className="v">{lastSleep.avgSpo2}<small>%</small></div><Delta d={dayDelta(lastSleep.avgSpo2, prevSleep?.avgSpo2, lastSleep.date, prevSleep?.date, 0)} /></div>}
                    {lastSleep.avgResp != null && <div className="vital-cell"><div className="k" style={{ color: "var(--teal)" }}>平均呼吸</div><div className="v">{lastSleep.avgResp}<small>次/分</small></div><Delta d={dayDelta(lastSleep.avgResp, prevSleep?.avgResp, lastSleep.date, prevSleep?.date, 1)} /></div>}
                  </div>
                )}
                {data?.body?.data.heartRate != null && <div className="row"><div className="body"><div className="title">体脂秤测量时心率</div><div className="sub">{md(data.body.date)} {data.body.measuredAt.slice(11)}</div></div><span className="val num">{data.body.data.heartRate} 次/分</span></div>}
                {restingAvg != null && <div className="row"><div className="body"><div className="title">全天静息心率均值</div><div className="sub">近 7 天平均</div></div><span className="val num">{restingAvg} 次/分</span></div>}
              </div>
            ) : <Empty />}
          </section>
          <section id="manual" className="span-2">
            <div className="sec-h"><h2>手动记录</h2><Link className="link" href="/workouts" style={{ marginLeft: "auto" }}>运动</Link><button className="link" onClick={(e) => setMenuAnchor(e.currentTarget.getBoundingClientRect())}>记录</button></div>
            {manual.length || workouts.length ? (
              <div className="group">
                {manual.map((m, idx) => {
                  const p = manualPrev[idx];
                  const cd = m.measuredAt.slice(0, 10), pd = p?.measuredAt.slice(0, 10);
                  const d1 = p ? dayDelta(m.v1, p.v1, cd, pd, 0) : null;
                  const d2 = p && m.type === "bp" ? dayDelta(m.v2 ?? 0, p.v2 ?? 0, cd, pd, 0) : null;
                  return (
                    <div className="row tap" key={`m${m.id}`} onClick={() => openDay(m.measuredAt.slice(0, 10), "manual")}>
                      <div className="body"><div className="title">{MANUAL_LABEL[m.type]}{m.type === "glucose" && m.context ? ` · ${m.context}` : ""}</div><div className="sub num">{md(m.measuredAt.slice(0, 10))} {m.measuredAt.slice(11)}</div></div>
                      <span className="val num">{m.type === "bp" ? `${m.v1}/${m.v2} mmHg` : m.type === "glucose" ? `${m.v1} mmol/L` : `${m.v1} 厘米`}</span>
                      {d1 && <span className="delta num">{d1.label}<b className={deltaDir(d1.arrow)}><i>{d1.arrow}</i>{d1.text}</b>{d2 && <>/<b className={deltaDir(d2.arrow)}><i>{d2.arrow}</i>{d2.text}</b></>}</span>}
                      <button className="del-btn" aria-label="删除" onClick={(e) => { e.stopPropagation(); void remove("manual", m.id); }}>×</button>
                    </div>
                  );
                })}
                {workouts.map((w) => (
                  <div className="row tap" key={`w${w.id}`} onClick={() => router.push(`/workouts?id=${w.id}`)}>
                    <div className="body"><div className="title">运动 · {w.kind}</div><div className="sub num">{md(w.date)}</div></div>
                    <span className="val num">{w.minutes > 0 ? `${w.minutes} 分钟` : "时长未记录"} · {w.kcal > 0 ? `${w.kcal} 千卡` : "消耗未记录"}</span>
                    <button className="del-btn" aria-label="删除" onClick={(e) => { e.stopPropagation(); void remove("workout", w.id); }}>×</button>
                  </div>
                ))}
              </div>
            ) : <Empty />}
          </section>
        </div>

        <div className="group">
          <div className="row" style={{ gap: 10 }}>
            <Link href="/me" style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}>
              <span className="mono t3" data-i="chat" />
              <div className="body">
                <div className="title">个人档案</div>
                <div className="sub num">{profileInfo?.profile ? `${profileInfo.profile.sex === "male" ? "男" : "女"} · ${profileInfo.profile.heightCm} 厘米${wLast ? ` · ${wLast.kg.toFixed(1)} 公斤` : ""}` : "身高、体重与目标设置"}</div>
              </div>
            </Link>
            <button type="button" className="btn btn-tinted btn-sm" onClick={() => setProfileImportOpen(true)}>导入档案</button>
          </div>
          <Link className="row" href="/import">
            <span className="mono t1" data-i="image" />
            <div className="body">
              <div className="title">每日健康数据导入</div>
              <div className="sub">上传截图自动解析，或手动填写</div>
            </div>
            {chev}
          </Link>
          <Link className="row" href="/weekly"><span className="mono" data-i="chart" /><div className="body"><div className="title">健康周报</div>{weekly && <div className="sub num">{md(weekly.stats.start)} – {md(weekly.stats.end)}{weekly.stats.weightChange != null ? ` · 体重 ${signed(weekly.stats.weightChange)} 公斤` : ""}</div>}</div>{chev}</Link>
          <Link className="row" href="/checkup"><span className="mono" data-i="image" /><div className="body"><div className="title">体检报告</div>{checkup && <div className="sub num">最近一份：{checkup.reportDate} · {checkup.abnormalCount} 项异常</div>}</div>{chev}</Link>
        </div>
      </div>

      {menuAnchor && (
        <>
          <div className="mask show" style={{ background: "transparent" }} onClick={() => setMenuAnchor(null)} />
          <div className="menu show" style={{ top: menuAnchor.bottom + 8, right: Math.max(8, window.innerWidth - menuAnchor.right) }}>
            {([["bp", "血压"], ["glucose", "血糖"], ["waist", "腰围"], ["workout", "运动"]] as Array<[EntryType, string]>).map(([k, l]) => <a key={k} href="#" onClick={(e) => { e.preventDefault(); openEntry(k); }}>{l}</a>)}
          </div>
        </>
      )}
      <Sheet open={entry != null} onClose={() => setEntry(null)} title={entry ? (entry === "workout" ? "运动" : MANUAL_LABEL[entry] ?? "") : ""} right={<button className="text-btn" style={{ fontWeight: 600 }} onClick={() => void saveEntry()}>保存</button>}>
        <div className="group">
          {entry === "workout" ? (
            <>
              <div className="field"><label>日期</label><DateInput value={form.date || data?.range.to || ""} onChange={(next) => setForm({ ...form, date: next })} ariaLabel="日期" /></div>
              <div className="field"><label>类型</label><select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{WORKOUT_KINDS.map((k) => <option key={k}>{k}</option>)}</select></div>
              <div className="field"><label>时长</label><input type="number" inputMode="numeric" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} /><span className="unit">分钟</span></div>
              <div className="field"><label>消耗</label><input type="number" inputMode="numeric" value={form.kcal} onChange={(e) => setForm({ ...form, kcal: e.target.value })} /><span className="unit">千卡</span></div>
            </>
          ) : (
            <>
              <div className="field"><label>时间</label><DateInput withTime value={form.at} onChange={(next) => setForm({ ...form, at: next })} ariaLabel="时间" /></div>
              {entry === "bp" && <><div className="field"><label>收缩压</label><input type="number" inputMode="numeric" value={form.v1} onChange={(e) => setForm({ ...form, v1: e.target.value })} /><span className="unit">mmHg</span></div><div className="field"><label>舒张压</label><input type="number" inputMode="numeric" value={form.v2} onChange={(e) => setForm({ ...form, v2: e.target.value })} /><span className="unit">mmHg</span></div></>}
              {entry === "glucose" && <><div className="field"><label>血糖</label><input type="number" step="0.1" inputMode="decimal" value={form.v1} onChange={(e) => setForm({ ...form, v1: e.target.value })} /><span className="unit">mmol/L</span></div><div className="field"><label>时段</label><select value={form.context} onChange={(e) => setForm({ ...form, context: e.target.value })}><option>空腹</option><option>餐后 2 小时</option><option>随机</option></select></div></>}
              {entry === "waist" && <div className="field"><label>腰围</label><input type="number" step="0.5" inputMode="decimal" value={form.v1} onChange={(e) => setForm({ ...form, v1: e.target.value })} /><span className="unit">厘米</span></div>}
            </>
          )}
        </div>
        {formErr && <div className="err-text">{formErr}</div>}
      </Sheet>

      <Sheet open={exportOpen} onClose={() => setExportOpen(false)} title="导出数据">
        <div className="ex-lab">数据</div>
        <div className="group">
          {EXPORT_TYPES.map(([k, label]) => (
            <label className="check-row" key={k}>{label}<input type="checkbox" checked={types.includes(k)} onChange={(e) => setTypes(e.target.checked ? [...types, k] : types.filter((t) => t !== k))} /></label>
          ))}
        </div>
        <div className="ex-lab">时间</div>
        <div className="seg">{([["30", "近 30 天"], ["90", "近 90 天"], ["all", "全部"]] as const).map(([v, l]) => <button key={v} className={exRange === v ? "on" : ""} onClick={() => setExRange(v)}>{l}</button>)}</div>
        <div className="ex-lab">格式</div>
        <div className="seg">{([["xlsx", "Excel"], ["csv", "CSV"]] as const).map(([v, l]) => <button key={v} className={exFormat === v ? "on" : ""} onClick={() => setExFormat(v)}>{l}</button>)}</div>
        <button className="btn btn-fill btn-block" style={{ marginTop: 20 }} onClick={doExport} disabled={!types.length}>导出</button>
      </Sheet>
      <ProfileImportSheet open={profileImportOpen} onClose={() => setProfileImportOpen(false)} onApply={applyProfileImport} confirmLabel="保存到档案" />
    </Shell>
  );
}
