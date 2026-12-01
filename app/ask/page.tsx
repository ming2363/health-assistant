import { pageUser } from "@/lib/server/auth";
import { AskClient } from "./AskClient";

export default async function AskPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await pageUser("/ask");
  return (
    <AskClient initialQ={(await searchParams).q ?? ""} />
  );
}
