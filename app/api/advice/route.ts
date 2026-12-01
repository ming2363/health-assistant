import { requireUser } from "@/lib/server/auth";
import { getProfile } from "@/lib/server/repo/profile";
import { getAdvice, saveAdvice } from "@/lib/server/repo/advice";
import { generateAdvice } from "@/lib/server/advice";
import { today } from "@/lib/server/time";
import { errorResponse, json } from "@/lib/server/errors";

async function fresh(userId: number) {
  const date = today();
  await saveAdvice(userId, date, await generateAdvice(userId, date));
  return getAdvice(userId, date);
}

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    if (!(await getProfile(me.userId))) return json({ items: [], generatedAt: null });
    return json((await getAdvice(me.userId, today())) ?? (await fresh(me.userId)));
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    return json(await fresh(me.userId));
  } catch (e) {
    return errorResponse(e);
  }
}
