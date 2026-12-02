import { todayYmd, mondayOf } from "@/lib/date";
import EntryWeekView from "./_components/EntryWeekView";

export const metadata = { title: "规划反思 · I" };
export const dynamic = "force-dynamic";

export default function WritePage() {
  return <EntryWeekView today={todayYmd()} initialMonday={mondayOf(todayYmd())} />;
}
