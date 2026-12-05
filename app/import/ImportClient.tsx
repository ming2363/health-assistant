"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/components/api";
import { compressByWidth } from "@/components/compress";
import { Shell } from "@/components/Shell";
import { today } from "@/lib/server/time";
import type { ImportResult } from "@/lib/server/import/health-image";
import "./import.css";

type TypeKey = "weight_report" | "sleep" | "activity" | "heart";
type Item = { type: TypeKey; date: string; time: string; fields: Record<string, string> };
type Task = {
  id: number;
  name: string;
  file?: File;
  preview?: string;
  imagePath?: string | null;
  status: "loading" | "ok" | "error" | "failed" | "quota" | "manual";
  item: Item | null;
  manualType: TypeKey | null;
  showAll?: boolean;
};

const TYPE_LABEL: Record<TypeKey, string> = { weight_report: "体重报告", sleep: "睡眠", activity: "步数与运动", heart: "心率血氧" };
// 各类型字段：中文名与单位，识别结果与手动填写共用
const FIELDS: Record<TypeKey, Array<[string, string, string?]>> = {
  weight_report: [["weightKg", "体重", "公斤"], ["bmi", "BMI"], ["bodyFatPct", "体脂率", "%"], ["bodyScore", "身体得分", "分"], ["waterKg", "体水分量", "公斤"], ["fatKg", "脂肪量", "公斤"], ["boneKg", "骨盐量", "公斤"], ["proteinKg", "蛋白质量", "公斤"], ["muscleKg", "肌肉量", "公斤"], ["skeletalMuscleKg", "骨骼肌量", "公斤"], ["fatFreeKg", "去脂体重", "公斤"], ["muscleRatePct", "肌肉率", "%"], ["waterPct", "身体水分", "%"], ["proteinPct", "蛋白质率", "%"], ["bonePct", "骨盐率", "%"], ["visceralFat", "内脏脂肪等级"], ["bmrKcal", "基础代谢", "千卡"], ["waistHipRatio", "推测腰臀比"], ["bodyAge", "身体年龄", "岁"], ["heartRate", "心率", "次/分"]],
  sleep: [["totalMin", "总时长", "分"], ["score", "评分"], ["bedTime", "入睡"], ["wakeTime", "起床"], ["deepMin", "深睡", "分"], ["lightMin", "浅睡", "分"], ["remMin", "快速眼动", "分"], ["awakeCount", "清醒次数"], ["awakeMin", "清醒时长", "分"], ["efficiencyPct", "睡眠效率", "%"], ["avgHr", "平均心率", "次/分"], ["avgSpo2", "平均血氧", "%"], ["avgResp", "平均呼吸", "次/分"]],
  activity: [["steps", "步数"], ["activeKcal", "活动消耗", "千卡"], ["distanceKm", "距离", "公里"], ["exerciseMin", "运动时长", "分"]],
  heart: [["restingHr", "静息心率", "次/分"], ["avgHr", "平均心率", "次/分"], ["avgSpo2", "平均血氧", "%"], ["avgStress", "平均压力"]],
};
const TIME_KEYS = new Set(["bedTime", "wakeTime"]);
const isTime = (k: string) => TIME_KEYS.has(k);

function toItem(r: ImportResult): Item {
  if (r.type === "weight_report") return { type: r.type, date: r.measuredAt.slice(0, 10), time: r.measuredAt.slice(11), fields: toStr(r.fields) };
  if (r.type === "unknown") throw new Error("NOT_RECOGNIZED");
  return { type: r.type, date: r.date, time: "", fields: toStr(r.fields) };
}
const toStr = (f: Record<string, unknown>) => Object.fromEntries(Object.entries(f).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));

function toPayload(item: Item): ImportResult {
  const fields = Object.fromEntries(Object.entries(item.fields).filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, isTime(k) ? v : Number(v)]));
  return (item.type === "weight_report" ? { type: "weight_report", measuredAt: `${item.date} ${item.time || "00:00"}`, fields } : { type: item.type, date: item.date, fields }) as ImportResult;
}
const count = (item: Item | null) => (item ? Object.values(item.fields).filter((v) => v !== "").length : 0);

