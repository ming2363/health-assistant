"use client";
import { useEffect, useState } from "react";
import { api } from "@/components/api";
import { Sheet } from "@/components/Sheet";
import { Shell } from "@/components/Shell";
import type { Scope, ShareRow } from "@/lib/server/repo/shares";
import "./family.css";

const SCOPES: Array<[Scope, string]> = [["body", "体重体脂"], ["meals", "饮食"], ["sleep", "睡眠"], ["activity", "运动心率"], ["manual", "血压血糖"], ["checkup", "体检报告"]];
const scopeLabel = (s: Scope) => SCOPES.find(([k]) => k === s)![1];
const md = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
// 测量时间：今天只显示时刻，否则带上月日
const when = (measuredAt: string | undefined, today: string) => !measuredAt ? "" : measuredAt.slice(0, 10) === today ? `今天 ${measuredAt.slice(11)}` : `${md(measuredAt)} ${measuredAt.slice(11)}`;
type View = { date: string; weight?: { date: string; kg: number }; body?: Record<string, number>; meals?: { count: number; kcal: number }; sleep?: { totalMin: number }; activity?: { steps?: number; activeKcal?: number }; manual?: { bp?: { v1: number; v2: number | null; measuredAt?: string } | null; glucose?: { v1: number; measuredAt?: string } | null; waist?: { v1: number; measuredAt?: string } | null }; checkup?: { reportDate: string | null; abnormal: { name: string; value: string; unit: string; flag: string }[] } | null };
const mark = (flag: string) => (flag === "high" ? "↑" : flag === "low" ? "↓" : "");

