import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import UndoBar from "./_components/UndoBar";
import CommandPalette from "./_components/CommandPalette";
import "./globals.css";

export const metadata: Metadata = {
  title: "I · 电子版的自己",
  description: "AI 辅助的个人成长软件",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "I",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        {children}
        <UndoBar />
        <CommandPalette />
      </body>
    </html>
  );
}
