import { pageUser } from "@/lib/server/auth";
import { DataClient } from "./DataClient";

export default async function DataPage() {
  await pageUser("/data");
  return <DataClient />;
}
