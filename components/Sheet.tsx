"use client";
import type { ReactNode } from "react";

// 底部面板（手机）/ 居中弹窗（平板以上），样式类见 ios.css 的 .sheet/.mask
export function Sheet(props: { open: boolean; onClose: () => void; title: string; left?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className={`mask${props.open ? " show" : ""}`} onClick={props.onClose} />
      <div className={`sheet${props.open ? " show" : ""}`} role="dialog" aria-label={props.title}>
        <div className="grabber" />
        <div className="sh-head">
          {props.left ?? <button className="text-btn" onClick={props.onClose}>取消</button>}
          <h3>{props.title}</h3>
          {props.right ?? <span />}
        </div>
        {props.children}
      </div>
    </>
  );
}
