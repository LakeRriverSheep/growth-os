"use client";

import { useState } from "react";

export default function LoginForm() {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !pw) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pw }),
      });
      if (r.ok) {
        const next = new URLSearchParams(window.location.search).get("next") || "/";
        window.location.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/");
        return;
      }
      const j = (await r.json().catch(() => null)) as { error?: string } | null;
      setErr(j?.error ?? "登录失败");
    } catch {
      setErr("网络错误，再试一次");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <input
        type="password"
        autoFocus
        autoComplete="current-password"
        placeholder="访问密码"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm outline-none transition-colors focus:border-zinc-600"
      />
      {err && <p className="text-center text-xs text-red-400">{err}</p>}
      <button
        type="submit"
        disabled={busy || !pw}
        className="w-full rounded-xl bg-zinc-100 px-4 py-3 text-sm font-semibold text-zinc-950 transition-opacity disabled:opacity-40"
      >
        {busy ? "…" : "进入"}
      </button>
    </form>
  );
}
