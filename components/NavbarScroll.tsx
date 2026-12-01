"use client";
import { useEffect } from "react";

// 对应原型 ios.js：滚过页头后导航栏加毛玻璃和小标题
export function NavbarScroll() {
  useEffect(() => {
    const nav = document.querySelector(".navbar");
    if (!nav) return;
    const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 36);
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => removeEventListener("scroll", onScroll);
  }, []);
  return null;
}
