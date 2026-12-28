"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import { loginReturnPath } from "@/lib/core/loginReturn";

// Design Ref: §7.2 입장 화면 — 어두운 바탕 가운데에 접속 코드만 받는 작은 창
export default function LoginPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (res.ok) {
        // 휴대폰 목록 링크로 왔으면 그 동선(# 뒤)과 함께 돌아간다
        const next = loginReturnPath(window.location.search);
        router.replace(next === "/go" ? `/go${window.location.hash}` : "/");
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => null);
      setMessage(data?.error?.message ?? "입장하지 못했어요. 다시 시도해 주세요.");
    } catch {
      setMessage("서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-gray-500 p-4">
      <form onSubmit={submit} aria-labelledby="login-title" className="w-full max-w-sm space-y-3 rounded-xl bg-white p-6 shadow-2xl">
        <div className="flex items-center gap-2.5">
          <Logo size={32} />
          <h1 id="login-title" className="text-lg font-bold">실태조사 길잡이</h1>
        </div>
        <p data-testid="login-intro" className="text-xs leading-5 text-muted">
          엑셀 필지 목록으로 짧게 다닐 수 있는 방문 순서를 추천해 주는 도구예요.{" "}
          <a href="/guide" target="_blank" rel="noopener" data-testid="login-guide" className="font-bold underline">
            사용법 ↗<span className="sr-only"> (새 탭)</span>
          </a>
        </p>
        <label className="block text-sm" htmlFor="access-code">
          접속 코드
        </label>
        <input
          id="access-code"
          data-testid="access-code"
          type="password"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoFocus
          autoComplete="off"
          className="field"
        />
        {message && (
          <p role="alert" className="text-sm text-red-700">
            {message}
          </p>
        )}
        <button type="submit" data-testid="login-submit" disabled={busy || code.length === 0} className="btn btn-primary btn-main">
          {busy ? "확인 중…" : "입장하기"}
        </button>
      </form>
    </main>
  );
}
