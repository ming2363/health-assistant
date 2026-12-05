"use client";
import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { ACTIVITY_LABEL } from "@/lib/calc/budget";
import type { ExtractedProfile } from "@/lib/server/profile-extract";
import { compressImage } from "./compress";
import { Sheet } from "./Sheet";

type Preview = { file: File; url: string };
type Props = {
  open: boolean;
  onClose: () => void;
  onApply: (data: ExtractedProfile) => void | Promise<void>;
  confirmLabel?: string;
};

function rowsOf(p: ExtractedProfile): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  if (p.sex) rows.push(["性别", p.sex === "male" ? "男" : "女"]);
  if (p.birthday) rows.push(["出生日期", p.birthday]);
  if (p.heightCm !== null) rows.push(["身高", `${p.heightCm} 厘米`]);
  if (p.weight !== null) rows.push(["当前体重", `${p.weight} 公斤`]);
  if (p.activity !== null) rows.push(["日常活动量", ACTIVITY_LABEL[p.activity] ?? String(p.activity)]);
  if (p.targetWeight !== null) rows.push(["目标体重", `${p.targetWeight} 公斤`]);
  if (p.planDays !== null) rows.push(["计划天数", `${p.planDays} 天`]);
  if (p.kcalOverride !== null) rows.push(["每日热量目标", `${p.kcalOverride} 千卡`]);
  if (p.waterOverride !== null) rows.push(["每日喝水目标", `${p.waterOverride} 毫升`]);
  return rows;
}

export function ProfileImportSheet({ open, onClose, onApply, confirmLabel = "填入档案" }: Props) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<Preview[]>([]);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<ExtractedProfile | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setErr("");
      setResult(null);
      setBusy(false);
      setApplying(false);
    }
  }, [open]);

  function addFiles(list: FileList | File[]) {
    const incoming = Array.from(list).filter((f) => f.type.startsWith("image/"));
    if (!incoming.length) return;
    setImages((prev) => {
      const rest = Math.max(0, 3 - prev.length);
      const added = incoming.slice(0, rest).map((file) => ({ file, url: URL.createObjectURL(file) }));
      return [...prev, ...added];
    });
    setResult(null);
    setErr("");
  }

  function removeImage(idx: number) {
    setImages((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((_, i) => i !== idx);
    });
    setResult(null);
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData.items)
      .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
      .map((it) => it.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (files.length) addFiles(files);
  }

  async function extract() {
    if ((!text.trim() && !images.length) || busy) return;
    setBusy(true);
    setErr("");
    setResult(null);
    try {
      const fd = new FormData();
      if (text.trim()) fd.append("text", text.trim());
      for (const img of images) {
        const blob = await compressImage(img.file);
        fd.append("image", blob, "profile.jpg");
      }
      const res = await fetch("/health/api/profile/extract", { method: "POST", body: fd, credentials: "same-origin" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setErr(res.status === 429 ? "今日 AI 额度已用完" : j.error || "识别失败");
        return;
      }
      const data = (await res.json()) as { extracted: ExtractedProfile; count: number };
      if (!data.count) {
        setErr("未识别到可用的档案信息");
        return;
      }
      setResult(data.extracted);
    } catch {
      setErr("识别失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!result || applying) return;
    setApplying(true);
    setErr("");
    try {
      await onApply(result);
      for (const img of images) URL.revokeObjectURL(img.url);
      setImages([]);
      setText("");
      setResult(null);
      onClose();
    } catch {
      setErr("保存失败");
    } finally {
      setApplying(false);
    }
  }

  const rows = result ? rowsOf(result) : [];

  return (
    <Sheet open={open} onClose={onClose} title="导入个人档案">
      <div className="stack" style={{ gap: 12 }}>
        <div className="group pi-box">
          <textarea
            className="pi-text"
            rows={4}
            placeholder="粘贴个人资料文字，或直接粘贴/上传截图"
            value={text}
            onChange={(e) => { setText(e.target.value); setResult(null); }}
            onPaste={onPaste}
          />
          <div className="pi-imgs">
            {images.map((img, i) => (
              <div className="pi-thumb" key={img.url}>
                <img src={img.url} alt={`截图 ${i + 1}`} />
                <button type="button" className="pi-del" aria-label="移除图片" onClick={() => removeImage(i)}>×</button>
              </div>
            ))}
            {images.length < 3 && (
              <button type="button" className="pi-add" onClick={() => fileRef.current?.click()}>
                <span>+ 截图</span>
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }}
            />
          </div>
        </div>

        <button
          type="button"
          className={`btn ${result ? "btn-gray" : "btn-fill"} btn-block`}
          disabled={busy || (!text.trim() && !images.length)}
          onClick={() => void extract()}
        >
          {busy ? "识别中…" : result ? "重新识别" : "AI 提取档案"}
        </button>

        {err && <div className="pi-err">{err}</div>}

        {rows.length > 0 && (
          <>
            <div className="group">
              {rows.map(([k, v]) => (
                <div className="row" key={k}>
                  <div className="body"><div className="title">{k}</div></div>
                  <span className="val num">{v}</span>
                </div>
              ))}
            </div>
            <button type="button" className="btn btn-fill btn-block" disabled={applying} onClick={() => void apply()}>
              {applying ? "处理中…" : confirmLabel}
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}
