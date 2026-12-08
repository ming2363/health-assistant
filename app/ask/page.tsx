import { pageUser } from "@/lib/server/auth";
import { MAX_ASK_IMAGES } from "@/lib/ask-limits";
import { AskClient } from "./AskClient";

export default async function AskPage({ searchParams }: { searchParams: Promise<{ q?: string; imgs?: string }> }) {
  await pageUser("/ask");
  const sp = await searchParams;
  const imgs = (sp.imgs ?? "").split(",").filter(Boolean).slice(0, MAX_ASK_IMAGES);
  return <AskClient initialQ={sp.q ?? ""} initialImgs={imgs} />;
}
