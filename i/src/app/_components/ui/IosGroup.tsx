import Link from "next/link";

export type IosTone = "blue" | "teal" | "orange" | "purple" | "pink" | "green";

export type IosItem = {
  href: string;
  icon: string;
  tone: IosTone;
  title: string;
  desc: string;
};

// Apple HIG · Inset Grouped List：一组板块入口，行高 ≥56px 满足 44pt 触控目标
export default function IosGroup({
  label,
  items,
}: {
  label: string;
  items: IosItem[];
}) {
  return (
    <section className="ios-section">
      <p className="ios-section-label">{label}</p>
      <div className="ios-group">
        {items.map((it) => (
          <Link key={it.title} href={it.href} className="ios-row">
            <span className={`ios-icon ios-icon-${it.tone}`} aria-hidden="true">
              {it.icon}
            </span>
            <span className="ios-row-body">
              <span className="ios-row-title">{it.title}</span>
              <span className="ios-row-sub">{it.desc}</span>
            </span>
            <span className="ios-chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
