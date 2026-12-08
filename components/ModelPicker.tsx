"use client";
import { useEffect, useState } from "react";
import { api } from "./api";
import { Sheet } from "./Sheet";

type Model = { model: string; label: string; isDefault: boolean };
type Purpose = "vision" | "text";
const KEY: Record<Purpose, string> = { vision: "health.model.vision", text: "health.model.text" };

// 「模型 · 显示名」一行小字，点开底部面板单选；选过的存在本机，不在当前列表里时当作没选
export function ModelPicker({ purpose, value, onChange }: { purpose: Purpose; value: string | null; onChange: (model: string | null) => void }) {
  const [list, setList] = useState<Model[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    api<{ models: Model[] }>(`/api/ai/models?purpose=${purpose}`)
      .then((r) => { if (!alive) return; setList([...r.models].sort((a, b) => a.label.localeCompare(b.label))); const saved = localStorage.getItem(KEY[purpose]); onChange(r.models.some((m) => m.model === saved) ? saved : null); })
      .catch(() => {});
    return () => { alive = false; };
    // 只在挂载时读取一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purpose]);

  if (!list.length) return null;
  const current = list.find((m) => m.model === value) ?? list.find((m) => m.isDefault) ?? list[0]!;
  return (
    <>
      <button type="button" className="model-line" onClick={() => setOpen(true)}>模型 · {current.label}</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="模型">
        <div className="group">
          {list.map((m) => (
            <button type="button" key={m.model} className="row" onClick={() => { onChange(m.isDefault ? null : m.model); localStorage.setItem(KEY[purpose], m.model); setOpen(false); }}>
              <span className="body" style={{ display: "flex", alignItems: "baseline", gap: 6 }}><span className="title">{m.label}</span>{m.isDefault && <span className="sub">默认</span>}</span>
              <span className={`radio${m.model === current.model ? " on" : ""}`} />
            </button>
          ))}
        </div>
      </Sheet>
    </>
  );
}
