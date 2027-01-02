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
          className="glass-pill glass-pill--primary mt-8 h-12 w-full"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
