import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { lookupUser } from "@/lib/server/toolbox";
import { createShare, sharesIn, sharesOut } from "@/lib/server/repo/shares";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Scopes = z.array(z.enum(["body", "meals", "sleep", "activity", "manual", "checkup"])).min(1);
const Body = z.object({ username: z.string().trim().min(1).max(20), alias: z.string().trim().min(1).max(16), scopes: Scopes });

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ outgoing: await sharesOut(me.userId), incoming: await sharesIn(me.userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    if (p.data.username === me.username) throw new HttpError(400, "SELF");
    const viewer = await lookupUser(p.data.username);
    if (!viewer) throw new HttpError(404, "USER_NOT_FOUND");
    return json({ id: await createShare(me, viewer, p.data.alias, p.data.scopes) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
