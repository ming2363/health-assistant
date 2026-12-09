"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Sheet } from "./Sheet";
import { Icon } from "./Icons";

// 图库用明确 MIME 而非 image/*：安卓浏览器对 image/* 会再弹一层系统「相机/文件」选择框
const GALLERY_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,image/bmp";
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// 小米/华为/OPPO/vivo 自带浏览器和微信等内置 WebView 无视 accept 明细，任何 file input 都再弹一层自己的
// 「相机/文件」框；这些环境只唤起一次系统选择器，避免自定义面板+系统框连弹两次
const NATIVE_UA = /MiuiBrowser|XiaoMi|HuaweiBrowser|HBPC|HeyTapBrowser|VivoBrowser|Quark|UCBrowser|MicroMessenger|MQQBrowser|baiduboxapp|Weibo/i;

// 统一的选图入口：安卓用自定义面板（拍照直达相机、图库直达相册）；
// iOS 与自带选择框的浏览器直接唤起系统选择器（自带拍照/图库），避免连弹两次
export function usePhotoPicker(onFiles: (files: FileList) => void, multiple = false) {
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const [mounted, setMounted] = useState(false);
  const [show, setShow] = useState(false);
  const [native, setNative] = useState(false);
  useEffect(() => { setNative(isIOS() || NATIVE_UA.test(navigator.userAgent)); }, []);
  useEffect(() => { if (mounted) setShow(true); }, [mounted]);
  const openPicker = () => {
    if (native) { lib.current?.click(); return; }
    if (mounted) setShow(true); else setMounted(true);
  };
  const change = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) onFiles(e.target.files);
    e.target.value = "";
    setShow(false);
  };
  const pickerEl = (
    <>
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={change} />
      <input ref={lib} type="file" accept={native ? "image/*" : GALLERY_ACCEPT} multiple={multiple} className="hidden" onChange={change} />
      {mounted && createPortal(
        <Sheet open={show} onClose={() => setShow(false)} title="添加图片" left={<span />} right={<button className="text-btn" onClick={() => setShow(false)}>取消</button>}>
          <div className="pick-grid">
            <button type="button" onClick={() => cam.current?.click()}><span className="ri"><Icon name="camera" size={26} /></span>拍照</button>
            <button type="button" onClick={() => lib.current?.click()}><span className="ri"><Icon name="image" size={26} /></span>从图库选择</button>
          </div>
        </Sheet>,
        document.body,
      )}
    </>
  );
  return { openPicker, pickerEl };
}
