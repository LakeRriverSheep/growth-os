import Link from "next/link";

export default function NotFound() {
  return (
    <div className="ios-screen flex min-h-[100dvh] items-center justify-center px-6">
      <div className="w-full max-w-[420px] text-center">
        <p className="ios-eyebrow">404</p>
        <h1 className="ios-large-title mt-2">这里什么都没有</h1>
        <p className="ios-subtitle mt-3">换个入口继续吧</p>
        <Link
          href="/"
          className="mt-8 flex h-12 items-center justify-center rounded-xl bg-[#0a84ff] text-[15px] font-medium text-white transition-opacity hover:opacity-90"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
