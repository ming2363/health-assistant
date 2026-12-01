import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { deleteShare, updateShareScopes } from "@/lib/server/repo/shares";
import { errorResponse, HttpError } from "@/lib/server/errors";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ scopes: z.array(z.enum(["body", "meals", "sleep", "activity", "manual", "checkup"])).min(1) });

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    if (!(await updateShareScopes(me.userId, Number((await params).id), p.data.scopes))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    if (!(await deleteShare(me.userId, Number((await params).id)))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
