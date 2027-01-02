import Link from "next/link";
import { addDays, weekdayCn, monthDayCn } from "@/lib/date";
import PageHeader from "@/app/_components/PageHeader";
import EntryDayView from "./_components/EntryDayView";

export const dynamic = "force-dynamic";

export default async function EntryDayPage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  const { date } = await params;
  const dayBtn =
    "flex h-11 w-11 items-center justify-center rounded-xl text-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100";
  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-zinc-100">
      <PageHeader
        title={`${monthDayCn(date)} ${weekdayCn(date)}`}
        sub="规划反思"
        backHref="/write"
        right={
          <>
            <Link href={`/write/${addDays(date, -1)}`} aria-label="前一天" className={dayBtn}>
              ‹
            </Link>
            <Link href={`/write/${addDays(date, 1)}`} aria-label="后一天" className={dayBtn}>
              ›
            </Link>
          </>
        }
      />
      <EntryDayView date={date} />
    </div>
  );
}
