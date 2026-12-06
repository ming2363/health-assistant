"use client";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;
const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

const pad = (n: number) => String(n).padStart(2, "0");

function todayParts(): { y: number; m: number; d: number; hh: number; mm: number } {
  const now = new Date();
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate(), hh: now.getHours(), mm: now.getMinutes() };
}

function parseDate(v: string): { y: number; m: number; d: number } | null {
  const m = ISO_DATE.exec(v.trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const check = new Date(y, mo - 1, d);
  if (check.getFullYear() !== y || check.getMonth() !== mo - 1 || check.getDate() !== d) return null;
  return { y, m: mo, d };
}

function parseDateTime(v: string): { y: number; m: number; d: number; hh: number; mm: number } | null {
  const m = ISO_DATETIME.exec(v.trim());
  if (!m) {
    const dp = parseDate(v);
    return dp ? { ...dp, hh: 8, mm: 0 } : null;
  }
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), hh = Number(m[4]), mm = Number(m[5]);
  const check = new Date(y, mo - 1, d);
  if (check.getFullYear() !== y || check.getMonth() !== mo - 1 || check.getDate() !== d) return null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return { y, m: mo, d, hh, mm };
}

function formatDate(y: number, m: number, d: number) {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function formatDisplay(v: string, withTime: boolean) {
  if (withTime) {
    const p = parseDateTime(v);
    return p ? `${p.y}/${pad(p.m)}/${pad(p.d)} ${pad(p.hh)}:${pad(p.mm)}` : "选择时间";
  }
  const p = parseDate(v);
  return p ? `${p.y}/${pad(p.m)}/${pad(p.d)}` : "选择日期";
}

function buildMonthCells(year: number, month: number): Array<{ y: number; m: number; d: number; other: boolean }> {
  const first = new Date(year, month - 1, 1);
  // 周一为第一列：0..6
  const lead = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const prevMonthDays = new Date(year, month - 1, 0).getDate();
  const cells: Array<{ y: number; m: number; d: number; other: boolean }> = [];
  const prevY = month === 1 ? year - 1 : year;
  const prevM = month === 1 ? 12 : month - 1;
  for (let i = lead - 1; i >= 0; i--) {
    cells.push({ y: prevY, m: prevM, d: prevMonthDays - i, other: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ y: year, m: month, d, other: false });
  }
  const nextY = month === 12 ? year + 1 : year;
  const nextM = month === 12 ? 1 : month + 1;
  const rest = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= rest; d++) {
    cells.push({ y: nextY, m: nextM, d, other: true });
  }
  return cells;
}

type Props = {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  withTime?: boolean;
  className?: string;
  minYear?: number;
  maxYear?: number;
  ariaLabel?: string;
};

