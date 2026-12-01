import { requireUser } from "@/lib/server/auth";
import { aiAsr } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const file = (await req.formData()).get("file");
    if (!(file instanceof Blob) || file.size === 0 || file.size > 5 * 1024 * 1024) throw new HttpError(400, "INVALID_INPUT");
    return json({ text: await aiAsr(me.userId, file, (file as File).name || "voice.webm") });
  } catch (e) {
    return errorResponse(e);
  }
}
