"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/components/api";
import { Shell } from "@/components/Shell";
import { DateInput } from "@/components/DateInput";
import { Icon } from "@/components/Icons";
import { formatMinutes } from "@/lib/calc/format";
import { dayDelta } from "@/lib/calc/delta";
import { addDays } from "@/lib/server/time";
import type { ActivityData, BodyData, SleepData } from "@/lib/server/repo/metrics";
import type { ManualRow, Workout } from "@/lib/server/repo/manual";
import { BODY_FIELDS, Delta, STAGES, bodyDigits } from "../../DataClient";
import "../../data.css";

type Day = {
  date: string;
  weight: { date: string; kg: number } | null;
  weightPrev: { date: string; kg: number } | null;
  body: { date: string; measuredAt: string; data: BodyData; imagePath: string | null } | null;
  bodyPrev: { date: string; data: BodyData } | null;
  sleep: (SleepData & { date: string; imagePath: string | null }) | null;
  sleepPrev: (SleepData & { date: string }) | null;
  activity: (ActivityData & { date: string; imagePath: string | null }) | null;
  activityPrev: (ActivityData & { date: string }) | null;
  manual: ManualRow[];
  workouts: Workout[];
};
const md = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
const fmtDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fileUrl = (p: string) => `/health/api/files/${p.split("/").map(encodeURIComponent).join("/")}`;
const MANUAL_LABEL: Record<string, string> = { bp: "血压", glucose: "血糖", waist: "腰围" };

function Shot({ p }: { p: string | null }) {
  if (!p) return null;
  return <a className="shot" href={fileUrl(p)} target="_blank" rel="noreferrer"><img src={fileUrl(p)} alt="原始截图" /></a>;
}

