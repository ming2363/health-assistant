import "./ios.css";
import type { Metadata, Viewport } from "next";
import { Tracker } from "@/components/Tracker";

export const metadata: Metadata = { title: "健康小助手", manifest: "/manifest.webmanifest" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#F7F7F8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="zh-CN"><body><Tracker src="/health/api/events" />{children}</body></html>;
}
