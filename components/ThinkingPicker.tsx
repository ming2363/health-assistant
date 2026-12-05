"use client";
import { useEffect, useState } from "react";
import { Sheet } from "./Sheet";

export type ThinkingLevel = "off" | "low" | "medium" | "high";

const KEY = "health.thinking.text";
const OPTIONS: Array<{ value: ThinkingLevel; label: string }> = [
  { value: "off", label: "关闭" },
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
];

export function ThinkingPicker({ value, onChange }: { value: ThinkingLevel; onChange: (v: ThinkingLevel) => void }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(KEY) as ThinkingLevel | null;
    if (saved && OPTIONS.some((o) => o.value === saved)) onChange(saved);
    // 仅挂载时读取本地偏好
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = OPTIONS.find((o) => o.value === value) ?? OPTIONS[0]!;

  return (
    <>
      <button type="button" className="model-line" onClick={() => setOpen(true)}>思考 · {current.label}</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="思考程度">
        <div className="group">
          {OPTIONS.map((o) => (
            <button
              type="button"
              key={o.value}
              className="row"
              onClick={() => { onChange(o.value); localStorage.setItem(KEY, o.value); setOpen(false); }}
            >
              <span className="body"><span className="title">{o.label}</span></span>
              <span className={`radio${o.value === value ? " on" : ""}`} />
            </button>
          ))}
        </div>
      </Sheet>
    </>
  );
}