// 当日详情：体重/身体成分、睡眠、步数与运动、心率、手动记录五个分区，图表点按或数据页卡片进入
export function DayClient({ date }: { date: string }) {
  const router = useRouter();
  const [d, setD] = useState<Day | null>(null);
  useEffect(() => {
    let alive = true;
    setD(null);
    api<Day>(`/api/day?date=${date}`).then((r) => { if (alive) setD(r); }).catch(() => {});
    return () => { alive = false; };
  }, [date]);
  useEffect(() => {
    if (d && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [d]);
  const shift = (n: number) => router.push(`/data/day/${fmtDay(addDays(new Date(`${date}T00:00:00`), n))}`);

  const wCur = d?.weight ?? (d?.body?.data.weightKg != null ? { date: d.body.date, kg: d.body.data.weightKg } : null);
  const wPrev = d?.weightPrev ?? (d?.bodyPrev?.data.weightKg != null ? { date: d.bodyPrev.date, kg: d.bodyPrev.data.weightKg } : null);
  const s = d?.sleep ?? null;
  const sp = d?.sleepPrev ?? null;
  const a = d?.activity ?? null;
  const ap = d?.activityPrev ?? null;
  const stageTotal = s ? STAGES.reduce((sum, [k]) => sum + (Number(s[k]) || 0), 0) : 0;
  const empty = d && !wCur && !d.body && !s && !a && !d.manual.length && !d.workouts.length;

  return (
    <Shell active="data" title={`${md(date)} 详情`} back={{ href: "/data", label: "数据" }}>
      <div className="wrap day-wrap stack">
        <div className="day-bar">
          <button type="button" className="icon-btn" aria-label="前一天" onClick={() => shift(-1)}><Icon name="chevLeft" size={18} /></button>
          <DateInput value={date} onChange={(v) => router.push(`/data/day/${v}`)} ariaLabel="日期" />
          <button type="button" className="icon-btn" aria-label="后一天" onClick={() => shift(1)}><Icon name="chev" size={18} /></button>
        </div>
        {!d ? <div className="state-box"><div className="st-sub">加载中…</div></div> : empty ? (
          <div className="state-box"><div className="st-sub">当天没有数据</div><Link className="btn btn-tinted btn-sm" href="/import">导入健康数据</Link></div>
        ) : (
          <>
            {(wCur || d.body) && (
              <section id="weight">
                <div className="sec-h"><h2>体重与身体成分</h2>{d.body && <span className="meta num">{d.body.measuredAt.slice(11)} 测量</span>}</div>
                <div className="group">
                  {wCur && (
                    <div className="chart-head">
                      <div><div className="k">{md(wCur.date)}</div><div className="big num">{wCur.kg.toFixed(1)}<small>公斤</small></div><Delta d={dayDelta(wCur.kg, wPrev?.kg, wCur.date, wPrev?.date)} unit="公斤" /></div>
                    </div>
                  )}
                  {d.body && (
                    <div className="body-grid num">
                      {BODY_FIELDS.filter(([k]) => d.body!.data[k] != null).map(([k, label, unit, fmt]) => (
                        <div className="body-cell" key={k}><div className="k">{label}</div><div className="v">{fmt(d.body!.data[k]!)}{unit && <small>{unit}</small>}</div><Delta d={dayDelta(d.body!.data[k]!, d.bodyPrev?.data[k], d.body!.date, d.bodyPrev?.date, bodyDigits(k))} unit={unit} /></div>
                      ))}
                    </div>
                  )}
                  <Shot p={d.body?.imagePath ?? null} />
                </div>
              </section>
            )}
            {s && (
              <section id="sleep">
                <div className="sec-h"><h2>睡眠</h2>{s.score != null && <span className="meta num">评分 {s.score}{s.efficiencyPct != null ? ` · 效率 ${s.efficiencyPct}%` : ""}</span>}</div>
                <div className="group">
                  <div className="chart-head">
                    <div><div className="k">{md(s.date)}</div><div className="big num">{Math.floor(s.totalMin / 60)}<small>时</small>{String(s.totalMin % 60).padStart(2, "0")}<small>分</small></div><Delta d={dayDelta(s.totalMin, sp?.totalMin, s.date, sp?.date, 0)} unit="分钟" /></div>
                    {(s.bedTime || s.wakeTime) && <div className="right"><span>入睡 — 起床</span><b className="num">{s.bedTime?.slice(0, 5) ?? "--"} — {s.wakeTime?.slice(0, 5) ?? "--"}</b></div>}
                  </div>
                  {stageTotal > 0 && (
                    <div className="sleep-stage-wrap">
                      <div className="stage-bar">
                        {STAGES.filter(([k]) => Number(s[k]) > 0).map(([k, , color]) => <i key={k} style={{ width: `${(Number(s[k])! / stageTotal) * 100}%`, background: color }} />)}
                      </div>
                      <div className="stage-legend num">
                        {STAGES.filter(([k]) => Number(s[k]) > 0).map(([k, label, color]) => (
                          <div className="stage-item" key={k}>
                            <span><i className="dot" style={{ background: color }} />{label}</span>
                            <span><span className="v">{formatMinutes(Number(s[k]))}</span>{k === "awakeMin" && s.awakeCount != null ? <span className="pct">{s.awakeCount}次</span> : <span className="pct">{Math.round((Number(s[k]) / stageTotal) * 100)}%</span>}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {(s.avgHr != null || s.avgSpo2 != null || s.avgResp != null) && (
                    <div className="vital-grid num">
                      {s.avgHr != null && <div className="vital-cell"><div className="k" style={{ color: "var(--red)" }}>睡眠平均心率</div><div className="v">{s.avgHr}<small>次/分</small></div><Delta d={dayDelta(s.avgHr, sp?.avgHr, s.date, sp?.date, 0)} /></div>}
                      {s.avgSpo2 != null && <div className="vital-cell"><div className="k" style={{ color: "var(--blue)" }}>平均血氧</div><div className="v">{s.avgSpo2}<small>%</small></div><Delta d={dayDelta(s.avgSpo2, sp?.avgSpo2, s.date, sp?.date, 0)} /></div>}
                      {s.avgResp != null && <div className="vital-cell"><div className="k" style={{ color: "var(--teal)" }}>平均呼吸</div><div className="v">{s.avgResp}<small>次/分</small></div><Delta d={dayDelta(s.avgResp, sp?.avgResp, s.date, sp?.date, 1)} /></div>}
                    </div>
                  )}
                  <Shot p={s.imagePath} />
                </div>
              </section>
            )}
            {(a || d.workouts.length > 0) && (
              <section id="steps">
                <div className="sec-h"><h2>步数与运动</h2></div>
                <div className="group">
                  {a?.steps != null && (
                    <div className="chart-head">
                      <div><div className="k">{md(a.date)}</div><div className="big num">{a.steps.toLocaleString()}<small>步</small></div><Delta d={dayDelta(a.steps, ap?.steps, a.date, ap?.date, 0)} unit="步" /></div>
                      {a.activeKcal != null && <div className="right"><span>活动消耗</span><b className="num">{a.activeKcal} 千卡</b></div>}
                    </div>
                  )}
                  {a && (
                    <div className="body-grid num">
                      {a.distanceKm != null && <div className="body-cell"><div className="k">距离</div><div className="v">{a.distanceKm}<small>公里</small></div></div>}
                      {a.exerciseMin != null && <div className="body-cell"><div className="k">锻炼时长</div><div className="v">{a.exerciseMin}<small>分钟</small></div></div>}
                      {a.avgStress != null && <div className="body-cell"><div className="k">平均压力</div><div className="v">{a.avgStress}</div></div>}
                    </div>
                  )}
                  {d.workouts.map((w) => (
                    <Link className="row" key={w.id} href={`/workouts?id=${w.id}`}>
                      <div className="body"><div className="title">{w.detail?.name || w.kind}</div><div className="sub num">{w.minutes > 0 ? `${w.minutes} 分钟` : w.detail?.main ? `${w.detail.main.v} ${w.detail.main.u}` : "时长未记录"} · {w.kcal > 0 ? `${w.kcal} 千卡` : "消耗未记录"}</div></div>
                      <Icon name="chev" size={14} />
                    </Link>
                  ))}
                  <Shot p={a?.imagePath ?? null} />
                </div>
              </section>
            )}
            {(a?.restingHr != null || s?.avgHr != null) && (
              <section id="heart">
                <div className="sec-h"><h2>心率</h2></div>
                <div className="group">
                  <div className="vital-grid num">
                    {a?.restingHr != null && <div className="vital-cell"><div className="k" style={{ color: "var(--red)" }}>静息心率</div><div className="v">{a.restingHr}<small>次/分</small></div><Delta d={dayDelta(a.restingHr, ap?.restingHr, a.date, ap?.date, 0)} /></div>}
                    {s?.avgHr != null && <div className="vital-cell"><div className="k" style={{ color: "var(--red)" }}>睡眠平均心率</div><div className="v">{s.avgHr}<small>次/分</small></div><Delta d={dayDelta(s.avgHr, sp?.avgHr, s.date, sp?.date, 0)} /></div>}
                    {s?.avgSpo2 != null && <div className="vital-cell"><div className="k" style={{ color: "var(--blue)" }}>平均血氧</div><div className="v">{s.avgSpo2}<small>%</small></div><Delta d={dayDelta(s.avgSpo2, sp?.avgSpo2, s.date, sp?.date, 0)} /></div>}
                  </div>
                </div>
              </section>
            )}
            {d.manual.length > 0 && (
              <section id="manual">
                <div className="sec-h"><h2>手动记录</h2></div>
                <div className="group">
                  {d.manual.map((m) => (
                    <div className="row" key={m.id}>
                      <div className="body"><div className="title">{MANUAL_LABEL[m.type]}{m.type === "glucose" && m.context ? ` · ${m.context}` : ""}</div><div className="sub num">{m.measuredAt.slice(11)}</div></div>
                      <span className="val num">{m.type === "bp" ? `${m.v1}/${m.v2} mmHg` : m.type === "glucose" ? `${m.v1} mmol/L` : `${m.v1} 厘米`}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}
