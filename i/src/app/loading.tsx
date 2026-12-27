export default function Loading() {
  return (
    <div className="ios-screen min-h-[100dvh]">
      <div className="ios-page" role="status" aria-label="页面加载中">
        <div className="h-3 w-28 animate-pulse rounded-full bg-white/[0.08]" />
        <div className="mt-4 h-9 w-20 animate-pulse rounded-xl bg-white/[0.08]" />
        <div className="mt-3 h-4 w-40 animate-pulse rounded-full bg-white/[0.05]" />
        <div className="mt-10 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[72px] animate-pulse rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
        <span className="sr-only">加载中</span>
      </div>
    </div>
  );
}
