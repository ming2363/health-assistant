"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "./Icons";
import { NavbarScroll } from "./NavbarScroll";
import { RecordSheet } from "./RecordSheet";

type Active = "today" | "food" | "ask" | "workout" | "data" | "me" | null;
const NAV = [
  { key: "today", href: "/", label: "今日", icon: "today" },
  { key: "food", href: "/food", label: "饮食", icon: "food" },
  { key: "workout", href: "/workouts", label: "运动", icon: "workout" },
  { key: "ask", href: "/ask", label: "问答", icon: "ask" },
  { key: "data", href: "/data", label: "数据", icon: "data" },
  { key: "me", href: "/me", label: "我的", icon: "user" },
] as const;

// 页面加载时调一次百宝箱的 touch，重新下发 90 天 Cookie（fetch 不加 basePath，所以用绝对路径）
function SessionTouch() {
  useEffect(() => {
    fetch("/api/auth/touch", { method: "POST" })
      .then((r) => { if (r.status === 401) window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`; })
      .catch(() => {});
  }, []);
  return null;
}

// 健康小助手页面外壳：结构与 ../toolbox/prototype/v2/health/index.html 一致
export function Shell(props: { active: Active; title: string; eyebrow?: string; back?: { href: string; label: string }; navRight?: ReactNode; actions?: ReactNode; withRail?: boolean; children: ReactNode }) {
  const [rec, setRec] = useState(false);
  const tab = (k: string) => NAV.find((n) => n.key === k)!;
  return (
    <div className="shell">
      <SessionTouch />
      <NavbarScroll />
      <aside className="sidebar">
        <div className="sb-brand"><span className="sb-logo"><Icon name="heart" size={18} /></span><span className="sb-text">健康小助手</span></div>
        <button className="sb-cta" onClick={() => setRec(true)}><Icon name="plus" size={18} /><span className="sb-text">记录</span></button>
        {NAV.map((n) => <Link key={n.key} className={`sb-item${props.active === n.key ? " on" : ""}`} href={n.href}><Icon name={n.icon} /><span className="sb-text">{n.label}</span></Link>)}
        <a className="sb-item sb-foot" href="/"><Icon name="chevLeft" /><span className="sb-text muted">百宝箱</span></a>
      </aside>
      <main className={`main${props.withRail ? " with-rail" : ""}`}>
        <header className="navbar">
          {props.back ? <Link className="nb-back" href={props.back.href}><Icon name="chevLeft" size={19} />{props.back.label}</Link> : <a className="nb-back" href="/"><Icon name="chevLeft" size={19} />百宝箱</a>}
          <span className="nb-title">{props.title}</span>
          <div className="nb-right">{props.navRight}</div>
        </header>
        <div className="page-head">
          <div>{props.eyebrow && <div className="eyebrow">{props.eyebrow}</div>}<h1>{props.title}</h1></div>
          {props.actions && <div className="actions">{props.actions}</div>}
        </div>
        {props.children}
      </main>
      <nav className="tabbar">
        {(["today", "food", "workout"] as const).map((k) => <Link key={k} className={props.active === k ? "on" : ""} href={tab(k).href}><Icon name={tab(k).icon} size={25} />{tab(k).label}</Link>)}
        <a className="tab-center" href="#" onClick={(e) => { e.preventDefault(); setRec(true); }}><span className="fab"><Icon name="plus" size={26} /></span>记录</a>
        {(["ask", "data", "me"] as const).map((k) => <Link key={k} className={props.active === k ? "on" : ""} href={tab(k).href}><Icon name={tab(k).icon} size={25} />{tab(k).label}</Link>)}
      </nav>
      <RecordSheet open={rec} onClose={() => setRec(false)} />
    </div>
  );
}
