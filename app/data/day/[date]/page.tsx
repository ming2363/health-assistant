import { pageUser } from "@/lib/server/auth";
import { DayClient } from "./DayClient";

export default async function DayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  await pageUser(`/data/day/${date}`);
  return <DayClient date={date} />;
}
