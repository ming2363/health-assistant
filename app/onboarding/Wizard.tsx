"use client";
import { useState } from "react";
import { ACTIVITY_LABEL, ageOn, planBudget } from "@/lib/calc/budget";
import { addDays, today as todayOf } from "@/lib/server/time";
import type { Profile } from "@/lib/server/repo/profile";
import type { Goal } from "@/lib/server/repo/goal";
import { api } from "@/components/api";
import { ProfileImportSheet } from "@/components/ProfileImportSheet";
import { DateInput } from "@/components/DateInput";
import type { ExtractedProfile } from "@/lib/server/profile-extract";
import "./onboarding.css";

const ACTIVITY_OPTIONS = [
  { val: 1.2, desc: "办公室工作，几乎不额外运动" },
  { val: 1.375, desc: "每周轻度运动或快走 1–3 天" },
  { val: 1.55, desc: "每周中等强度训练 3–5 天" },
  { val: 1.725, desc: "每周高强度运动 6–7 天或体力工作" },
] as const;
const DAYS = [90, 120, 140, 180];
const chk = <span className="chk"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg></span>;
const md = (date: string) => { const [, m, d] = date.split("-"); return `${Number(m)}月${Number(d)}日`; };

type Props = { today: string; initial: { profile: Profile | null; goal: Goal | null; weight: number | null } };

