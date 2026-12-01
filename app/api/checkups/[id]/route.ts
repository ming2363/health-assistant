import { requireUser } from "@/lib/server/auth";
import { deleteCheckup, getCheckup, pagesOf, processCheckup } from "@/lib/server/repo/checkups";
import { database } from "@/lib/server/db";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    const c = await getCheckup(me.userId, Number((await params).id));
    if (!c) throw new HttpError(404, "NOT_FOUND");
    return json({ checkup: c });
  } catch (e) {
    return errorResponse(e);
  }
}

// 重试识别失败的报告
export async function POST(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    const c = await getCheckup(me.userId, id);
    if (!c || c.status !== "failed") throw new HttpError(404, "NOT_FOUND");
    await database().query("UPDATE checkups SET status = 'recognizing' WHERE id = ?", [id]);
    void processCheckup(me.userId, id, await pagesOf(me.userId, id));
    return json({ id }, { status: 202 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    if (!(await deleteCheckup(me.userId, Number((await params).id)))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
