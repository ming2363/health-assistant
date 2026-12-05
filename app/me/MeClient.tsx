"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ACTIVITY_LABEL, ageOn, type Budget } from "@/lib/calc/budget";
import type { Profile } from "@/lib/server/repo/profile";
import type { Goal } from "@/lib/server/repo/goal";
import { api } from "@/components/api";
import { ProfileImportSheet } from "@/components/ProfileImportSheet";
import type { ExtractedProfile } from "@/lib/server/profile-extract";
import "./me.css";

const chev = <svg className="chev" viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M1 1l5 5-5 5" /></svg>;
const md = (date: string) => { const [, m, d] = date.split("-"); return `${Number(m)}月${Number(d)}日`; };

type Props = { nickname: string; today: string; profile: Profile; budget: Budget; goal: Goal; weight: number | null; dishCount: number; days: number };

// 标记与样式移植自 prototype/v2/health/me.html
export function MeClient({ nickname, today, profile: initial, budget, goal, weight, dishCount, days }: Props) {
  const [profile, setProfile] = useState(initial);
  const [manual, setManual] = useState(profile.kcalOverride != null);
  const [kcal, setKcal] = useState(profile.kcalOverride ?? 0);
  const [water, setWater] = useState(profile.waterOverride ?? 0);
  const [waterManual, setWaterManual] = useState(profile.waterOverride != null);
  const [family, setFamily] = useState<{ outgoing: unknown[]; incoming: unknown[] } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  useEffect(() => { void api<{ outgoing: unknown[]; incoming: unknown[] }>("/api/family").then(setFamily).catch(() => setFamily(null)); }, []);

  // 预算由服务端按剩余天数算好，与今日页一致
  const shownKcal = manual ? kcal : budget.kcal;
  const w = weight ?? 0;

  async function save(next: Partial<Profile>) {
    const p = { ...profile, ...next };
    await api("/api/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
    setProfile(p);
  }

  async function applyImported(d: ExtractedProfile) {
    const nextProfile: Profile = {
      sex: d.sex ?? profile.sex,
      birthday: d.birthday ?? profile.birthday,
      heightCm: d.heightCm ?? profile.heightCm,
      activity: d.activity ?? profile.activity,
      kcalOverride: d.kcalOverride !== null ? d.kcalOverride : profile.kcalOverride,
      waterOverride: d.waterOverride !== null ? d.waterOverride : profile.waterOverride,
    };
    await api("/api/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(nextProfile) });
    if (d.weight !== null) {
      await api("/api/weights", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: today, kg: d.weight }) });
    }
    if (d.targetWeight !== null || d.planDays !== null) {
      await api("/api/goal", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          startDate: goal.startDate,
          startWeight: goal.startWeight,
          targetWeight: d.targetWeight ?? goal.targetWeight,
          planDays: d.planDays ?? goal.planDays,
        }),
      });
    }
    location.reload();
  }

  return (
    <div className="wrap">
      <div className="me-grid stack">
        <div className="stack">
          <section className="group">
            <div className="profile-card">
              <div className="avatar">{nickname.charAt(0)}</div>
              <div className="profile-info"><h2>{nickname}</h2><p className="num">已记录 {days} 天 · 距目标体重还差 {Math.max(0, w - goal.targetWeight).toFixed(1)} 公斤</p></div>
              <Link className="btn btn-tinted btn-sm" href="/onboarding">修改档案</Link>
            </div>
          </section>
          <section>
            <div className="sec-h"><h2>健康档案</h2><div style={{ display: "flex", gap: 14, alignItems: "center" }}><button type="button" className="link" onClick={() => setImportOpen(true)}>导入</button><Link className="link" href="/onboarding">重新评估</Link></div></div>
            <div className="group">
              {[
                ["性别", profile.sex === "male" ? "男" : "女"],
                ["生日", `${profile.birthday}（${ageOn(profile.birthday, today)} 岁）`],
                ["身高", `${profile.heightCm} 厘米`],
                ["当前体重", w ? `${w.toFixed(1)} 公斤` : "-"],
                ["活动量", ACTIVITY_LABEL[profile.activity]],
                ["目标体重", `${goal.targetWeight.toFixed(1)} 公斤`],
              ].map(([k, v]) => <Link key={k} className="row" href="/onboarding"><div className="body"><div className="title">{k}</div></div><span className="val num">{v}</span>{chev}</Link>)}
              <Link className="row" href="/?sheet=goal"><div className="body"><div className="title">目标期限</div><div className="sub">{md(goal.startDate)}开始 · 每周约 {budget.weeklyLossKg.toFixed(2)} 公斤</div></div><span className="val num">{goal.planDays} 天</span>{chev}</Link>
            </div>
          </section>
        </div>
        <div className="stack">
          <section>
            <div className="sec-h"><h2>每日目标</h2>{manual && <button type="button" className="link" onClick={() => { setManual(false); setKcal(0); void save({ kcalOverride: null }); }}>恢复自动</button>}</div>
            <div className="group">
              <div className="row">
                <div className="body"><div className="title">热量预算<span className={`mode-tag${manual ? "" : " auto"}`}>{manual ? "手动" : "自动"}</span></div><div className="sub num">蛋白质 {budget.proteinG}g · 碳水 {budget.carbG}g · 脂肪 {budget.fatG}g</div></div>
                <input className="budget-input num" type="number" inputMode="numeric" value={shownKcal} readOnly={!manual} aria-label="热量预算" onChange={(e) => setKcal(Number(e.target.value))} onBlur={() => manual && kcal >= 800 && kcal <= 5000 && void save({ kcalOverride: kcal })} />
                <span className="muted" style={{ fontSize: 15 }}>千卡</span>
              </div>
              <div className="row"><div className="body"><div className="title">手动设置热量预算</div></div><input type="checkbox" className="switch" aria-label="手动设置热量预算" checked={manual} onChange={(e) => { const on = e.target.checked; setManual(on); if (on) setKcal(budget.kcal); else void save({ kcalOverride: null }); }} /></div>
              <div className="field"><label htmlFor="waterGoalInput" style={{ width: 120 }}>每日喝水目标</label><input id="waterGoalInput" className="num" type="number" inputMode="numeric" step="50" value={waterManual ? water : budget.waterMl} readOnly={!waterManual} onChange={(e) => setWater(Number(e.target.value))} onBlur={() => waterManual && water >= 500 && water <= 6000 && void save({ waterOverride: water })} /><span className="unit">毫升</span></div>
              <div className="row"><div className="body"><div className="title">手动设置喝水目标</div></div><input type="checkbox" className="switch" aria-label="手动设置喝水目标" checked={waterManual} onChange={(e) => { const on = e.target.checked; setWaterManual(on); if (on) setWater(budget.waterMl); else void save({ waterOverride: null }); }} /></div>
            </div>
          </section>
          <section>
            <div className="sec-h"><h2>数据</h2></div>
            <div className="group">
              <Link className="row" href="/food#dishes"><span className="mono" data-i="bowl" /><div className="body"><div className="title">我的菜品</div><div className="sub">家常菜参考图与营养库</div></div><span className="val num">{dishCount} 道</span>{chev}</Link>
              <Link className="row" href="/import"><span className="mono" data-i="image" /><div className="body"><div className="title">健康数据导入</div><div className="sub">体重体脂、睡眠、步数、心率</div></div>{chev}</Link>
              <Link className="row" href="/data?sheet=export"><div className="body"><div className="title">导出数据</div><div className="sub">Excel、CSV</div></div>{chev}</Link>
              <Link className="row" href="/me/sources"><div className="body"><div className="title">数据来源</div><div className="sub">食物库各来源与授权</div></div>{chev}</Link>
            </div>
          </section>
          <section>
            <div className="sec-h"><h2>更多</h2></div>
            <div className="group">
              <Link className="row" href="/family"><div className="body"><div className="title">家人共享</div><div className="sub">{family ? `已分享 ${family.outgoing.length} 人 · 被分享 ${family.incoming.length} 人` : ""}</div></div>{chev}</Link>
              <Link className="row" href="/weekly"><div className="body"><div className="title">健康周报</div><div className="sub">每周摄入、体重、睡眠与步数</div></div>{chev}</Link>
              <Link className="row" href="/checkup"><div className="body"><div className="title">体检报告</div><div className="sub">体检指标与异常项</div></div>{chev}</Link>
            </div>
          </section>
          <section className="group">
            <a className="row" href="/"><span className="mono" data-i="image" /><div className="body"><div className="title" style={{ color: "var(--tint)", fontWeight: 600 }}>回到百宝箱</div></div>{chev}</a>
          </section>
        </div>
      </div>
      <ProfileImportSheet open={importOpen} onClose={() => setImportOpen(false)} onApply={applyImported} confirmLabel="保存到档案" />
    </div>
  );
}
