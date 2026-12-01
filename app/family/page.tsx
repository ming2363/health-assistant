import { pageUser } from "@/lib/server/auth";
import { FamilyClient } from "./FamilyClient";

export default async function FamilyPage() {
  await pageUser("/family");
  return <FamilyClient />;
}
