import { requireUser } from "@/lib/server/auth";
import { loadToday } from "@/lib/server/today";
import { formatMinutes } from "@/lib/calc/format";
import { errorResponse, json } from "@/lib/server/errors";

// 百宝箱首页「今日摘要」卡片协议
export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const t = await loadToday(me.userId);
    const items = t.hasProfile ? [
      { label: "还可以吃", value: Math.max(0, t.leftKcal), unit: "千卡" },
      ...(t.currentWeight ? [{ label: "体重", value: t.currentWeight.kg, unit: "公斤" }] : []),
      ...(t.sleep ? [{ label: "睡眠", value: formatMinutes(t.sleep.totalMin) }] : []),
      { label: "喝水", value: t.water.total, unit: "毫升", target: t.water.goal },
    ] : [];
    // 没有档案时卡片直接引导去建档，empty 是卡片里的空状态文案
    return json({ title: "今日健康", link: t.hasProfile ? "/health" : "/health/onboarding", items, ...(!t.hasProfile && { empty: "还没有健康档案" }) });
  } catch (e) {
    return errorResponse(e);
  }
}
