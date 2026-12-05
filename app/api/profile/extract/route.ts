import { requireUser } from "@/lib/server/auth";
import { extractProfileFromInput } from "@/lib/server/profile-extract";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const MAX_IMAGES = 3;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const ct = req.headers.get("content-type") ?? "";
    let text = "";
    const images: Array<{ mime: string; base64: string }> = [];

    if (ct.includes("multipart/form-data")) {
      const fd = await req.formData();
      text = String(fd.get("text") ?? "").trim().slice(0, 4000);
      const files = fd.getAll("image").filter((x): x is File => x instanceof File && x.size > 0);
      if (files.length > MAX_IMAGES) throw new HttpError(400, "TOO_MANY_IMAGES");
      for (const f of files) {
        if (f.size > MAX_BYTES) throw new HttpError(400, "IMAGE_TOO_LARGE");
        const mime = ALLOWED_MIME.has(f.type) ? f.type : "image/jpeg";
        const base64 = Buffer.from(await f.arrayBuffer()).toString("base64");
        images.push({ mime, base64 });
      }
    } else {
      const body = (await req.json().catch(() => ({}))) as { text?: unknown };
      text = typeof body.text === "string" ? body.text.trim().slice(0, 4000) : "";
    }

    if (!text && !images.length) throw new HttpError(400, "EMPTY_INPUT");
    const out = await extractProfileFromInput(me.userId, { text, images });
    return json(out);
  } catch (e) {
    return errorResponse(e);
  }
}