// 纯前端日历选择器：避免部分浏览器原生 input[type=date] 弹窗导致页面崩溃
export function DateInput({
  id,
  name,
  value,
  defaultValue = "",
  onChange,
  withTime = false,
  className = "",
  minYear = 1920,
  maxYear = 2035,
  ariaLabel,
}: Props) {
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue);
  useEffect(() => {
    if (!controlled) setInner(defaultValue);
  }, [controlled, defaultValue]);

  const current = controlled ? value : inner;
  const [open, setOpen] = useState(false);

  const initial = useMemo(() => {
    const t = todayParts();
    if (withTime) return parseDateTime(current) ?? t;
    const p = parseDate(current);
    return p ? { ...p, hh: t.hh, mm: t.mm } : t;
  }, [current, withTime]);

  const [viewY, setViewY] = useState(initial.y);
  const [viewM, setViewM] = useState(initial.m);
  const [pickD, setPickD] = useState({ y: initial.y, m: initial.m, d: initial.d });
  const [pickH, setPickH] = useState(initial.hh);
  const [pickMin, setPickMin] = useState(initial.mm);

  function openPicker() {
    setViewY(initial.y);
    setViewM(initial.m);
    setPickD({ y: initial.y, m: initial.m, d: initial.d });
    setPickH(initial.hh);
    setPickMin(initial.mm);
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function commit(next: string) {
    if (!controlled) setInner(next);
    onChange?.(next);
    setOpen(false);
  }

  function stepMonth(delta: number) {
    let m = viewM + delta;
    let y = viewY;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    if (y < minYear || y > maxYear) return;
    setViewY(y);
    setViewM(m);
  }

  const cells = useMemo(() => buildMonthCells(viewY, viewM), [viewY, viewM]);
  const years = useMemo(() => {
    const arr: number[] = [];
    for (let y = maxYear; y >= minYear; y--) arr.push(y);
    return arr;
  }, [minYear, maxYear]);
  const today = todayParts();
  const display = formatDisplay(current, withTime);
  const empty = withTime ? !parseDateTime(current) : !parseDate(current);

  const modal = open && typeof document !== "undefined" ? createPortal(
    <div className="dp-root" role="dialog" aria-modal="true" aria-label={ariaLabel ?? (withTime ? "选择时间" : "选择日期")}>
      <div className="dp-mask" onClick={() => setOpen(false)} />
      <div className="dp-card" onClick={(e) => e.stopPropagation()}>
        <div className="dp-head">
          <button type="button" className="dp-nav" aria-label="上个月" onClick={() => stepMonth(-1)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3.5L5.5 8 10 12.5" /></svg>
          </button>
          <div className="dp-ym">
            <select aria-label="年份" value={viewY} onChange={(e) => setViewY(Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y}年</option>)}
            </select>
            <select aria-label="月份" value={viewM} onChange={(e) => setViewM(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m}月</option>)}
            </select>
          </div>
          <button type="button" className="dp-nav" aria-label="下个月" onClick={() => stepMonth(1)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5L10.5 8 6 12.5" /></svg>
          </button>
        </div>

        <div className="dp-week">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>

        <div className="dp-grid">
          {cells.map((c) => {
            const selected = pickD.y === c.y && pickD.m === c.m && pickD.d === c.d;
            const isToday = today.y === c.y && today.m === c.m && today.d === c.d;
            return (
              <button
                key={`${c.y}-${c.m}-${c.d}`}
                type="button"
                className={`dp-day num${c.other ? " other" : ""}${selected ? " on" : ""}${isToday ? " today" : ""}`}
                onClick={() => {
                  if (withTime) {
                    setPickD({ y: c.y, m: c.m, d: c.d });
                    setViewY(c.y);
                    setViewM(c.m);
                  } else {
                    commit(formatDate(c.y, c.m, c.d));
                  }
                }}
              >
                {c.d}
              </button>
            );
          })}
        </div>

        {withTime && (
          <div className="dp-time">
            <span>时间</span>
            <div className="dp-time-sel">
              <select aria-label="小时" value={pickH} onChange={(e) => setPickH(Number(e.target.value))}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{pad(h)} 时</option>)}
              </select>
              <span>:</span>
              <select aria-label="分钟" value={pickMin} onChange={(e) => setPickMin(Number(e.target.value))}>
                {Array.from({ length: 60 }, (_, mi) => <option key={mi} value={mi}>{pad(mi)} 分</option>)}
              </select>
            </div>
          </div>
        )}

        <div className="dp-foot">
          <button
            type="button"
            className="dp-act"
            onClick={() => {
              const t = todayParts();
              if (withTime) {
                setViewY(t.y); setViewM(t.m);
                setPickD({ y: t.y, m: t.m, d: t.d });
                setPickH(t.hh); setPickMin(t.mm);
              } else {
                commit(formatDate(t.y, t.m, t.d));
              }
            }}
          >
            {withTime ? "此刻" : "今天"}
          </button>
          <div className="dp-foot-r">
            <button type="button" className="dp-act muted" onClick={() => setOpen(false)}>取消</button>
            {withTime && (
              <button
                type="button"
                className="dp-confirm"
                onClick={() => commit(`${formatDate(pickD.y, pickD.m, pickD.d)}T${pad(pickH)}:${pad(pickMin)}`)}
              >
                确定
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  ) : null;

  return (
    <>
      {name && <input type="hidden" name={name} value={current} />}
      <button
        id={id}
        type="button"
        className={`date-btn num${empty ? " empty" : ""}${className ? ` ${className}` : ""}`}
        onClick={openPicker}
        aria-label={ariaLabel}
      >
        <span>{display}</span>
        <svg className="date-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
          <path d="M16 2.5v4M8 2.5v4M3 9.5h18" />
        </svg>
      </button>
      {modal}
    </>
  );
}
