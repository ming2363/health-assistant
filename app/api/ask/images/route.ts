import { requireUser } from "@/lib/server/auth";
import { saveImage } from "@/lib/server/storage";
import { errorResponse, HttpError, json } from "@/lib/server/errors";
import { MAX_ASK_IMAGES } from "@/lib/ask-limits";

// 问答附图上传：只保存，识别在提问时随流式回答一起做
export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const images = (await req.formData()).getAll("image").filter((i) => i instanceof Blob);
    if (!images.length || images.length > MAX_ASK_IMAGES) throw new HttpError(400, "INVALID_INPUT");
    const paths: string[] = [];
    for (const image of images) paths.push(await saveImage(me.userId, image));
    return json({ paths });
  } catch (e) {
    return errorResponse(e);
  }
}
