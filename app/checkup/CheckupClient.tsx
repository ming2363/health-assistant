"use client";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { api } from "@/components/api";
import { compressImage } from "@/components/compress";
import { pdfToImages } from "@/components/pdf-to-images";
import { Sheet } from "@/components/Sheet";
import "./checkup.css";

type Item = { category: string; name: string; value: string; unit: string; refRange: string; flag: string; prev: string | null };
type Rep = { id: number; reportDate: string | null; title: string; org: string; status: string; itemCount?: number; abnormalCount?: number; items?: Item[] };

const chev = <svg className="chev" viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M1 1l5 5-5 5" /></svg>;
const mark = (flag: string) => (flag === "high" ? "↑" : flag === "low" ? "↓" : "");
const sub = (r: Rep) => (r.status === "recognizing" ? "识别中…" : r.status === "failed" ? "没认出来 · 重试" : `${r.itemCount} 项 · ${r.abnormalCount} 项异常`);

// 标记与样式移植自 ../toolbox/prototype/v2/health/checkup.html
export function CheckupClient() {
  const [reps, setReps] = useState<Rep[] | null>(null);
  const [cur, setCur] = useState<number | null>(null);
  const [detail, setDetail] = useState<Rep | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function load() {
    const r = await api<{ checkups: Rep[] }>("/api/checkups");
    setReps(r.checkups);
    setCur((c) => c ?? r.checkups[0]?.id ?? null);
  }
  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (cur == null) { setDetail(null); return; }
    let alive = true;
    void api<{ checkup: Rep }>(`/api/checkups/${cur}`).then((r) => alive && setDetail(r.checkup)).catch(() => alive && setDetail(null));
    return () => { alive = false; };
  }, [cur]);

  // 有报告在识别时每 3 秒刷新，直到状态不再是 recognizing
  const polling = (reps?.some((r) => r.status === "recognizing") ?? false) || detail?.status === "recognizing";
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => {
      void api<{ checkups: Rep[] }>("/api/checkups").then((r) => setReps(r.checkups)).catch(() => {});
      if (cur != null) void api<{ checkup: Rep }>(`/api/checkups/${cur}`).then((r) => setDetail(r.checkup)).catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [polling, cur]);

  function pick(id: number) {
    setCur(id);
    if (window.innerWidth < 1024) document.getElementById("detail")?.scrollIntoView({ behavior: "smooth" });
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setErr("");
    try {
      const pages: Blob[] = [];
      for (const f of Array.from(files)) {
        if (pages.length >= 6) break;
        if (f.type === "application/pdf") pages.push(...(await pdfToImages(f, 6 - pages.length)));
        else pages.push(await compressImage(f, 2000, 0.85));
      }
      const fd = new FormData();
      for (const p of pages.slice(0, 6)) fd.append("pages", p);
      const r = await api<{ id: number }>("/api/checkups", { method: "POST", body: fd });
      setReps((rs) => [{ id: r.id, reportDate: null, title: "体检报告", org: "", status: "recognizing" }, ...(rs ?? [])]);
      setCur(r.id);
    } catch (e) {
      setErr((e as { code?: string }).code === "INVALID_INPUT" ? "文件格式不支持" : "上传失败");
    } finally { setBusy(false); }
  }

  async function retry(id: number) {
    await api(`/api/checkups/${id}`, { method: "POST" });
    setReps((rs) => rs?.map((r) => (r.id === id ? { ...r, status: "recognizing" } : r)) ?? null);
    setDetail((d) => d && { ...d, status: "recognizing" });
  }

  async function remove() {
    if (cur == null) return;
    await api(`/api/checkups/${cur}`, { method: "DELETE" });
    setConfirmDel(false); setDetail(null); setCur(null);
    await load();
  }

  const abn = detail?.items?.filter((i) => i.flag) ?? [];
  const groups = new Map<string, Item[]>();
  for (const i of detail?.items ?? []) groups.set(i.category, [...(groups.get(i.category) ?? []), i]);
  const moreBtn = <button type="button" className="more-btn" aria-label="更多" onClick={(e) => setMenu(e.currentTarget.getBoundingClientRect())}><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg></button>;
  const pickFiles = () => fileRef.current?.click();

  return (
    <div className="wrap">
      <input ref={fileRef} id="ck-file" type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
      <div className="ck-cols">
        <section>
          <div className="sec-h"><h2>报告</h2><button type="button" className="link" disabled={busy} onClick={pickFiles}>{busy ? "上传中…" : "上传报告"}</button></div>
          {reps && !reps.length ? (
            <div className="group"><div className="empty"><img src="/health/illus/checkup.svg" alt="" /><p>还没有体检报告</p><button type="button" className="btn btn-fill btn-sm" disabled={busy} onClick={pickFiles}>上传报告</button></div></div>
          ) : (
            <div className="group">
              {!reps && <div className="loading"><span className="spin" />加载中</div>}
              {reps?.map((r) => (
                <button type="button" key={r.id} className={`row rep${r.id === cur ? " on" : ""}`} onClick={() => pick(r.id)}>
                  <span className="body"><span className="title" style={{ display: "block" }}>{[r.title, r.reportDate].filter(Boolean).join(" · ")}</span><span className="sub" style={{ display: "block" }}>{sub(r)}</span></span>{chev}
                </button>
              ))}
            </div>
          )}
        </section>
        <section id="detail" className="ck-sec">
          {detail?.status === "recognizing" && (
            <><div className="sec-h"><h2>{detail.title}</h2>{moreBtn}</div><div className="group"><div className="loading"><span className="spin" />正在提取指标</div></div></>
          )}
          {detail?.status === "failed" && (
            <><div className="sec-h"><h2>{detail.title}</h2>{moreBtn}</div><div className="group"><div className="state-box"><div className="st-sub">这份报告没认出来</div><button type="button" className="btn btn-gray btn-sm" onClick={() => void retry(detail.id)}>重试</button></div></div></>
          )}
          {detail?.status === "done" && (
            <>
              <div className="sec-h">
                <h2>{detail.title}</h2>
                <span className="meta num">{[detail.reportDate, detail.org].filter(Boolean).join(" · ")}</span>
                {detail.reportDate && <Link className="link" href={`/ask?q=${encodeURIComponent(`帮我解读 ${detail.reportDate} 的体检报告`)}`}>问问这份报告</Link>}
                {moreBtn}
              </div>
              <div className="stack">
                <div className="group sum">{abn.length ? <><b>{abn.length} 项异常：</b>{abn.map((i) => i.name).join("、")}</> : "各项指标都在参考范围内"}</div>
                <div className="group">
                  <table className="tbl">
                    <thead><tr><th>项目</th><th>结果</th><th>参考范围</th><th>单位</th><th>上次</th></tr></thead>
                    <tbody>
                      {[...groups].map(([cat, items]) => (
                        <Fragment key={cat || "other"}>
                          {cat && <tr className="cat"><td colSpan={5}>{cat}</td></tr>}
                          {items.map((i) => <tr key={i.name}><td>{i.name}</td><td className={`num${i.flag ? " abn" : ""}`}>{i.value}{mark(i.flag) ? ` ${mark(i.flag)}` : ""}</td><td className="ref num">{i.refRange}</td><td className="ref">{i.unit}</td><td className="chg num">{i.prev ?? "—"}</td></tr>)}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                  <div className="mlist">
                    {[...groups].map(([cat, items]) => (
                      <Fragment key={cat || "other"}>
                        {cat && <div className="cat-h">{cat}</div>}
                        {items.map((i) => (
                          <div className="row" key={i.name}>
                            <span className="body"><span className="title" style={{ display: "block" }}>{i.name}</span><span className="sub" style={{ display: "block" }}>参考 {i.refRange} {i.unit}{i.prev ? ` · 上次 ${i.prev}` : ""}</span></span>
                            <span className={`val num${i.flag ? " abn" : ""}`}>{i.value}{mark(i.flag) ? ` ${mark(i.flag)}` : ""}</span>
                          </div>
                        ))}
                      </Fragment>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
      {err && <div className="err-text">{err}</div>}

      {menu && (
        <>
          <div className="mask show" style={{ background: "transparent" }} onClick={() => setMenu(null)} />
          <div className="menu show" style={{ top: menu.bottom + 8, right: Math.max(8, window.innerWidth - menu.right) }}>
            <a href="#" style={{ color: "var(--red)" }} onClick={(e) => { e.preventDefault(); setMenu(null); setConfirmDel(true); }}>删除这份报告</a>
          </div>
        </>
      )}
      <Sheet open={confirmDel} onClose={() => setConfirmDel(false)} title="删除这份报告" right={<button className="text-btn" style={{ color: "var(--red)", fontWeight: 600 }} onClick={() => void remove()}>删除</button>}>
        <div className="group">
          <div className="row"><span className="body"><span className="title" style={{ display: "block" }}>{detail?.title}</span><span className="sub num" style={{ display: "block" }}>{detail?.reportDate ?? ""}</span></span></div>
        </div>
      </Sheet>
    </div>
  );
}
