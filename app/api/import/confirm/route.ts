import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { ImportResult, saveImport } from "@/lib/server/import/health-image";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Body = z.object({ items: z.array(z.intersection(ImportResult, z.object({ imagePath: z.string().min(1) }))).min(1).max(20) });

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    for (const item of p.data.items) {
      if (!item.imagePath.startsWith(`${me.userId}/`)) throw new HttpError(400, "INVALID_INPUT");
      await saveImport(me.userId, item);
    }
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
