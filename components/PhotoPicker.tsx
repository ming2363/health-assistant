"use client";
import { useRef } from "react";

// 统一的选图入口：直接唤起系统选择器（自带拍照/图库选项）。
// 不再套自定义面板——系统选择器无法跳过，套一层会连弹两次（MIUI/iOS 均如此）。
export function usePhotoPicker(onFiles: (files: FileList) => void, multiple = false) {
  const lib = useRef<HTMLInputElement>(null);
  const openPicker = () => lib.current?.click();
  const change = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) onFiles(e.target.files);
    e.target.value = "";
  };
  const pickerEl = <input ref={lib} type="file" accept="image/*" multiple={multiple} className="hidden" onChange={change} />;
  return { openPicker, pickerEl };
}
