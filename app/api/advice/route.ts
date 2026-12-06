import crypto from "node:crypto";
import { requireUser } from "@/lib/server/auth";
import { getProfile } from "@/lib/server/repo/profile";
import { getAdvice, saveAdvice } from "@/lib/server/repo/advice";
import { generateAdvice } from "@/lib/server/advice";
import { buildHealthSnapshot } from "@/lib/server/ask/tools";
import { today } from "@/lib/server/time";
import { errorResponse, json } from "@/lib/server/errors";

// 数据快照指纹：建议是否过期的唯一判据，任何指标变化都会触发重新生成
async function fingerprint(userId: number, date: string) {
  const snap = await buildHealthSnapshot(userId, date);
  return { snap, hash: crypto.createHash("sha256").update(JSON.stringify(snap)).digest("hex") };
}

async function regenerate(userId: number, date: string, snap: unknown, hash: string) {
  await saveAdvice(userId, date, await generateAdvice(userId, snap), hash);
  const a = (await getAdvice(userId, date))!;
  return { items: a.items, generatedAt: a.generatedAt };
}

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    if (!(await getProfile(me.userId))) return json({ items: [], generatedAt: null });
    const date = today();
    const cached = await getAdvice(me.userId, date);
    const { snap, hash } = await fingerprint(me.userId, date);
    if (cached && cached.dataHash === hash) return json({ items: cached.items, generatedAt: cached.generatedAt });
    try {
      return json(await regenerate(me.userId, date, snap, hash));
    } catch (e) {
      // AI 暂时不可用时退回旧建议，页面仍能显示内容和更新时间
      if (cached) return json({ items: cached.items, generatedAt: cached.generatedAt });
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const date = today();
    const { snap, hash } = await fingerprint(me.userId, date);
    return json(await regenerate(me.userId, date, snap, hash));
  } catch (e) {
    return errorResponse(e);
  }
}
