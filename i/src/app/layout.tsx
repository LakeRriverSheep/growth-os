import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import UndoBar from "./_components/UndoBar";
import BottomNav from "./_components/BottomNav";
import AppSidebar from "./_components/AppSidebar";
import "./globals.css";

export const metadata: Metadata = {
  title: "I · 电子版的自己",
  description: "个人成长记录工具",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "I",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  // iOS 主屏独立 App 模式：让 env(safe-area-inset-*) 生效（/planner 等底部浮条据此避让 Home 条）
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full">
      <div className="flex min-h-dvh">
        <AppSidebar />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
      <UndoBar />
      <BottomNav />
      </body>
    </html>
  );
}
