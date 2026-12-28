"use client";

import Script from "next/script";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import QrCode from "@/components/QrCode";
import Logo from "@/components/Logo";
import { readNavApp, saveNavApp, subscribeNavApp, type NavApp } from "@/lib/client/navAppStorage";
import {
  decodeNavDay,
  isPastDay,
  kakaoNaviStartArgs,
  NAVER_MAP_APP_STORE_URL,
  navDayTitle,
  naverAndroidIntentUrl,
  naverNavigationUrl,
  nextStopIndex,
  phonePlatform,
  type NavStop,
} from "@/lib/core/navLink";

// 카카오 JavaScript SDK (카카오내비 열기). 무결성 값은 2026-12-06에 받은 파일에서 계산했다 (문서 화면에서 값을 읽지 못해서)
const KAKAO_SDK_SRC = "https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js";
const KAKAO_SDK_INTEGRITY = "sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj";

type KakaoSdk = {
  init: (key: string) => void;
  isInitialized: () => boolean;
  Navi: { start: (args: ReturnType<typeof kakaoNaviStartArgs>) => void };
};
declare global {
  interface Window {
    Kakao?: KakaoSdk;
  }
}

const APPS: { id: NavApp; label: string }[] = [
  { id: "kakao", label: "카카오내비" },
  { id: "naver", label: "네이버 지도" },
];

const subscribeHash = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};
const noSubscribe = () => () => {};
const pad = (n: number) => String(n).padStart(2, "0");
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const stopLabel = (s: NavStop) => s.name || `${s.order}번`;