// 标记与样式移植自 prototype/v2/health/onboarding.html：一屏一问 7 步 + 结果页
export function Wizard({ today, initial }: Props) {
  const [step, setStep] = useState(0);
  const [sex, setSex] = useState<"male" | "female">(initial.profile?.sex ?? "male");
  const [birthday, setBirthday] = useState(initial.profile?.birthday ?? "1990-01-01");
  const [height, setHeight] = useState(initial.profile?.heightCm ?? 170);
  const [weight, setWeight] = useState(initial.weight ?? 70);
  const [activity, setActivity] = useState<number>(initial.profile?.activity ?? 1.375);
  const [target, setTarget] = useState(initial.goal?.targetWeight ?? (initial.weight ?? 70));
  const [planDays, setPlanDays] = useState(initial.goal?.planDays ?? 140);
  const [kcalOverride, setKcalOverride] = useState<number | null>(initial.profile?.kcalOverride ?? null);
  const [waterOverride, setWaterOverride] = useState<number | null>(initial.profile?.waterOverride ?? null);
  const [custom, setCustom] = useState("");
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const plan = planBudget({ sex, birthday, heightCm: height, activity, currentWeight: weight, targetWeight: target, remainingDays: planDays, date: today, kcalOverride, waterOverride });
  const valid = birthday.length === 10 && height >= 100 && height <= 230 && weight >= 30 && weight <= 250 && target >= 30 && target <= 250;
  const pct = step < 7 ? Math.round(((step + 1) / 7) * 100) : 100;
  const next = () => setStep((s) => Math.min(7, s + 1));
  const prev = () => setStep((s) => Math.max(0, s - 1));

  async function finish() {
    setSaving(true);
    try {
      await api("/api/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ sex, birthday, heightCm: height, activity, kcalOverride, waterOverride }) });
      await api("/api/weights", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: today, kg: weight }) });
      await api("/api/goal", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ startDate: initial.goal?.startDate ?? today, startWeight: initial.goal?.startWeight ?? weight, targetWeight: target, planDays }) });
      location.href = "/health";
    } finally {
      setSaving(false);
    }
  }

  function applyImported(d: ExtractedProfile) {
    if (d.sex) setSex(d.sex);
    if (d.birthday) setBirthday(d.birthday);
    if (d.heightCm !== null) setHeight(d.heightCm);
    if (d.weight !== null) setWeight(d.weight);
    if (d.activity !== null) setActivity(d.activity);
    if (d.targetWeight !== null) setTarget(d.targetWeight);
    else if (d.weight !== null && !initial.goal) setTarget(d.weight);
    if (d.planDays !== null) {
      setPlanDays(d.planDays);
      setCustom(DAYS.includes(d.planDays) ? "" : String(d.planDays));
    }
    if (d.kcalOverride !== null) setKcalOverride(d.kcalOverride);
    if (d.waterOverride !== null) setWaterOverride(d.waterOverride);
    setStep(7);
  }

  // 计算结果一律取整显示
  const num = (v: number) => Math.round(v).toLocaleString();
  return (
    <div className="wrap">
      <div className="ob-layout">
        <div>
          <div className="wiz-prog"><div className="bar"><i style={{ background: "var(--tint)", width: `${pct}%` }} /></div><span className="step-txt num">{step < 7 ? `${step + 1} / 7` : "完成评估"}</span><button type="button" className="btn btn-tinted btn-sm" onClick={() => setImportOpen(true)}>文字/截图导入</button></div>
          <div className="group" id="stepContainer">
            {step === 0 && (
              <div className="wiz-card">
                <div className="wiz-head"><div className="step-k">第 1 步</div><h2>你的生理性别</h2></div>
                <div className="opt-list">{(["male", "female"] as const).map((s) => <button key={s} type="button" className={`opt-btn${sex === s ? " on" : ""}`} onClick={() => setSex(s)}><div><span className="t">{s === "male" ? "男" : "女"}</span></div>{chk}</button>)}</div>
                <div className="wiz-foot"><button type="button" className="btn btn-fill btn-block" onClick={next}>继续</button></div>
              </div>
            )}
            {step === 1 && (
              <div className="wiz-card">
                <div className="wiz-head"><div className="step-k">第 2 步</div><h2>你的出生日期</h2></div>
                <div className="big-input-box"><div className="big-input-line"><DateInput className="date-big" value={birthday} onChange={setBirthday} ariaLabel="出生日期" /></div><div className="big-sub num">当前年龄：{birthday.length === 10 ? ageOn(birthday, today) : "-"} 岁</div></div>
                <div className="wiz-foot"><button type="button" className="btn btn-gray" onClick={prev}>上一步</button><button type="button" className="btn btn-fill" style={{ flex: 1 }} onClick={next} disabled={birthday.length !== 10}>继续</button></div>
              </div>
            )}
            {step === 2 && (
              <div className="wiz-card">
                <div className="wiz-head"><div className="step-k">第 3 步</div><h2>你的身高</h2></div>
                <div className="big-input-box"><div className="big-input-line"><input type="number" className="num" inputMode="numeric" min={100} max={230} value={height} onChange={(e) => setHeight(Number(e.target.value))} /><span className="u">厘米</span></div><div className="quick-btns">{[165, 170, 173, 178, 182].map((h) => <button key={h} type="button" className="btn btn-gray btn-sm" onClick={() => setHeight(h)}>{h}</button>)}</div></div>
                <div className="wiz-foot"><button type="button" className="btn btn-gray" onClick={prev}>上一步</button><button type="button" className="btn btn-fill" style={{ flex: 1 }} onClick={next} disabled={height < 100 || height > 230}>继续</button></div>
              </div>
            )}
            {step === 3 && (
              <div className="wiz-card">
                <div className="wiz-head"><div className="step-k">第 4 步</div><h2>当前体重</h2></div>
                <div className="big-input-box"><div className="big-input-line"><input type="number" className="num" inputMode="decimal" step="0.1" min={30} max={250} value={weight} onChange={(e) => setWeight(Number(e.target.value))} /><span className="u">公斤</span></div><div className="big-sub num">当前 BMI：{(weight / Math.pow(height / 100, 2)).toFixed(1)}</div></div>
                <div className="wiz-foot"><button type="button" className="btn btn-gray" onClick={prev}>上一步</button><button type="button" className="btn btn-fill" style={{ flex: 1 }} onClick={next} disabled={weight < 30 || weight > 250}>继续</button></div>
              </div>
            )}
            {step === 4 && (
              <div className="wiz-card">
                <div className="wiz-head"><div className="step-k">第 5 步</div><h2>日常活动量</h2></div>
                <div className="opt-list">{ACTIVITY_OPTIONS.map((a) => <button key={a.val} type="button" className={`opt-btn${activity === a.val ? " on" : ""}`} onClick={() => setActivity(a.val)}><div><span className="t">{ACTIVITY_LABEL[a.val]}</span><span className="s">{a.desc}</span></div>{chk}</button>)}</div>
                <div className="wiz-foot"><button type="button" className="btn btn-gray" onClick={prev}>上一步</button><button type="button" className="btn btn-fill" style={{ flex: 1 }} onClick={next}>继续</button></div>
              </div>
            )}
            {step === 5 && (
              <div className="wiz-card">
                <div className="wiz-head"><div className="step-k">第 6 步</div><h2>目标体重</h2></div>
                <div className="big-input-box"><div className="big-input-line"><input type="number" className="num" inputMode="decimal" step="0.1" min={30} max={250} value={target} onChange={(e) => setTarget(Number(e.target.value))} /><span className="u">公斤</span></div><div className="big-sub num">{weight - target > 0 ? `计划减重 ${(weight - target).toFixed(1)} 公斤` : "维持当前体重（热量缺口为 0）"}</div></div>
                <div className="wiz-foot"><button type="button" className="btn btn-gray" onClick={prev}>上一步</button><button type="button" className="btn btn-fill" style={{ flex: 1 }} onClick={next} disabled={target < 30 || target > 250}>继续</button></div>
              </div>
            )}
            {step === 6 && (
              <div className="wiz-card">
                <div className="wiz-head"><div className="step-k">第 7 步</div><h2>计划多少天达成</h2></div>
                <div className="opt-list">
                  {DAYS.map((d) => <button key={d} type="button" className={`opt-btn${planDays === d && !custom ? " on" : ""}`} onClick={() => { setPlanDays(d); setCustom(""); }}><div><span className="t">{d} 天</span><span className="s">每周约 {Math.max(0, ((weight - target) / d) * 7).toFixed(2)} 公斤 · {md(todayOf(addDays(new Date(), d)))}达成</span></div>{chk}</button>)}
                  <div className={`opt-btn${custom ? " on" : ""}`}><div><span className="t">自定义天数</span></div><input type="number" className="input num" style={{ width: 100 }} inputMode="numeric" min={7} max={1000} placeholder="7–1000" value={custom} onChange={(e) => { setCustom(e.target.value); if (Number(e.target.value) >= 7) setPlanDays(Number(e.target.value)); }} /></div>
                </div>
                <div className="wiz-foot"><button type="button" className="btn btn-gray" onClick={prev}>上一步</button><button type="button" className="btn btn-fill" style={{ flex: 1 }} onClick={next} disabled={planDays < 7 || planDays > 1000}>查看计算结果</button></div>
              </div>
            )}
            {step === 7 && (
              <>
                <div className="res-hero"><div className="k">每日热量预算</div><div className="v num">{num(plan.kcal)}<small>千卡</small></div><div className="s num">TDEE {num(plan.tdee)} − 每日缺口 {plan.deficit} 千卡（下限 {sex === "male" ? "1,500" : "1,200"}）</div></div>
                <div className="calc-grid num"><div className="calc-cell"><div className="k">基础代谢 BMR</div><div className="v">{num(plan.bmr)}<small>千卡</small></div></div><div className="calc-cell"><div className="k">总消耗 TDEE</div><div className="v">{num(plan.tdee)}<small>千卡</small></div></div><div className="calc-cell"><div className="k">热量缺口</div><div className="v">{plan.deficit}<small>千卡</small></div></div></div>
                <div className="row"><div className="body"><div className="title">蛋白质目标</div><div className="sub">1.2 克 × 体重 {weight.toFixed(1)} 公斤</div></div><span className="val num" style={{ color: "var(--label)", fontWeight: 600 }}>{plan.proteinG} 克</span></div>
                <div className="row"><div className="body"><div className="title">脂肪目标</div><div className="sub">热量预算 × 25% ÷ 9</div></div><span className="val num" style={{ color: "var(--label)", fontWeight: 600 }}>{plan.fatG} 克</span></div>
                <div className="row"><div className="body"><div className="title">碳水化合物目标</div><div className="sub">剩余热量 ÷ 4</div></div><span className="val num" style={{ color: "var(--label)", fontWeight: 600 }}>{plan.carbG} 克</span></div>
                <div className="row"><div className="body"><div className="title">每日喝水目标</div><div className="sub">体重 × 30 毫升（取整到 50 毫升）</div></div><span className="val num" style={{ color: "var(--blue)", fontWeight: 600 }}>{num(plan.waterMl)} 毫升</span></div>
                <div className="pad" style={{ display: "flex", gap: 10, borderTop: ".5px solid var(--sep)" }}><button type="button" className="btn btn-gray" onClick={prev}>重新调整</button><button type="button" className="btn btn-fill" style={{ flex: 1 }} onClick={finish} disabled={saving}>{saving ? "保存中" : "完成"}</button></div>
              </>
            )}
          </div>
        </div>
        <aside className="side-overview">
          <section>
            <div className="sec-h"><h2>档案项目</h2></div>
            <div className="group">
              {[[sex === "male" ? "男" : "女", "性别"], [`${birthday}（${ageOn(birthday, today)} 岁）`, "生日"], [`${height} 厘米`, "身高"], [`${weight.toFixed(1)} 公斤`, "当前体重"], [ACTIVITY_LABEL[activity], "活动量"], [`${target.toFixed(1)} 公斤`, "目标体重"], [`${planDays} 天`, "计划天数"]].map(([v, k], i) => <button key={k} type="button" className="row" style={i === step ? { background: "color-mix(in srgb,var(--tint) 8%,var(--bg2))" } : undefined} onClick={() => setStep(i)}><div className="body"><div className="title" style={i === step ? { color: "var(--tint)", fontWeight: 600 } : undefined}>{i + 1}. {k}</div></div><span className="val num">{v}</span></button>)}
            </div>
          </section>
          <section>
            <div className="sec-h"><h2>实时计算预览</h2><span className="meta">Mifflin-St Jeor 公式</span></div>
            <div className="group">
              <div className="calc-grid num"><div className="calc-cell"><div className="k">BMR</div><div className="v">{num(plan.bmr)}<small>千卡</small></div></div><div className="calc-cell"><div className="k">TDEE</div><div className="v">{num(plan.tdee)}<small>千卡</small></div></div><div className="calc-cell"><div className="k">每日预算</div><div className="v" style={{ color: "var(--tint)" }}>{num(plan.kcal)}<small>千卡</small></div></div></div>
              <div className="row"><div className="body"><div className="title">三大营养素</div></div><span className="val num">蛋白 {plan.proteinG}g · 碳水 {plan.carbG}g · 脂肪 {plan.fatG}g</span></div>
              <div className="row"><div className="body"><div className="title">每日喝水</div></div><span className="val num">{num(plan.waterMl)} 毫升</span></div>
            </div>
          </section>
        </aside>
      </div>
      <ProfileImportSheet open={importOpen} onClose={() => setImportOpen(false)} onApply={applyImported} confirmLabel="填入档案" />
    </div>
  );
}
