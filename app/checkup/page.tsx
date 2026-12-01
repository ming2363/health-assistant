import { pageUser } from "@/lib/server/auth";
import { Shell } from "@/components/Shell";
import { CheckupClient } from "./CheckupClient";

export default async function CheckupPage() {
  await pageUser("/checkup");
  return (
    <Shell active="data" title="体检报告" back={{ href: "/data", label: "数据" }} actions={<label className="btn btn-fill btn-sm" htmlFor="ck-file">上传报告</label>}>
      <CheckupClient />
    </Shell>
  );
}