// 标记与样式移植自 prototype/v2/health/family.html
export function FamilyClient() {
  const [out, setOut] = useState<ShareRow[]>([]);
  const [inc, setInc] = useState<ShareRow[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [alias, setAlias] = useState("");
  const [scopes, setScopes] = useState<Scope[]>(["body", "meals"]);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState<ShareRow | null>(null);
  const [editScopes, setEditScopes] = useState<Scope[]>([]);
  const [viewing, setViewing] = useState<ShareRow | null>(null);
  const [view, setView] = useState<View | null>(null);

  async function load() {
    const r = await api<{ outgoing: ShareRow[]; incoming: ShareRow[] }>("/api/family");
    setOut(r.outgoing); setInc(r.incoming);
  }
  useEffect(() => { void load(); }, []);

  async function add() {
    setErr("");
    try {
      await api("/api/family", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, alias: alias || username, scopes }) });
      setAddOpen(false); setUsername(""); setAlias(""); setScopes(["body", "meals"]);
      await load();
    } catch (e) { setErr((e as { code?: string }).code === "USER_NOT_FOUND" ? "没有这个用户名" : (e as { code?: string }).code === "SELF" ? "不能分享给自己" : "分享失败"); }
  }
  async function stop(id: number) { await api(`/api/family/${id}`, { method: "DELETE" }); await load(); }
  async function saveScopes() {
    if (!editing) return;
    await api(`/api/family/${editing.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ scopes: editScopes }) });
    setEditing(null); await load();
  }
  async function openView(s: ShareRow) { setViewing(s); setView((await api<View>(`/api/family/view/${s.ownerId}`))); }
  const toggle = (list: Scope[], s: Scope) => (list.includes(s) ? list.filter((x) => x !== s) : [...list, s]);

  const bp = view?.manual?.bp;
  const bpHigh = bp && bp.v2 != null && (bp.v1 >= 140 || bp.v2 >= 90);

  return (
    <Shell active="me" title="家人共享" back={{ href: "/me", label: "我的" }} actions={<button className="btn btn-fill btn-sm" onClick={() => { setErr(""); setEditing(null); setAddOpen(true); }}>添加家人</button>}>
      <div className="wrap">
        <div className="fam-hero"><img src="/health/illus/family.svg" alt="" /><div><b>和家人一起看健康数据</b></div></div>
        <div className="fam-cols stack">
          <section>
            <div className="sec-h"><h2>我分享给</h2><button className="link" onClick={() => { setErr(""); setAddOpen(true); }}>添加家人</button></div>
            <div className="group">
              {!out.length && <div className="row"><span className="body muted">还没有分享给任何人</span></div>}
              {out.map((s) => (
                <div className="row inset" key={s.id}>
                  <span className="mono">{s.alias.charAt(0)}</span>
                  <button className="body fam-body" onClick={() => { setEditing(s); setEditScopes(s.scopes); }}>
                    <span className="title">{s.alias} <span className="muted sub-name">@{s.viewerUsername}</span></span>
                    <span className="perm">{s.scopes.map((x) => <span key={x}>{scopeLabel(x)}</span>)}</span>
                  </button>
                  <button className="text-btn danger" onClick={() => void stop(s.id)}>停止分享</button>
                </div>
              ))}
            </div>
          </section>
          <section>
            <div className="sec-h"><h2>分享给我的</h2></div>
            <div className="group">
              {!inc.length && <div className="row"><span className="body muted">还没有人分享给你</span></div>}
              {inc.map((s) => (
                <button className="row inset fam-row" key={s.id} onClick={() => void openView(s)}>
                  <span className="mono">{s.ownerNickname.charAt(0)}</span>
                  <span className="body"><span className="title">{s.alias} · {s.ownerNickname}</span><span className="sub">可查看：{s.scopes.map(scopeLabel).join("、")}</span></span>
                  <svg className="chev" viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M1 1l5 5-5 5" /></svg>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>

      <Sheet open={!!editing} onClose={() => setEditing(null)} title="可见范围" right={<button className="text-btn" style={{ fontWeight: 600 }} onClick={() => void saveScopes()}>保存</button>}>
        <div className="sec-h" style={{ padding: "18px 4px 8px" }}><h2 style={{ fontSize: 15, color: "var(--label2)", fontWeight: 500 }}>可以看到</h2></div>
        <div className="group">
          {SCOPES.map(([k, l]) => <label className="check-row" key={k}>{l}<input type="checkbox" checked={editScopes.includes(k)} onChange={() => setEditScopes(toggle(editScopes, k))} /></label>)}
        </div>
      </Sheet>
      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="添加家人" right={<button className="text-btn" style={{ fontWeight: 600 }} onClick={() => void add()}>分享</button>}>
        <div className="group">
          <div className="field"><label>对方用户名</label><input placeholder="例如 chenmei" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} /></div>
          <div className="field"><label>称呼</label><input placeholder="例如 妈妈" value={alias} onChange={(e) => setAlias(e.target.value)} /></div>
        </div>
        <div className="sec-h" style={{ margin: 18, padding: "14px 4px 8px" }}><h2 style={{ fontSize: 15, color: "var(--label2)", fontWeight: 500 }}>可以看到</h2></div>
        <div className="group">
          {SCOPES.map(([k, l]) => <label className="check-row" key={k}>{l}<input type="checkbox" checked={scopes.includes(k)} onChange={() => setScopes(toggle(scopes, k))} /></label>)}
        </div>
        {err && <div className="err-text">{err}</div>}
      </Sheet>

      <Sheet open={!!viewing} onClose={() => { setViewing(null); setView(null); }} title={`${viewing?.alias ?? ""} · 今日`} left={<span />} right={<button className="text-btn" onClick={() => { setViewing(null); setView(null); }}>完成</button>}>
        <div className="group">
          <div className="row"><span className="body"><span className="title">{view ? md(view.date) : ""}</span></span></div>
          {view && (
            <div className="view-grid">
              {view.manual?.bp && <div><div className="k">血压</div><div className={`v num${bpHigh ? " hi" : ""}`}>{bp!.v1}/{bp!.v2}<small>mmHg</small></div><div className="s">{when(view.manual.bp.measuredAt, view.date)}</div></div>}
              {view.manual?.glucose && <div><div className="k">血糖</div><div className="v num">{view.manual.glucose.v1}<small>mmol/L</small></div><div className="s">{when(view.manual.glucose.measuredAt, view.date)}</div></div>}
              {view.manual?.waist && <div><div className="k">腰围</div><div className="v num">{view.manual.waist.v1}<small>厘米</small></div><div className="s">{when(view.manual.waist.measuredAt, view.date)}</div></div>}
              {view.weight && <div><div className="k">体重</div><div className="v num">{view.weight.kg.toFixed(1)}<small>公斤</small></div>{view.body?.bodyFatPct != null && <div className="s">体脂率 {view.body.bodyFatPct}%</div>}</div>}
              {view.activity?.steps != null && <div><div className="k">步数</div><div className="v num">{view.activity.steps.toLocaleString()}</div>{view.activity.activeKcal != null && <div className="s">消耗 {view.activity.activeKcal} 千卡</div>}</div>}
              {view.meals && <div><div className="k">饮食</div><div className="v num">{view.meals.kcal}<small>千卡</small></div><div className="s">{view.meals.count} 餐已记录</div></div>}
              {view.sleep && <div><div className="k">睡眠</div><div className="v num">{Math.floor(view.sleep.totalMin / 60)}<small>时</small>{view.sleep.totalMin % 60}<small>分</small></div></div>}
              {view.checkup && (
                <div>
                  <div className="k">体检报告</div>
                  {view.checkup.abnormal.length ? <div className="ck-abn">{view.checkup.abnormal.map((a) => <span className="num" key={a.name}>{a.name} <span className="abn">{a.value}{a.unit} {mark(a.flag)}</span></span>)}</div> : <div className="v">无异常项</div>}
                  {view.checkup.reportDate && <div className="s">{view.checkup.reportDate}</div>}
                </div>
              )}
            </div>
          )}
        </div>
      </Sheet>
    </Shell>
  );
}
