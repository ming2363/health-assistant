import { requireUser } from "@/lib/server/auth";
import { readImage } from "@/lib/server/storage";
import { errorResponse, HttpError } from "@/lib/server/errors";

export async function GET(req: Request, { params }: { params: Promise<{ p: string[] }> }) {
  try {
    const me = await requireUser(req);
    const img = await readImage(me.userId, (await params).p.join("/"));
    if (!img) throw new HttpError(404, "NOT_FOUND");
    return new Response(new Uint8Array(img.data), { headers: { "content-type": img.type, "cache-control": "private, max-age=31536000, immutable" } });
  } catch (e) {
    return errorResponse(e);
  }
}
