import { requireUser } from "@/lib/server/auth";
import { saveImage } from "@/lib/server/storage";
import { recognizeHealthImage } from "@/lib/server/import/health-image";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const images = (await req.formData()).getAll("image").filter((i) => i instanceof Blob);
    if (!images.length || images.length > 8) throw new HttpError(400, "INVALID_INPUT");
    // 长截图分段逐段保存，识别时按顺序附上，返回第一段路径
    const paths: string[] = [];
    for (const image of images) paths.push(await saveImage(me.userId, image));
    const imagePath = paths[0]!;
    try {
      return json({ imagePath, results: await recognizeHealthImage(me.userId, paths) });
    } catch (e) {
      if (e instanceof HttpError && (e.status === 422 || e.status === 429 || e.status === 502)) return json({ code: e.code, imagePath }, { status: e.status });
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
}