const chev = <svg className="chev" viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M1 1l5 5-5 5" /></svg>;

export function ImportClient() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [active, setActive] = useState(0);
  const [done, setDone] = useState<Task[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  function patch(id: number, p: Partial<Task>) { setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t))); }

  async function recognize(task: Task) {
    if (!task.file) return;
    patch(task.id, { status: "loading", item: null, manualType: null });
    try {
      const blobs = await compressByWidth(task.file);
      const body = new FormData();
      blobs.forEach((blob, i) => body.append("image", new File([blob], `image-${i}.jpg`, { type: "image/jpeg" })));
      const r = await api<{ imagePath: string; result: ImportResult }>("/api/import/recognize", { method: "POST", body });
      patch(task.id, { status: "ok", imagePath: r.imagePath, item: toItem(r.result), showAll: false });
    } catch (e) {
      const err = e as { status?: number; code?: string; imagePath?: string };
      if (err?.status === 422) patch(task.id, { status: "error", imagePath: err.imagePath });
      else if (err?.status === 429) patch(task.id, { status: "quota", imagePath: err.imagePath });
      else patch(task.id, { status: "failed", imagePath: err?.imagePath });
    }
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const prevLen = tasks.length;
    const added: Task[] = Array.from(files).map((file): Task => ({
      id: ++seq.current, name: file.name, file, preview: URL.createObjectURL(file),
      status: "loading", item: null, manualType: null,
    }));
    setTasks((ts) => [...ts, ...added]);
    setActive(prevLen);
    for (const t of added) await recognize(t);
  }

  function addManual(type: TypeKey = "weight_report") {
    const nextIdx = tasks.length;
    const t: Task = {
      id: ++seq.current,
      name: `手动填写 · ${TYPE_LABEL[type]}`,
      imagePath: null,
      status: "ok",
      manualType: type,
      showAll: true,
      item: { type, date: today(), time: type === "weight_report" ? "08:00" : "", fields: {} },
    };
    setTasks((ts) => [...ts, t]);
    setActive(nextIdx);
    setError("");
  }

  function removeTask(id: number, idx: number) {
    setTasks((ts) => ts.filter((t) => t.id !== id));
    setActive((a) => (a >= idx && a > 0 ? a - 1 : 0));
  }

  const cur = tasks[active];
  const okTasks = tasks.filter((t) => t.status === "ok" && t.item && count(t.item) > 0);

  async function confirm() {
    if (!okTasks.length || busy) return;
    setBusy(true); setError("");
    try {
      await api("/api/import/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: okTasks.map((t) => ({ ...toPayload(t.item!), imagePath: t.imagePath ?? null })),
        }),
      });
      setDone(okTasks);
    } catch {
      setError("保存失败，请检查必填数值（如体重、睡眠总时长）");
    } finally { setBusy(false); }
  }

  function editField(k: string, v: string) { if (cur?.item) patch(cur.id, { item: { ...cur.item, fields: { ...cur.item.fields, [k]: v } } }); }
  function editDate(v: string) {
    if (!cur?.item) return;
    if (cur.item.type === "weight_report") patch(cur.id, { item: { ...cur.item, date: v.slice(0, 10), time: v.slice(11) } });
    else patch(cur.id, { item: { ...cur.item, date: v } });
  }
  function switchType(type: TypeKey) {
    if (!cur) return;
    patch(cur.id, {
      status: "ok",
      manualType: type,
      name: cur.file ? cur.name : `手动填写 · ${TYPE_LABEL[type]}`,
      showAll: true,
      item: { type, date: cur.item?.date ?? today(), time: type === "weight_report" ? (cur.item?.time || "08:00") : "", fields: cur.item?.type === type ? cur.item.fields : {} },
    });
  }

  const allFields = cur?.item ? FIELDS[cur.item.type] : [];
  const filledKeys = cur?.item ? Object.keys(cur.item.fields) : [];
  const shownFields: Array<[string, string, string?]> = !cur?.item
    ? []
    : cur.showAll || cur.manualType || !filledKeys.length
      ? allFields
      : allFields.filter(([k]) => k in cur.item!.fields);
  const hasMoreFields = cur?.item ? shownFields.length < allFields.length : false;

  const work = (
    <div className="import-layout stack">
      <div className="stack">
        <section>
          <div className="sec-h">
            <h2>待保存项</h2>
            <span className="meta num">{tasks.length} 条</span>
            <div style={{ display: "flex", gap: 12 }}>
              <button type="button" className="link" onClick={() => input.current?.click()}>上传截图</button>
              <button type="button" className="link" onClick={() => addManual()}>手动新增</button>
            </div>
          </div>
          <div className="group">
            {tasks.map((t, i) => (
              <div key={t.id} className={`img-item${i === active ? " active" : ""}`} style={{ cursor: "pointer" }} onClick={() => setActive(i)}>
                {t.preview ? (
                  <div className="img-thumb"><img src={t.preview} alt="图片" /></div>
                ) : (
                  <span className="mono t2" data-i="chart" style={{ width: 46, height: 46, borderRadius: 10, flex: "none" }} />
                )}
                <div className="img-info">
                  <div className="type">{t.item ? TYPE_LABEL[t.item.type] : "未识别"}</div>
                  <div className="time num">{t.item ? `${t.item.date}${t.item.time ? ` ${t.item.time}` : ""}` : t.name}</div>
                  <div className={`status ${t.status === "ok" ? "ok" : t.status === "loading" ? "loading" : "err"}`}>
                    {t.status === "loading" ? "识别中…" : t.status === "ok" ? (t.manualType ? `手动填写 · ${count(t.item)} 项` : `已识别 ${count(t.item)} 项`) : t.status === "quota" ? "今日 AI 额度已用完" : t.status === "manual" ? "手动填写" : t.status === "failed" ? "识别失败" : "没认出这张图"}
                  </div>
                </div>
                <button type="button" className="text-btn" aria-label="移除" style={{ padding: "4px 8px", color: "var(--label2)" }} onClick={(e) => { e.stopPropagation(); removeTask(t.id, i); }}>×</button>
                {chev}
              </div>
            ))}
          </div>
        </section>
        <button type="button" className="btn btn-fill btn-block" disabled={!okTasks.length || busy} onClick={confirm}>保存 {okTasks.length} 项</button>
        {error && <div className="err-text">{error}</div>}
      </div>

      <section>
        <div className="sec-h">
          <h2>数据明细</h2>
          {cur?.status === "ok" && cur.item && !cur.manualType && (
            <button type="button" className="link" onClick={() => patch(cur.id, { showAll: !cur.showAll })}>
              {hasMoreFields ? "展开全部字段" : "仅看已识别"}
            </button>
          )}
        </div>
        <div className="group">
          {cur?.preview && <div className="detail-head"><div className="detail-preview"><img src={cur.preview} alt="预览" /></div><div className="detail-meta"><h3>{cur.item ? TYPE_LABEL[cur.item.type] : cur.name}</h3><div className="sub num">{cur.item ? `${cur.item.date}${cur.item.time ? ` ${cur.item.time}` : ""}` : ""}</div></div></div>}
          {!cur && <div className="state-card"><div className="sub">未选择条目</div></div>}
          {cur?.status === "loading" && <div className="state-card bordered"><svg className="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M12 3a9 9 0 1 0 9 9" /></svg><div className="title">识别中</div></div>}
          {cur?.status === "quota" && <div className="state-card bordered"><div className="title">今日 AI 额度已用完</div><div className="state-btns"><button type="button" className="btn btn-gray btn-sm" onClick={() => patch(cur.id, { status: "manual" })}>手动填写</button></div></div>}
          {cur?.status === "failed" && <div className="state-card bordered"><div className="title">识别失败</div><div className="state-btns"><button type="button" className="btn btn-fill btn-sm" onClick={() => void recognize(cur)}>重试</button><button type="button" className="btn btn-gray btn-sm" onClick={() => patch(cur.id, { status: "manual" })}>手动填写</button></div></div>}
          {(cur?.status === "error" || cur?.status === "manual") && (
            <div className="state-card bordered">
              {cur.status === "manual" ? (
                <>
                  <div className="title">选择数据类型</div>
                  <div className="seg type-seg">
                    {(Object.keys(TYPE_LABEL) as TypeKey[]).map((k) => <button type="button" key={k} className={cur.manualType === k ? "on" : ""} onClick={() => switchType(k)}>{TYPE_LABEL[k]}</button>)}
                  </div>
                </>
              ) : (
                <>
                  <div className="title">没认出这张图</div>
                  <div className="state-btns">
                    <button type="button" className="btn btn-fill btn-sm" onClick={() => void recognize(cur)}>重试</button>
                    <button type="button" className="btn btn-gray btn-sm" onClick={() => patch(cur.id, { status: "manual" })}>手动填写</button>
                  </div>
                </>
              )}
            </div>
          )}
          {cur?.status === "ok" && cur.item && (
            <>
              {cur.manualType && (
                <div style={{ padding: "12px 16px 4px" }}>
                  <div className="seg type-seg">
                    {(Object.keys(TYPE_LABEL) as TypeKey[]).map((k) => <button type="button" key={k} className={cur.item!.type === k ? "on" : ""} onClick={() => switchType(k)}>{TYPE_LABEL[k]}</button>)}
                  </div>
                </div>
              )}
              <div className="fields-grid" style={{ borderTop: cur.preview ? ".5px solid var(--sep)" : undefined }}>
                <div className="field"><label>日期</label><input type={cur.item.type === "weight_report" ? "datetime-local" : "date"} value={cur.item.type === "weight_report" ? `${cur.item.date}T${cur.item.time || "00:00"}` : cur.item.date} onChange={(e) => editDate(e.target.value)} /></div>
                {shownFields.map(([k, label, unit]) => (
                  <div className="field" key={k}><label>{label}</label><input type={isTime(k) ? "time" : "text"} inputMode={isTime(k) ? undefined : "decimal"} className="num" value={cur.item!.fields[k] ?? ""} onChange={(e) => editField(k, e.target.value)} />{unit && <span className="unit">{unit}</span>}</div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );

  return (
    <Shell active="data" title="健康数据导入" back={{ href: "/data", label: "数据" }} actions={tasks.length && !done ? <><button className="btn btn-gray btn-sm" onClick={() => addManual()}>手动新增</button><button className="btn btn-fill btn-sm" onClick={() => input.current?.click()}>上传截图</button></> : undefined}>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
      <div className="wrap">
        {done ? (
          <div className="group done-card">
            <div className="done-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg></div>
            <h2>已保存 {done.length} 项健康数据</h2>
            <p className="muted">{done.map((t) => `${TYPE_LABEL[t.item!.type]}（${t.item!.date}）`).join("、")}已写入健康记录。</p>
            <div className="state-btns" style={{ marginTop: 8 }}><Link className="btn btn-fill" href="/">回到今日</Link><Link className="btn btn-gray" href="/data">查看数据</Link></div>
          </div>
        ) : tasks.length ? work : (
          <div className="group empty-import">
            <img className="imp-illus" src="/health/illus/import.svg" alt="" />
            <h2>体重、睡眠、运动、心率</h2>
            <div className="empty-actions" style={{ display: "grid", gap: 10 }}>
              <button type="button" className="btn btn-fill btn-block" onClick={() => input.current?.click()}>上传截图自动解析</button>
              <button type="button" className="btn btn-gray btn-block" onClick={() => addManual("weight_report")}>手动填写</button>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
