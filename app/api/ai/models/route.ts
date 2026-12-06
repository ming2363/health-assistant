import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { aiModels } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Query = z.object({ purpose: z.enum(["vision", "text"]) });

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ models: await aiModels(p.data.purpose, me.userId) });
  } catch (e) {
    return errorResponse(e);
  }
}
