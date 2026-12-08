import { requireUser } from "@/lib/server/auth";
import { saveFile } from "@/lib/server/storage";
import { errorResponse, HttpError, json } from "@/lib/server/errors";
import { MAX_ASK_FILES } from "@/lib/ask-limits";

// 问答附件上传：只保存，文本提取在提问时随流式回答一起做
export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const files = (await req.formData()).getAll("file").filter((f): f is File => f instanceof File);
    if (!files.length || files.length > MAX_ASK_FILES) throw new HttpError(400, "INVALID_INPUT");
    const out: Array<{ p: string; name: string }> = [];
    for (const f of files) {
      const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
      out.push({ p: await saveFile(me.userId, f, ext), name: f.name.slice(0, 200) });
    }
    return json({ files: out });
  } catch (e) {
    return errorResponse(e);
  }
}
