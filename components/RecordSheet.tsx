"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Sheet } from "./Sheet";
import { Icon } from "./Icons";
import { usePhotoPicker } from "./PhotoPicker";
import { uploadAskImages } from "./compress";
import { MAX_ASK_IMAGES } from "@/lib/ask-limits";

const ITEMS = [
  { href: "/meal?mode=photo", label: "拍照记一餐", icon: "camera" },
  { href: "/meal?mode=text", label: "说或写", icon: "mic" },
  { href: "/meal?mode=dish", label: "我的菜品", icon: "bowl" },
  { href: "/?sheet=weight", label: "记体重", icon: "scale" },
  { href: "/workouts?new=1", label: "记运动", icon: "workout" },
  { href: "/data?sheet=manual", label: "血压血糖", icon: "pulse" },
  { href: "/import", label: "导入数据", icon: "image" },
] as const;

export function RecordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // 主入口：拍照/选图后带图进问答，AI 识别餐食或健康截图并生成待确认记录
  const { openPicker, pickerEl } = usePhotoPicker((files) => {
    void (async () => {
      if (busy) return;
      setBusy(true); setErr("");
      try {
        const paths = await uploadAskImages(Array.from(files), MAX_ASK_IMAGES);
        if (!paths.length) return;
        onClose();
        router.push(`/ask?q=${encodeURIComponent("帮我识别并记录图片内容")}&imgs=${paths.join(",")}`);
      } catch { setErr("图片上传失败，请重试"); } finally { setBusy(false); }
    })();
  }, true);
  return (
    <Sheet open={open} onClose={onClose} title="记录" left={<span />} right={<button className="text-btn" onClick={onClose}>取消</button>}>
      {pickerEl}
      <button type="button" className="rec-shot" onClick={openPicker} disabled={busy}>
        <span className="ri"><Icon name="camera" size={26} /></span>
        <span className="rt"><b>{busy ? "上传中…" : "拍照记录"}</b><small>餐食照片 · 睡眠/运动截图</small></span>
        <Icon name="chev" size={16} />
      </button>
      {err && <div className="rec-err">{err}</div>}
      <div className="rec-sub">分项记录</div>
      <div className="rec-grid">
        {ITEMS.map((i) => (
          // 整页跳转：部分国产浏览器的 RSC 客户端导航会卡住不切页（点「拍照记一餐」无响应）
          <a key={i.href} href={`/health${i.href}`} onClick={onClose}>
            <span className="ri"><Icon name={i.icon} size={24} /></span>{i.label}
          </a>
        ))}
      </div>
    </Sheet>
  );
}
