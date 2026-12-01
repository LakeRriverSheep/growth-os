"use client";
import { useCallback, useEffect, useState } from "react";

// 全屏大图查看器（lightbox）：点缩略图弹出，按图片原始比例自适应展示，
// 竖图竖着、横图横着，撑满屏幕但不溢出；支持左右切换、点击遮罩/Esc 关闭。

export default function ImageViewer({
  images,
  index,
  onClose,
}: {
  images: string[];
  index: number;
  onClose: () => void;
}) {
  const [cur, setCur] = useState(index);

  const prev = useCallback(
    () => setCur((c) => (c - 1 + images.length) % images.length),
    [images.length],
  );
  const next = useCallback(() => setCur((c) => (c + 1) % images.length), [images.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") prev();
      if (e.key === "ArrowRight") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, prev, next]);

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-black/90"
      onClick={onClose}
    >
      {/* 顶栏：计数 + 关闭 */}
      <div
        className="flex shrink-0 items-center justify-between px-5 py-4"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-sm text-zinc-400">
          {cur + 1} / {images.length}
        </span>
        <button
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-800/80 text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
          title="关闭"
        >
          ✕
        </button>
      </div>

      {/* 图片区：按原始比例自适应，不裁切 */}
      <div
        className="flex min-h-0 flex-1 items-center justify-center px-4 pb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={images[cur]}
          alt=""
          className="max-h-full max-w-full select-none object-contain"
          draggable={false}
        />
      </div>

      {/* 左右切换 */}
      {images.length > 1 && (
        <>
          <button
            onClick={(e) => {
              e.stopPropagation();
              prev();
            }}
            className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-zinc-800/60 text-xl text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
            title="上一张"
          >
            ‹
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              next();
            }}
            className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-zinc-800/60 text-xl text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
            title="下一张"
          >
            ›
          </button>
        </>
      )}
    </div>
  );
}
