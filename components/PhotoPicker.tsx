"use client";
import { useRef, useState } from "react";
import { Sheet } from "./Sheet";

// 统一的选图入口：触屏设备弹「拍照 / 图库」面板，桌面直接打开文件选择
export function usePhotoPicker(onFiles: (files: FileList) => void, multiple = false) {
  const [open, setOpen] = useState(false);
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const openPicker = () => {
    if (window.matchMedia("(pointer: coarse)").matches) setOpen(true);
    else lib.current?.click();
  };
  const change = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) onFiles(e.target.files);
    e.target.value = "";
  };
  const pickerEl = (
    <>
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={change} />
      <input ref={lib} type="file" accept="image/*" multiple={multiple} className="hidden" onChange={change} />
      <Sheet open={open} onClose={() => setOpen(false)} title="添加图片">
        <div className="photo-pick">
          <button type="button" onClick={() => { setOpen(false); cam.current?.click(); }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg>
            拍照
          </button>
          <button type="button" onClick={() => { setOpen(false); lib.current?.click(); }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="5" width="16" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M4 16.5l4.5-4 4 3.5 3-2.5 4.5 3.5" /></svg>
            图库
          </button>
        </div>
      </Sheet>
    </>
  );
  return { openPicker, pickerEl };
}
