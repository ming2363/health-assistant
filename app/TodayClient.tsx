"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { MEAL_LABEL, MEAL_TYPES, type MealType } from "@/lib/calc/meal-type";
import { planBudget, type Budget } from "@/lib/calc/budget";
import { goalProgress } from "@/lib/calc/goal";
import { formatMinutes } from "@/lib/calc/format";
import { sumTotals } from "@/lib/calc/nutrition";
import { addDays } from "@/lib/server/time";
import type { Today } from "@/lib/server/today";
import type { Profile } from "@/lib/server/repo/profile";
import { api } from "@/components/api";
import { Shell } from "@/components/Shell";
import { Sheet } from "@/components/Sheet";
import { DateInput } from "@/components/DateInput";
import { Ring } from "@/components/Ring";
import { Icon } from "@/components/Icons";
import { usePhotoPicker } from "@/components/PhotoPicker";
import { uploadAskImages } from "@/components/compress";
import { MAX_ASK_IMAGES } from "@/lib/ask-limits";
import type { Recipe, RecipesRes } from "./food/FoodClient";

type Props = { nickname: string; initial: Today; profile: Profile };
type Advice = { items: Array<{ title: string; detail: string }>; generatedAt: string | null };

const WEEK = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const MEAL_ICON: Record<MealType, string> = { breakfast: "sunrise", lunch: "sun", dinner: "moon", snack: "cup" };
const HOT = ["我最近睡得怎么样", "按现在的速度多久到目标", "今天晚饭吃什么合适"];
const num = (v: number) => v.toLocaleString();
const md = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日`;
// 额度类错误（用户额度或全局预算）统一提示
const isQuota = (code: string | null) => code === "GLOBAL_BUDGET_EXCEEDED";
const chev = <svg className="chev" viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M1 1l5 5-5 5" /></svg>;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const fileUrl = (p: string) => `/health/api/files/${p.split("/").map(encodeURIComponent).join("/")}`;
const parse = (s: string) => {
  if (!ISO_DATE.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
};

// 标记与样式移植自 prototype/v2/health/index.html
export function TodayClient({ nickname, initial, profile }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = initial;
  const budget = t.budget!;
  const goal = t.goal!;
  const [open, setOpen] = useState<MealType | null>(null);
  const [weightOpen, setWeightOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  // 「记录」面板等入口带 ?sheet=weight / goal 进入：打开对应面板后去掉参数
  const sheet = searchParams.get("sheet");
  useEffect(() => {
    if (sheet !== "weight" && sheet !== "goal") return;
    if (sheet === "weight") setWeightOpen(true); else setGoalOpen(true);
    router.replace("/");
  }, [sheet, router]);
  const [water, setWater] = useState(t.water);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [adviceErr, setAdviceErr] = useState<string | null>(null);
  const [regen, setRegen] = useState(false);
  const [recipe, setRecipe] = useState<RecipesRes | null>(null);
  const [recipeDone, setRecipeDone] = useState(false);
  const [recipeQuota, setRecipeQuota] = useState(false);
  const [homeImgs, setHomeImgs] = useState<string[]>([]);
  const [upBusy, setUpBusy] = useState(false);
  const [upErr, setUpErr] = useState("");
  async function addHomeImgs(files: FileList) {
    if (upBusy) return;
    setUpBusy(true); setUpErr("");
    try { const paths = await uploadAskImages(Array.from(files), MAX_ASK_IMAGES - homeImgs.length); setHomeImgs((xs) => [...xs, ...paths].slice(0, MAX_ASK_IMAGES)); }
    catch { setUpErr("图片上传失败，请重试"); } finally { setUpBusy(false); }
  }
  const { openPicker, pickerEl } = usePhotoPicker((f) => void addHomeImgs(f), true);
  useEffect(() => { setWater(t.water); }, [t.water]);
  useEffect(() => {
    let alive = true;
    api<Advice>("/api/advice").then((a) => { if (alive) setAdvice(a); }).catch((e: { code?: string }) => { if (alive) setAdviceErr(e?.code ?? "FAILED"); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    let alive = true;
    api<RecipesRes>("/api/recipes").then((r) => { if (alive && r.recipes[0]) setRecipe(r); }).catch((e: { status?: number }) => { if (alive && e?.status === 429) setRecipeQuota(true); });
    return () => { alive = false; };
  }, []);

  const dateLabel = useMemo(() => { const d = parse(t.date); return d ? `${md(d)} ${WEEK[d.getDay()]}` : t.date; }, [t.date]);
  const w = t.currentWeight?.kg ?? 0;
  const cap = budget.kcal + t.burnKcal;
  const pct = (v: number, m: number) => Math.min(100, Math.round((v / Math.max(1, m)) * 100));
  // 「N 餐」按有记录的餐次计数，与下方列表一致
  const mealsEaten = MEAL_TYPES.filter((k) => t.meals.some((m) => m.mealType === k && m.items.length)).length;

  async function addWater(ml: number) {
    const { id } = await api<{ id: number }>("/api/water", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ml }) });
    setWater((x) => ({ total: x.total + ml, goal: x.goal, logs: [{ id, ml, time: new Date().toTimeString().slice(0, 5) }, ...x.logs] }));
  }
  async function undoWater() {
    const first = water.logs[0];
    if (!first) return;
    await api(`/api/water/${first.id}`, { method: "DELETE" });
    setWater((x) => ({ total: x.total - first.ml, goal: x.goal, logs: x.logs.slice(1) }));
  }
  async function delMeal(id: number) {
    await api(`/api/meals/${id}`, { method: "DELETE" });
    setOpen(null);
    router.refresh();
  }
  async function refreshAdvice() {
    setRegen(true);
    try { setAdvice(await api<Advice>("/api/advice", { method: "POST" })); setAdviceErr(null); } catch (e) { setAdviceErr((e as { code?: string })?.code ?? "FAILED"); } finally { setRegen(false); }
  }
  async function useRecipe(r: Recipe) {
    await api("/api/recipes/use", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: recipe!.date, mealType: recipe!.mealType, recipeId: r.id }) });
    setRecipeDone(true);
    router.refresh();
  }
  function goAsk(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (homeImgs.length) params.set("imgs", homeImgs.join(","));
    router.push(`/ask${params.toString() ? `?${params.toString()}` : ""}`);
  }

  return (
    <Shell active="today" title="今日" eyebrow={dateLabel} withRail navRight={<Link className="me-btn mobile-only" href="/me" aria-label="我的">{nickname.charAt(0)}</Link>} actions={<Link className="btn btn-gray btn-sm" href="/import">导入健康数据</Link>}>
      <div className="wrap ask-hero">
        {(homeImgs.length > 0 || upBusy || upErr) && (
          <div className="ask-imgs">
            {homeImgs.map((p) => (
              <span className="ask-img" key={p}>
                <img src={fileUrl(p)} alt="待提问图片" />
                <button type="button" aria-label="移除图片" onClick={() => setHomeImgs((xs) => xs.filter((x) => x !== p))}>×</button>
              </span>
            ))}
            {upBusy && <span className="ask-img up">上传中…</span>}
            {upErr && <span className="ask-img-err">{upErr}</span>}
          </div>
        )}
        <form className="ask-box" onSubmit={goAsk}>
          <Icon name="search" />
          <input name="q" placeholder="问问健康助手" autoComplete="off" />
          <button type="button" className="icon-btn ask-attach" aria-label="添加图片" disabled={upBusy || homeImgs.length >= MAX_ASK_IMAGES} onClick={openPicker}><Icon name="camera" size={20} /></button>
          <button className="btn btn-fill" type="submit" disabled={upBusy}>立即提问</button>
        </form>
        <div className="hot-q"><span>常问</span>{HOT.map((q) => <Link key={q} href={`/ask?q=${encodeURIComponent(q)}`}>{q}</Link>)}</div>
        {pickerEl}
      </div>

      <div className="wrap content">
        <div className="stack">
          <section className="group goal">
            <div className="goal-top">
              <div className="gv"><b className="num">{goal.startWeight.toFixed(1)}</b><span>初始体重</span></div>
              <img src="/health/illus/goal.svg" alt="" />
              <div className="gv tgt"><b className="num">{goal.targetWeight.toFixed(1)}</b><span>目标体重</span></div>
            </div>
            <div className="goal-foot">
              <div className="goal-pill">
                <div className="goal-track"><i style={{ width: `${goal.percent}%` }} /></div>
                <span className="num">第 {goal.passedDays} 天，已减 {goal.lostKg.toFixed(1)} 公斤，还剩 {goal.remainingDays} 天</span>
              </div>
              <button className="goal-edit" onClick={() => setGoalOpen(true)} aria-label="修改目标"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg></button>
            </div>
          </section>

          <section className="group">
            <div className="energy">
              <Ring value={t.eaten.kcal} max={cap}>
                <span>还可以吃</span><b className="num">{num(Math.max(0, t.leftKcal))}</b><span>千卡</span>
              </Ring>
              <div className="macros">
                {([["蛋白质", t.eaten.protein, budget.proteinG, "var(--green)"], ["碳水", t.eaten.carb, budget.carbG, "var(--orange)"], ["脂肪", t.eaten.fat, budget.fatG, "var(--purple)"]] as Array<[string, number, number, string]>).map(([k, v, m, c]) => (
                  <div className="macro" key={k}><div className="k"><span>{k}</span><span className="num">{v} / {m} 克</span></div><div className="bar"><i style={{ width: `${pct(v, m)}%`, background: c }} /></div></div>
                ))}
              </div>
            </div>
            <div className="energy-foot">
              <div>已吃<b className="num">{num(t.eaten.kcal)}</b></div>
              <div>活动消耗<b className="num">+{num(t.burnKcal)}</b></div>
              <div>预算<b className="num">{num(budget.kcal)}</b></div>
            </div>
          </section>

          <section className="group metrics">
            {t.currentWeight && <Link className="metric" href="/data#weight"><div className="k" style={{ color: "var(--purple)" }}>体重</div><div className="v num">{w.toFixed(1)}<small>公斤</small></div></Link>}
            {t.body?.bodyFatPct != null && <Link className="metric" href="/data#body"><div className="k" style={{ color: "var(--indigo)" }}>体脂率</div><div className="v num">{t.body.bodyFatPct}<small>%</small></div><div className="s">BMI {(w / Math.pow(profile.heightCm / 100, 2)).toFixed(1)}</div></Link>}
            {t.sleep && <Link className="metric" href="/data#sleep"><div className="k" style={{ color: "var(--teal)" }}>睡眠</div><div className="v num">{formatMinutes(t.sleep.totalMin)}</div><div className="s">{t.sleep.score != null ? `评分 ${t.sleep.score} · ` : ""}{t.sleep.bedTime ?? "-"} 入睡</div></Link>}
            {t.activity?.steps != null && <Link className="metric" href="/data#steps"><div className="k" style={{ color: "var(--orange)" }}>步数</div><div className="v num">{num(t.activity.steps)}</div><div className="s">消耗 {num(t.activity.activeKcal ?? 0)} 千卡</div></Link>}
            <Link className="metric" href="/workouts"><div className="k" style={{ color: "var(--green)" }}>运动</div><div className="v num">{t.workoutWeek.minutes}<small>分钟</small></div><div className="s">本周 {t.workoutWeek.count} 次</div></Link>
            {(() => { const hr = t.sleep?.avgHr ?? t.activity?.restingHr; return hr != null ? <Link className="metric" href="/data#heart"><div className="k" style={{ color: "var(--red)" }}>心率</div><div className="v num">{hr}<small>次/分</small></div><div className="s">{t.sleep?.avgHr != null ? "睡眠平均" : "静息"}{(() => { const s = t.sleep?.avgSpo2 ?? t.activity?.avgSpo2; return s != null ? ` · 血氧 ${s}%` : ""; })()}</div></Link> : null; })()}
          </section>

          <section>
            <div className="sec-h"><h2>饮食</h2><span className="meta num">{mealsEaten} 餐 · {num(t.eaten.kcal)} 千卡</span><Link className="link" href="/meal">记一餐</Link></div>
            <div className="group" id="meals">
              {MEAL_TYPES.map((k) => {
                // 同一餐次可能有多条记录：行内汇总，展开后按记录分组
                const recs = t.meals.filter((x) => x.mealType === k && x.items.length);
                const has = recs.length > 0;
                const isOpen = open === k;
                const names = [...new Set(recs.flatMap((m) => m.items.map((i) => i.name)))].join("、");
                const kcal = sumTotals(recs.map((m) => m.totals)).kcal;
                const time = recs.reduce((min, m) => (m.time < min ? m.time : min), recs[0]?.time ?? "");
                return (
                  <div className={`meal-item${isOpen ? " open" : ""}`} key={k}>
                    {has ? (
                      <button type="button" className="row meal" onClick={() => setOpen(isOpen ? null : k)}>
                        <span className="time num">{time}</span>
                        <span className="mono" data-i={MEAL_ICON[k]} />
                        <span className="body"><span className="title" style={{ display: "block" }}>{MEAL_LABEL[k]}</span><span className="sub" style={{ display: "block" }}>{names}</span></span>
                        <span className="kcal num">{num(kcal)}</span>{chev}
                      </button>
                    ) : (
                      <Link className="row meal" href={`/meal?meal=${k}`}>
                        <span className="time num" />
                        <span className="mono" data-i={MEAL_ICON[k]} />
                        <span className="body"><span className="title" style={{ display: "block" }}>{MEAL_LABEL[k]}</span><span className="sub" style={{ display: "block" }}>还没有记录</span></span>
                        <span className="text-btn">记录</span>
                      </Link>
                    )}
                    {recs.map((m) => (
                      <div className="foods" key={m.id}><div>
                        {recs.length > 1 && <div className="food food-rec"><span className="muted">{m.time}</span></div>}
                        {m.items.map((i, idx) => <div className="food" key={idx}><span>{i.name}<span className="from">{i.grams} 克{i.source === "dish" ? " · 我的菜品" : ""}</span></span><span className="num muted">{num(i.kcal)} 千卡</span></div>)}
                        <div className="food"><button className="text-btn" style={{ padding: "4px 0" }} onClick={() => void delMeal(m.id)}>删除这条记录</button></div>
                      </div></div>
                    ))}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <aside className="rail stack" style={{ marginTop: 20 }}>
          <section>
            <div className="sec-h"><h2>建议</h2></div>
            <div className="group">
              {adviceErr ? (
                <div className="pad" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px" }}><span className="muted">{isQuota(adviceErr) ? "今日 AI 额度已用完" : "建议暂时生成不了"}</span>{!isQuota(adviceErr) && <button className="text-btn" onClick={() => void refreshAdvice()}>重试</button>}</div>
              ) : !advice ? (
                <div className="advice"><div className="sk w60" /><div className="sk w90" /><div className="sk w90" /></div>
              ) : (
                <>
                  <ol className="advice" style={{ opacity: regen ? 0.4 : 1 }}>{advice.items.map((a) => <li key={a.title}><div><b>{a.title}</b><p>{a.detail}</p></div></li>)}</ol>
                  <div className="gen"><span className="num">{advice.generatedAt ? `${advice.generatedAt.slice(0, 10) === t.date ? "今天" : (() => { const d = parse(advice.generatedAt.slice(0, 10)); return d ? md(d) : advice.generatedAt.slice(0, 10); })()} ${advice.generatedAt.slice(11)} 更新` : "还没有生成"}</span><button onClick={() => void refreshAdvice()} disabled={regen}>{regen ? "生成中…" : "刷新"}</button></div>
                </>
              )}
            </div>
          </section>

          {recipeQuota && !recipe && (
            <section>
              <div className="sec-h"><h2>推荐</h2><Link className="link" href="/food#recipes">更多</Link></div>
              <div className="group"><div className="pad muted">今日 AI 额度已用完</div></div>
            </section>
          )}

          {recipe && (() => {
            const r = recipe.recipes[0]!;
            const label = recipe.date !== t.date && recipe.mealType === "breakfast" ? "明天早餐" : MEAL_LABEL[recipe.mealType];
            return (
              <section>
                <div className="sec-h"><h2>{label}吃什么</h2><Link className="link" href="/food#recipes">更多</Link></div>
                <div className="group">
                  <div className="row inset">
                    <span className="mono" data-i="bowl" />
                    <div className="body"><div className="title">{r.name}</div><div className="sub num">约 {r.kcal} 千卡 · 蛋白质 {r.proteinG} 克{r.note ? ` · ${r.note}` : ""}</div></div>
                    <button type="button" className="btn btn-tinted btn-sm" disabled={recipeDone} onClick={() => void useRecipe(r)}>{recipeDone ? "已记录" : `记为${label}`}</button>
                  </div>
                </div>
              </section>
            );
          })()}

          <section className="group pad water">
            <div className="head"><b>喝水</b><span className="num muted">{num(water.total)} / {num(water.goal)} 毫升</span></div>
            <div className="bar"><i style={{ width: `${pct(water.total, water.goal)}%`, background: "var(--blue)" }} /></div>
            <div className="ops">
              <button className="btn btn-gray btn-sm" onClick={() => void addWater(250)}>+250</button>
              <button className="btn btn-gray btn-sm" onClick={() => void addWater(500)}>+500</button>
              <button className="text-btn" style={{ marginLeft: "auto" }} onClick={() => void undoWater()} disabled={!water.logs.length}>撤销</button>
            </div>
          </section>
        </aside>
      </div>

      <Sheet open={weightOpen} onClose={() => setWeightOpen(false)} title="记体重" right={<button className="text-btn" style={{ fontWeight: 600 }} type="submit" form="weightForm">保存</button>}>
        {weightOpen && <WeightSheet kg={w} date={t.date} onSaved={() => { setWeightOpen(false); router.replace("/"); }} />}
      </Sheet>
      <Sheet open={goalOpen} onClose={() => setGoalOpen(false)} title="减重目标" right={<button className="text-btn" style={{ fontWeight: 600 }} type="submit" form="goalForm">保存</button>}>
        {goalOpen && <GoalSheet goal={goal} today={t.date} weight={w} profile={profile} onSaved={() => { setGoalOpen(false); router.refresh(); }} />}
      </Sheet>
    </Shell>
  );
}

// 记体重面板：表单通过头部「保存」按钮提交
function WeightSheet({ kg, date, onSaved }: { kg: number; date: string; onSaved: () => void }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const d = String(fd.get("date") ?? "");
    const k = Number(fd.get("kg"));
    setFailed(false);
    if (!(k >= 25 && k <= 300 && /^\d{4}-\d{2}-\d{2}$/.test(d))) { setFailed(true); return; }
    try {
      await api("/api/weights", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: d, kg: k }) });
      onSaved();
      router.refresh();
    } catch { setFailed(true); }
  }
  return (
    <form id="weightForm" className="group" onSubmit={onSubmit}>
      <div className="field"><label>体重</label><input name="kg" type="number" inputMode="decimal" step={0.1} defaultValue={kg} /><span className="unit">公斤</span></div>
      <div className="field"><label>日期</label><DateInput name="date" defaultValue={date} ariaLabel="日期" /></div>
      {failed && <div className="form-fail">保存失败</div>}
    </form>
  );
}

// 修改目标面板：输入时实时计算达成日期、每周减重与每日预算
function GoalSheet({ goal, today, weight, profile, onSaved }: { goal: NonNullable<Today["goal"]>; today: string; weight: number; profile: Profile; onSaved: () => void }) {
  const [v, setV] = useState({ startDate: goal.startDate, startWeight: goal.startWeight, targetWeight: goal.targetWeight, planDays: goal.planDays });
  const [failed, setFailed] = useState(false);
  const safeDays = Number.isFinite(v.planDays) && v.planDays > 0 ? Math.min(1000, Math.round(v.planDays)) : 1;
  const safeTarget = Number.isFinite(v.targetWeight) && v.targetWeight > 0 ? v.targetWeight : weight;
  const passed = goalProgress({ ...v, planDays: safeDays, targetWeight: safeTarget }, weight, today).passedDays;
  const plan = planBudget({ ...profile, currentWeight: weight, targetWeight: safeTarget, remainingDays: Math.max(1, safeDays - Math.max(0, passed)), date: today });
  const parsedStart = parse(v.startDate);
  const end = parsedStart ? md(addDays(parsedStart, safeDays)) : "-";
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFailed(false);
    const okWeight = (x: number) => Number.isFinite(x) && x >= 25 && x <= 300;
    if (!ISO_DATE.test(v.startDate) || !okWeight(v.startWeight) || !okWeight(v.targetWeight) || !(Number.isFinite(v.planDays) && v.planDays >= 7 && v.planDays <= 1000)) { setFailed(true); return; }
    try {
      await api("/api/goal", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(v) });
      onSaved();
    } catch { setFailed(true); }
  }
  return (
    <form id="goalForm" onSubmit={onSubmit}>
      <div className="group">
        <div className="field"><label>开始日期</label><DateInput value={v.startDate} onChange={(next) => setV({ ...v, startDate: next })} ariaLabel="开始日期" /></div>
        <div className="field"><label>初始体重</label><input type="number" step={0.1} inputMode="decimal" value={v.startWeight} onChange={(e) => setV({ ...v, startWeight: Number(e.target.value) })} /><span className="unit">公斤</span></div>
        <div className="field"><label>目标体重</label><input type="number" step={0.1} inputMode="decimal" value={v.targetWeight} onChange={(e) => setV({ ...v, targetWeight: Number(e.target.value) })} /><span className="unit">公斤</span></div>
        <div className="field"><label>计划天数</label><input type="number" inputMode="numeric" value={v.planDays} onChange={(e) => setV({ ...v, planDays: Number(e.target.value) })} /><span className="unit">天</span></div>
      </div>
      <div className="goal-calc num"><b>{end}</b>达成 · 每周约 <b>{plan.weeklyLossKg.toFixed(2)}</b> 公斤 · 每日预算约 <b>{num(plan.kcalAuto)}</b> 千卡</div>
      {failed && <div className="form-fail">保存失败</div>}
    </form>
  );
}
