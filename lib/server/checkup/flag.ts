// 程序复核异常标记：只处理「纯数值结果 + 可解析参考范围」，其余返回 null 保留模型判断
export function recheckFlag(value: string, ref: string): "high" | "low" | "" | null {
  const v = Number(value.trim());
  if (!Number.isFinite(v) || value.includes("/")) return null;
  const r = ref.replace(/\s/g, "").replace(/[～~—–]/g, "-");
  let m: RegExpExecArray | null;
  if ((m = /^<=?(-?\d+(?:\.\d+)?)$/.exec(r))) return v > Number(m[1]) ? "high" : "";
  if ((m = /^>=?(-?\d+(?:\.\d+)?)$/.exec(r))) return v < Number(m[1]) ? "low" : "";
  if ((m = /^(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$/.exec(r))) return v < Number(m[1]) ? "low" : v > Number(m[2]) ? "high" : "";
  return null;
}
