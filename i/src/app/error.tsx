"use client";

import Link from "next/link";
import { useEffect } from "react";

// 路由级错误边界：给出明确反馈与可恢复动作，不暴露堆栈
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("页面错误", error);
  }, [error]);

  return (
    <div className="ios-screen flex min-h-[100dvh] items-center justify-center px-6">
      <div className="w-full max-w-[420px] text-center">
        <p className="ios-eyebrow">出了点问题</p>
        <h1 className="ios-large-title mt-2">没能加载这页</h1>
        <p className="ios-subtitle mt-3">
          你的数据没有受影响，重试或返回首页即可
        </p>
        <div className="mt-8 flex flex-col gap-3">
          <button
            type="button"
            onClick={reset}
            className="glass-pill glass-pill--primary h-12 w-full"
          >
            重试
          </button>
          <Link
            href="/"
            className="glass-pill h-12 w-full"
          >
            返回首页
          </Link>
        </div>
      </div>
    </div>
  );
}