// Design Ref: §3.4 휴대폰 목록 화면 — 링크(# 뒤)의 하루 동선을 순번대로 보이고, 필지마다 카카오내비 · 네이버 지도를 연다
export default function NavList() {
  // 서버와 첫 그림에서는 null: # 뒤는 브라우저에만 있다
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => null);
  const platform = useSyncExternalStore(noSubscribe, () => phonePlatform(navigator.userAgent, navigator.maxTouchPoints), () => undefined);
  const app = useSyncExternalStore(subscribeNavApp, readNavApp, (): NavApp => "kakao");
  const today = useSyncExternalStore(noSubscribe, todayLocal, () => "");
  const decoded = useMemo(() => (hash === null ? null : decodeNavDay(hash)), [hash]);
  // 보낸 필지(보낸 차례대로의 번호)는 화면 상태에만 둔다. 다른 링크로 바뀌면 잊는다
  const [sent, setSent] = useState<{ hash: string; indices: number[] } | null>(null);
  const [kakaoReady, setKakaoReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [naverTried, setNaverTried] = useState(false);
  const jsKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

  const kakaoScript = (
    <Script
      src={KAKAO_SDK_SRC}
      integrity={KAKAO_SDK_INTEGRITY}
      crossOrigin="anonymous"
      onReady={() => {
        if (!window.Kakao || !jsKey) return;
        if (!window.Kakao.isInitialized()) window.Kakao.init(jsKey);
        setKakaoReady(true);
      }}
    />
  );

  if (decoded === null) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-4 text-sm text-[var(--muted)]">
        {kakaoScript}
        동선을 읽는 중…
      </main>
    );
  }

  if (!decoded.ok) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-4">
        <p data-testid="go-error" role="alert" className="max-w-sm rounded-lg border border-[var(--line-strong)] bg-white p-4 text-sm leading-6">
          동선을 읽지 못했어요. PC에서 QR을 다시 찍어 주세요.
        </p>
      </main>
    );
  }

  const day = decoded.day;
  // 실제로 누른 필지만 '보냄'. 다음은 마지막으로 보낸 필지의 다음이다(건너뛴 필지로 돌아가지 않는다, DESIGN 3.4)
  const sentIndices = sent && sent.hash === hash ? sent.indices : [];
  const lastSent = sentIndices.at(-1) ?? null;
  const next = nextStopIndex(lastSent, day.stops.length);
  const phone = platform === "ios" || platform === "android";
  const nameless = day.stops.every((s) => !s.name);
  const appName = APPS.find((a) => a.id === app)?.label ?? "";
  const markSent = (i: number) => {
    setSent({ hash: hash ?? "", indices: [...sentIndices.filter((j) => j !== i), i] });
    setNotice("");
  };
  const startKakao = (stop: NavStop, i: number) => {
    if (!window.Kakao || !kakaoReady) {
      setNotice(jsKey ? "카카오내비를 여는 도구를 받는 중이에요. 잠시 뒤 다시 눌러 주세요." : "카카오내비를 열 수 없어요(지도 표시용 키가 설정되지 않음).");
      return;
    }
    try {
      window.Kakao.Navi.start(kakaoNaviStartArgs(stop));
      markSent(i);
    } catch {
      setNotice("카카오내비를 열지 못했어요. 잠시 뒤 다시 눌러 주세요.");
    }
  };
  const naverHref = (stop: NavStop) => {
    const appname = window.location.origin;
    return platform === "android" ? naverAndroidIntentUrl(stop, appname) : naverNavigationUrl(stop, appname);
  };

  /** 길안내 단추: 네이버 지도는 앱 주소로 가는 링크, 카카오내비는 SDK를 부르는 단추 */
  const naviButton = (stop: NavStop, i: number, className: string, children: ReactNode, testId: string) =>
    app === "naver" ? (
      <a
        data-testid={testId}
        href={naverHref(stop)}
        onClick={() => {
          markSent(i);
          if (platform === "ios") setNaverTried(true);
        }}
        className={className}
        aria-label={`${stop.order}번 ${stop.name} 네이버 지도로 길안내`}
      >
        {children}
      </a>
    ) : (
      <button data-testid={testId} type="button" onClick={() => startKakao(stop, i)} className={className} aria-label={`${stop.order}번 ${stop.name} 카카오내비로 길안내`}>
        {children}
      </button>
    );

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col bg-[var(--bg)]">
      {kakaoScript}
      <div className="flex h-11 items-center justify-between border-b border-[var(--line)] bg-white px-4 text-sm">
        <strong className="flex items-center gap-2">
          <Logo size={22} />
          실태조사 길잡이
        </strong>
        <span className="text-[var(--muted)]">내비 목록</span>
      </div>

      <section className="flex flex-col gap-3 border-b border-[var(--line)] bg-white p-4">
        <div>
          <h1 data-testid="go-title" className="text-xl font-bold leading-8">
            {navDayTitle(day)}
          </h1>
          <p className="text-sm text-[var(--muted)]">
            자차 · {day.stops.length}곳{day.prefix ? ` · 주소 앞부분: ${day.prefix}` : ""}
          </p>
        </div>

        {today && isPastDay(day.date, today) && (
          <p data-testid="go-past" role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {Number(day.date.slice(5, 7))}월 {Number(day.date.slice(8, 10))}일 동선이에요. 오늘 동선인지 확인해 주세요.
          </p>
        )}

        {platform === null && (
          <div data-testid="go-pc" className="flex items-center gap-3 rounded-md border border-[var(--line-strong)] p-3 text-sm leading-6">
            <QrCode text={window.location.href} size="120px" label="이 목록을 휴대폰으로 여는 QR" />
            <p>
              <strong>휴대폰에서 열어 주세요.</strong> 내비 앱은 휴대폰에서만 열려요. 휴대폰 카메라로 QR을 찍으면 이 목록이 열려요.
            </p>
          </div>
        )}

        {phone && (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-bold text-gray-700">내비 앱</legend>
            <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-[var(--ink)]">
              {APPS.map((a, i) => (
                <button
                  key={a.id}
                  data-testid={`go-app-${a.id}`}
                  type="button"
                  aria-pressed={app === a.id}
                  onClick={() => {
                    saveNavApp(a.id);
                    setNotice("");
                    setNaverTried(false);
                  }}
                  className={`min-h-11 text-sm ${i > 0 ? "border-l border-[var(--ink)]" : ""} ${app === a.id ? "bg-[var(--ink)] font-bold text-white" : "bg-white"}`}
                >
                  {a.label}
                </button>
              ))}
            </div>
            <span className="text-xs text-[var(--muted)]">고른 앱은 이 휴대폰에 기억해요</span>
            {app === "naver" && (
              <span data-testid="go-naver-note" className="text-xs leading-5 text-[var(--muted)]">
                네이버 지도는 경로를 보여 준 뒤 [안내 시작]을 누르면 안내해요
              </span>
            )}
          </fieldset>
        )}

        <p className="rounded-md bg-[var(--bg)] px-3 py-2 text-xs leading-5 text-gray-700">
          출발은 휴대폰의 지금 위치예요. <strong className="text-orange-800">P</strong> 표시 필지는 필지 대신 <strong>차 세우는 곳</strong>으로 안내해요.
          {nameless && " 주소는 종이 순서표의 같은 번호에서 보세요."}
          {" "}
          <a href="/guide#field-navi" target="_blank" rel="noopener" data-testid="go-guide" className="font-bold underline">
            내비 사용법 ↗<span className="sr-only"> (새 탭)</span>
          </a>
        </p>

        {notice && (
          <p role="alert" className="text-sm text-red-700">
            {notice}
          </p>
        )}
        {naverTried && app === "naver" && (
          <p data-testid="go-store" className="text-sm">
            네이버 지도가 열리지 않았나요?{" "}
            <a href={NAVER_MAP_APP_STORE_URL} className="font-bold underline">
              앱 설치하기
            </a>
          </p>
        )}
      </section>

      <ol className="flex flex-col gap-1.5 p-3">
        {day.stops.map((s, i) => {
          const isSent = sentIndices.includes(i);
          const isNext = i === next;
          return (
            <li
              key={s.order}
              data-testid="go-row"
              className={`flex items-center gap-2.5 rounded-lg bg-white px-2.5 py-2 ${isNext ? "border-2 border-[var(--day-1)]" : "border border-[var(--line)]"}`}
            >
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${isSent ? "bg-[var(--line)] text-[var(--muted)]" : "bg-[var(--day-1)] text-white"}`}>{s.order}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={`text-[15px] font-medium leading-5 ${isSent ? "text-[var(--muted)]" : ""}`}>{stopLabel(s)}</span>
                {s.walk && (
                  <span className="text-xs leading-5 text-orange-800">
                    <strong className="mr-1 rounded-sm border border-orange-700 px-1">P</strong>
                    {s.park ? `차 세우는 곳${s.walkMeters !== undefined && s.rise === undefined ? ` · 걸어서 약 ${s.walkMeters}m` : ""}` : "차 세우는 곳을 못 찾았어요"}
                  </span>
                )}
                {s.rise !== undefined && (
                  <span data-testid="go-climb" className="mt-0.5 self-start rounded-md border border-orange-700 bg-orange-50 px-1.5 text-xs font-bold leading-5 text-orange-900">
                    ▲ 오르막 {s.rise}m{s.walkMeters !== undefined && ` · 걸어서 약 ${s.walkMeters}m`}
                  </span>
                )}
                {isSent && <span className="text-xs leading-5 text-[var(--muted)]">보냄 ✓</span>}
              </span>
              {phone && naviButton(s, i, `btn min-h-11 min-w-11 shrink-0 ${isNext ? "btn-primary" : ""}`, "길안내", "go-navi")}
            </li>
          );
        })}
      </ol>

      {phone && (
        <div className="sticky bottom-0 mt-auto border-t border-[var(--line-strong)] bg-white px-4 pt-3 pb-5">
          {next === null ? (
            <p data-testid="go-next-done" className="py-3 text-center text-sm font-bold">
              마지막 필지까지 보냈어요
            </p>
          ) : (
            naviButton(
              day.stops[next],
              next,
              "btn btn-primary min-h-14 w-full flex-col gap-0",
              <>
                <span className="text-[17px] font-bold leading-6">다음: {next + 1}번 길안내</span>
                <span className="text-xs leading-4 text-gray-300">
                  {stopLabel(day.stops[next])} · {appName}로
                </span>
              </>,
              "go-next",
            )
          )}
        </div>
      )}
    </main>
  );
}
