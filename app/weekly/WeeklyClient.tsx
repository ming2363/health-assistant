"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/components/api";
import { BarChart } from "@/components/BarChart";
import { Shell } from "@/components/Shell";
import { addDays, today } from "@/lib/server/time";
import { weekStart } from "@/lib/calc/week";
import type { WeekStats } from "@/lib/server/weekly";
import "./weekly.css";

type Note = { title: string; detail: string };
type Weekly = { stats: WeekStats; prevStats: WeekStats | null; notes: Note[] | null; notesError: "QUOTA" | "FAILED" | null; generatedOn: string; isCurrentWeek: boolean; days: string[] };

const WEEKDAY = ["一", "二", "三", "四", "五", "六", "日"];
const md = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
const num = (v: number) => Math.round(v).toLocaleString();
const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);
const shift = (d: string, n: number) => today(addDays(new Date(`${d}T12:00:00+08:00`), n));
const chevL = <svg viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M8 2L2 8l6 6" /></svg>;
const chevR = <svg viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M2 2l6 6-6 6" /></svg>;
const minLabel = (m: number) => `${Math.floor(m / 60)}时${String(m % 60).padStart(2, "0")}分`;

// 标记与样式移植自 prototype/v2/health/weekly.html
export function WeeklyClient() {
  const [start, setStart] = useState(() => weekStart(today()));
  const [data, setData] = useState<Weekly | null>(null);
  const [err, setErr] = useState(false);
  const current = weekStart(today());
  const isCurrent = start === current;

  async function load(week = start) {
    setErr(false); setData(null);
    try { setData(await api<Weekly>(`/api/weekly?week=${week}`)); } catch { setErr(true); }
  }
  useEffect(() => { void load(start); }, [start]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = data?.stats, prev = data?.prevStats;
  const kcalDiff = s?.avgKcal != null && s.budgetKcal != null ? s.avgKcal - s.budgetKcal : null;
  const stepsDiff = s?.avgSteps != null && prev?.avgSteps != null ? s.avgSteps - prev.avgSteps : null;
  const sk = <div className="stack"><div className="group"><div className="sk w60" /><div className="sk w90" /><div className="sk w90" /></div><div className="group"><div className="sk w40" /><div className="sk w90" /></div></div>;

  return (
    <Shell active="data" title="健康周报" back={{ href: "/data", label: "数据" }}>
      <div className="wrap">
        <div className="week-nav">
          <button type="button" aria-label="上一周" onClick={() => setStart(shift(start, -7))}>{chevL}</button>
          {data ? <div className="wk-title"><b className="num">{md(data.days[0]!)} – {md(data.days[6]!)}</b>{data.isCurrentWeek && <span className="meta">本周至今</span>}</div> : <b className="sk" style={{ height: 16, width: 140, margin: 0 }} />}
          <button type="button" aria-label="下一周" disabled={isCurrent} onClick={() => setStart(shift(start, 7))}>{chevR}</button>
        </div>
        {!data && !err && sk}
        {err && <div className="group"><div className="state-box"><div className="st-sub">周报暂时打不开</div><button type="button" className="btn btn-gray btn-sm" onClick={() => void load()}>重试</button></div></div>}
        {data && s && (
          <div className="stack">
            <section className="group kpis">
              <div className="kpi"><div className="k">平均摄入</div><div className="v num">{s.avgKcal != null ? num(s.avgKcal) : "--"}{s.avgKcal != null && <small>千卡</small>}</div><div className={`s num${kcalDiff == null ? "" : kcalDiff > 0 ? " up" : " down"}`}>{kcalDiff != null ? `${kcalDiff > 0 ? "高于" : "低于"}预算 ${num(Math.abs(kcalDiff))}` : ""}</div></div>
              <div className="kpi"><div className="k">体重</div><div className="v num">{s.weightEnd != null ? s.weightEnd.toFixed(1) : "--"}{s.weightEnd != null && <small>公斤</small>}</div><div className={`s num${s.weightChange == null ? "" : s.weightChange < 0 ? " down" : s.weightChange > 0 ? " up" : ""}`}>{s.weightChange != null ? `本周 ${signed(s.weightChange)} 公斤` : ""}</div></div>
              <div className="kpi"><div className="k">平均睡眠</div><div className="v num">{s.avgSleepMin != null ? minLabel(s.avgSleepMin) : "--"}</div><div className="s num">{s.avgBedTime ? `入睡平均 ${s.avgBedTime}` : ""}</div></div>
              <div className="kpi"><div className="k">日均步数</div><div className="v num">{s.avgSteps != null ? num(s.avgSteps) : "--"}</div><div className={`s num${stepsDiff == null ? "" : stepsDiff < 0 ? " up" : " down"}`}>{stepsDiff != null ? `比上周 ${stepsDiff > 0 ? "+" : ""}${num(stepsDiff)}` : ""}</div></div>
            </section>
            <div className="wk-cols">
              <div className="stack">
                <section>
                  <div className="sec-h"><h2>每日摄入</h2>{s.budgetKcal != null && <span className="meta">虚线为预算 {num(s.budgetKcal)} 千卡</span>}</div>
                  <div className="group chart"><BarChart bars={data.days.map((d, i) => ({ x: WEEKDAY[i]!, y: s.daily.find((x) => x.date === d)?.kcal ?? 0 }))} line={s.budgetKcal ?? undefined} /><div className="days">{WEEKDAY.map((w) => <span key={w}>{w}</span>)}</div></div>
                </section>
              </div>
              <div className="stack">
                <section>
                  <div className="sec-h"><h2>这周怎么样</h2>{data.notes && <span className="meta">{md(data.generatedOn)} 生成</span>}</div>
                  <div className="group">
                    {data.notes ? <ol className="notes">{data.notes.map((n, i) => <li key={i}><b>{n.title}</b><p>{n.detail}</p></li>)}</ol>
                      : <div className="state-box"><div className="st-sub">{data.notesError === "QUOTA" ? "今日 AI 额度已用完" : "要点暂时生成不了"}</div><button type="button" className="btn btn-gray btn-sm" onClick={() => void load()}>重试</button></div>}
                  </div>
                </section>
                <Link className="btn btn-tinted btn-block" href={`/ask?q=${encodeURIComponent(`帮我解读 ${md(data.days[0]!)} 那一周的周报`)}`}>问问这份周报</Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
