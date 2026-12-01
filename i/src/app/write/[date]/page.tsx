import { weekdayCn, monthDayCn } from "@/lib/date";
import PageHeader from "@/app/_components/PageHeader";
import EntryDayView from "./_components/EntryDayView";

export const dynamic = "force-dynamic";

export default async function EntryDayPage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  const { date } = await params;
  return (
    <div className="flex min-h-[100dvh] flex-col bg-zinc-950 text-zinc-100">
      <PageHeader title={`${monthDayCn(date)} ${weekdayCn(date)}`} sub="规划反思" backHref="/write" />
      <EntryDayView date={date} />
    </div>
  );
}
