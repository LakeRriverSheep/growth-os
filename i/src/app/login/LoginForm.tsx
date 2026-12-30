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
    <form onSubmit={submit} className="space-y-3" noValidate>
      <label htmlFor="login-pw" className="sr-only">
        访问密码
      </label>
      <input
        id="login-pw"
        type="password"
        autoFocus
        autoComplete="current-password"
        placeholder="访问密码"
        aria-invalid={!!err}
        aria-describedby={err ? "login-err" : undefined}
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        className="h-12 w-full rounded-xl border border-white/[0.09] bg-[#1c1c1e] px-4 text-[15px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-[#0a84ff]"
      />
      {err && (
        <p id="login-err" role="alert" className="text-center text-[13px] text-red-400">
          {err}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || !pw}
        className="h-12 w-full rounded-xl bg-[#0a84ff] text-[15px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
      >
        {busy ? "进入中…" : "进入"}
      </button>
    </form>
  );
}
