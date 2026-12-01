import { requireUser } from "@/lib/server/auth";
import { saveImage } from "@/lib/server/storage";
import { createCheckup, listCheckups, processCheckup } from "@/lib/server/repo/checkups";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ checkups: await listCheckups(me.userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const pages = (await req.formData()).getAll("pages").filter((v): v is File => v instanceof Blob);
    if (pages.length < 1 || pages.length > 6) throw new HttpError(400, "INVALID_INPUT");
    const paths: string[] = [];
    for (const p of pages) paths.push(await saveImage(me.userId, p));
    const id = await createCheckup(me.userId, paths);
    void processCheckup(me.userId, id, paths);
    return json({ id }, { status: 202 });
  } catch (e) {
    return errorResponse(e);
  }
}
