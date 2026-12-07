"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

// 全站埋点：自动记录页面浏览与所有链接/按钮点击，攒批上报，页面隐藏时用 beacon 兜底
type Ev = { name: "page_view" | "click"; path: string; label?: string; props?: Record<string, unknown> };
let queue: Ev[] = [];
let endpoint = "/api/events";
let timer: ReturnType<typeof setTimeout> | null = null;

function flush(beacon = false) {
  if (!queue.length) return;
  const body = JSON.stringify({ events: queue.splice(0, 50) });
  if (beacon && navigator.sendBeacon) { navigator.sendBeacon(endpoint, new Blob([body], { type: "application/json" })); return; }
  fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
}

function push(ev: Ev) {
  queue.push(ev);
  if (queue.length >= 10) flush();
  else if (!timer) timer = setTimeout(() => { timer = null; flush(); }, 5000);
}

export function Tracker({ src = "/api/events" }: { src?: string }) {
  const path = usePathname();
  endpoint = src;
  useEffect(() => {
    push({ name: "page_view", path: location.pathname + location.search, label: document.title.slice(0, 120) });
  }, [path]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("a,button,[role=button],input[type=submit],summary");
      if (!el) return;
      const label = (el.getAttribute("aria-label") || el.textContent || (el as HTMLInputElement).value || "").replace(/\s+/g, " ").trim().slice(0, 80);
      const href = el instanceof HTMLAnchorElement ? el.getAttribute("href") : null;
      if (!label && !href) return;
      push({ name: "click", path: location.pathname + location.search, label: label || undefined, props: href ? { href } : undefined });
    };
    const onHide = () => { if (document.visibilityState === "hidden") flush(true); };
    document.addEventListener("click", onClick, true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);
  return null;
}
