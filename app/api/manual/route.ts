import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { addManual, manualBetween } from "@/lib/server/repo/manual";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bp"), measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), v1: z.number().min(60).max(260), v2: z.number().min(30).max(180) }),
  z.object({ type: z.literal("glucose"), measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), v1: z.number().min(1).max(35), context: z.enum(["空腹", "餐后 2 小时", "随机"]) }),
  z.object({ type: z.literal("waist"), measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), v1: z.number().min(40).max(200) }),
]);

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const sp = new URL(req.url).searchParams;
    const from = Day.safeParse(sp.get("from")), to = Day.safeParse(sp.get("to"));
    if (!from.success || !to.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ rows: await manualBetween(me.userId, from.data, to.data) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    const d = p.data;
    return json({ id: await addManual(me.userId, { type: d.type, measuredAt: `${d.measuredAt}:00`, v1: d.v1, v2: d.type === "bp" ? d.v2 : null, context: d.type === "glucose" ? d.context : null }) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
