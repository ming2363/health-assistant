import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { buildSheets, toCsv, toXlsx, type ExportType } from "@/lib/server/export";
import { addDays, today } from "@/lib/server/time";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Q = z.object({
  types: z.string().transform((s) => s.split(",")).pipe(z.array(z.enum(["body", "meals", "sleep", "activity", "manual", "checkup"])).min(1)),
  range: z.enum(["30", "90", "all"]).default("30"),
  format: z.enum(["xlsx", "csv"]).default("xlsx"),
});

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const q = Q.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!q.success) throw new HttpError(400, "INVALID_INPUT");
    const to = today();
    const from = q.data.range === "all" ? "2000-01-01" : today(addDays(new Date(), -(Number(q.data.range) - 1)));
    const sheets = await buildSheets(me.userId, q.data.types as ExportType[], from, to);
    const name = `健康数据_${to.replaceAll("-", "")}.${q.data.format}`;
    const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
    if (q.data.format === "csv") return new Response(toCsv(sheets), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": disposition } });
    return new Response(new Uint8Array(await toXlsx(sheets)), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": disposition } });
  } catch (e) {
    return errorResponse(e);
  }
}
