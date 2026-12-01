import { pageUser } from "@/lib/server/auth";
import { ImportClient } from "./ImportClient";

export default async function ImportPage() {
  await pageUser("/import");
  return <ImportClient />;
}
