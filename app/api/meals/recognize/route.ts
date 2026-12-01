import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { saveImage } from "@/lib/server/storage";
import { runRecognition, type RecognizeEvent } from "@/lib/server/recognize/pipeline";
import { startRecognition } from "@/lib/server/recognize/bus";
import { eventResponse } from "@/lib/server/recognize/stream";
import { createMealDraft, getMeal, markMeal } from "@/lib/server/repo/meals";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Fields = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]),
  text: z.string().trim().max(500).optional(),
  mealId: z.coerce.number().int().positive().optional(),
  model: z.string().trim().min(1).max(128).optional(),
});

// 识别已结束（或服务重启）时从日志拼出事件
export function replayOf(meal: NonNullable<Awaited<ReturnType<typeof getMeal>>>): RecognizeEvent[] {
  const log = meal.recognizeLog as any;
  if (meal.status === "failed" || !log) return [{ type: "done", status: "failed", failReason: meal.failReason === "BUDGET" ? "BUDGET" : "UNAVAILABLE" }];
  return [{ type: "items", items: log.items }, { type: "matches", refs: log.refs ?? [] }, { type: "done", status: "pending_confirm" }];
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const form = await req.formData();
    const photos = form.getAll("photos").filter((p): p is File => p instanceof File && p.size > 0).slice(0, 3);
    const f = Fields.safeParse({ date: form.get("date"), mealType: form.get("mealType"), text: form.get("text") || undefined, mealId: form.get("mealId") || undefined, model: form.get("model") || undefined });
    if (!f.success) throw new HttpError(400, "INVALID_INPUT");
    let mealId: number;
    let paths: string[];
    let text: string | null;
    if (f.data.mealId) {
      const m = await getMeal(me.userId, f.data.mealId);
      if (!m || m.status === "saved") throw new HttpError(404, "NOT_FOUND");
      mealId = m.id; text = m.text;
      paths = [m.photoPath, ...m.morePhotos].filter((p): p is string => !!p);
      await markMeal(me.userId, mealId, "recognizing");
    } else {
      if (!photos.length && !f.data.text) throw new HttpError(400, "INVALID_INPUT");
      const saved: string[] = [];
      for (const p of photos) saved.push(await saveImage(me.userId, p));
      paths = saved;
      text = f.data.text || null;
      mealId = await createMealDraft(me.userId, { date: f.data.date, mealType: f.data.mealType, photoPath: saved[0] ?? null, morePhotos: saved.slice(1), text });
    }
    // 识别在后台跑，响应只负责把事件流写出去；客户端断开不影响识别
    startRecognition(mealId, (emit) => runRecognition(me.userId, mealId, { photos: paths, text, model: f.data.model }, emit));
    return eventResponse(mealId, () => [] as RecognizeEvent[], { "x-meal-id": String(mealId) });
  } catch (e) {
    return errorResponse(e);
  }
}
