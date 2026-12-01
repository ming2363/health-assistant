"use client";
import Link from "next/link";
import { Sheet } from "./Sheet";
import { Icon } from "./Icons";

const ITEMS = [
  { href: "/meal?mode=photo", label: "拍照记一餐", icon: "camera", main: true },
  { href: "/meal?mode=text", label: "说或写", icon: "mic" },
  { href: "/meal?mode=dish", label: "我的菜品", icon: "bowl" },
  { href: "/?sheet=weight", label: "记体重", icon: "scale" },
  { href: "/data?sheet=manual", label: "血压血糖", icon: "pulse" },
  { href: "/import", label: "导入数据", icon: "image" },
] as const;

export function RecordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="记录" left={<span />} right={<button className="text-btn" onClick={onClose}>取消</button>}>
      <div className="rec-grid">
        {ITEMS.map((i) => (
          <Link key={i.href} href={i.href} className={"main" in i ? "main" : ""} onClick={onClose}>
            <span className="ri"><Icon name={i.icon} size={24} /></span>{i.label}
          </Link>
        ))}
      </div>
    </Sheet>
  );
}
