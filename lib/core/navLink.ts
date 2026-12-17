// Design Ref: §3.4 내비 앱으로 보내기 — 하루 자차 동선을 링크(# 뒤)에 담고 풀기, 앱별 길안내 만들기 (순수 계산)
//
// 링크 모양: https://(사이트)/go#v1.(날짜).(일차).(날 수).(주소 앞부분).(필지)…
// - 쓰는 글자는 영문 · 숫자 · '-' · '_' · '.'뿐이다. QR · 메신저의 자동 링크가 중간에서 끊지 않게.
// - 필지 하나 = 짧은 주소 . 위도 . 경도 . 걷기. 주소는 base64url(UTF-8), 좌표는 1e-5도 단위 정수를 앞 필지와의 차이로 36진수.
// - 걷기: 비어 있으면 차로 가는 필지, 'w'면 걸어 들어가지만 차 세우는 곳을 모름, '(위도차)_(경도차)[_(m)[_(오른 높이)]]'면 차 세우는 곳(필지와의 차이).
//   오른 높이는 차 세우는 곳 → 필지를 걸어 10m 이상 오를 때만 담는다(그때 거리를 모르면 거리 칸은 빈다). 없는 옛 링크도 그대로 읽는다.
// - 출발지는 담지 않는다(집일 수 있다). `#` 뒤라 서버로 가지 않는다(5장).
// - A4 종이 QR은 주소를 비워서 담는다(withoutNames). 주소까지 담으면 QR이 너무 촘촘해진다(플랜 11-3).

import { commonPrefix, PRINT_QR_MM } from "./printLayout";
import { moduleMm, qrPath } from "./qr";
import type { RoutePlan } from "./route";
import { CLIMB_MIN_M, legClimbs, type Heights } from "./terrain";
import type { Coord, Parcel, RouteSettings } from "./types";

export const NAV_LINK_VERSION = "v1";
const SCALE = 1e5;
/** 링크 하나에 담는 필지 수의 상한 (동선 상한과 같다) */
const MAX_STOPS = 30;
/** 종이 QR의 한 칸이 이보다 작아지면 휴대폰 카메라로 읽기 어렵다(mm, DESIGN 3.4) */
const PAPER_MODULE_MM = 0.3;

export type NavStop = {
  /** 방문 번호 (그날 1부터) */
  order: number;
  /** 짧은 주소 (모든 주소에 같은 앞부분을 뺀 것). 종이 QR로 온 링크면 빈 글자 */
  name: string;
  /** 필지 좌표 */
  coord: Coord;
  /** 도로 끝에서 걸어 들어가야 하는 필지 */
  walk: boolean;
  /** 차 세우는 곳 (걸어 들어가는 필지이고 위치를 알 때만) */
  park?: Coord;
  /** 차 세우는 곳에서 필지까지 걷는 거리(m). 차 세우는 곳을 알고 거리를 알 때만 */
  walkMeters?: number;
  /** 차 세우는 곳에서 필지까지 걸어 오르는 높이(m). 10m 이상일 때만 */
  rise?: number;
};

export type NavDay = {
  /** 조사 날짜 YYYY-MM-DD */
  date: string;
  /** 몇째 날인지(1부터)와 모두 며칠인지. 나누지 않은 동선은 1 / 1 */
  day: number;
  dayCount: number;
  /** 모든 주소에 같은 앞부분(시 · 도 · 구 · 군). 없으면 빈 글자 */
  prefix: string;
  stops: NavStop[];
};

/** 하루 계획 → 링크에 담을 내용. day는 나눈 동선일 때 { index(0부터), count }, heights를 주면 걸어 오르는 높이도 담는다 */
export function navDayFromPlan(
  settings: RouteSettings,
  plan: RoutePlan,
  parcels: readonly Parcel[],
  day: { index: number; count: number } | null,
  heights: Heights = new Map(),
): NavDay {
  const climbs = legClimbs(settings, plan, parcels, heights);
  const byId = new Map(parcels.map((p) => [p.id, p]));
  const addresses = plan.orderIds.map((id) => byId.get(id)?.address ?? "");
  const prefix = commonPrefix(addresses);
  const stops = plan.orderIds.map((id, i): NavStop => {
    const coord = byId.get(id)?.coord;
    if (!coord) throw new Error(`동선의 필지에 좌표가 없어요: ${id}`);
    const leg = plan.legs[i];
    const walk = !!leg?.roadEndWalk;
    const park = walk ? leg?.roadEndCoord : undefined;
    const climb = climbs[i];
    const rise = park && climb?.walked && climb.rise !== null && climb.rise >= CLIMB_MIN_M ? Math.round(climb.rise) : undefined;
    return {
      order: i + 1,
      name: addresses[i].slice(prefix.length).trim() || addresses[i],
      coord: roundCoord(coord),
      walk,
      ...(park ? { park: roundCoord(park) } : {}),
      ...(park && leg?.roadEndMeters !== undefined ? { walkMeters: Math.round(leg.roadEndMeters) } : {}),
      ...(rise !== undefined ? { rise } : {}),
    };
  });
  return { date: settings.date, day: day ? day.index + 1 : 1, dayCount: day ? day.count : 1, prefix, stops };
}

/** A4 종이 QR용: 주소(앞부분 포함)를 비운다. 목록은 '○번'으로, 내비에는 '○번 필지'로 보인다 (DESIGN 3.4) */
export function withoutNames(d: NavDay): NavDay {
  return { ...d, prefix: "", stops: d.stops.map((s) => ({ ...s, name: "" })) };
}

/** A4 종이 QR에 담는 링크: 주소를 뺀다. 오른 높이는 한 칸이 0.3mm 이상일 때만 담는다(걸어 들어가는 필지가 많으면 뺀다) */
export function paperNavLink(siteOrigin: string, d: NavDay): string {
  const bare = withoutNames(d);
  const full = navLinkUrl(siteOrigin, bare);
  if (moduleMm(qrPath(full), PRINT_QR_MM) >= PAPER_MODULE_MM) return full;
  return navLinkUrl(siteOrigin, { ...bare, stops: bare.stops.map((s) => ({ ...s, rise: undefined })) });
}

/** 링크의 # 뒤에 들어갈 글자 */
export function encodeNavDay(d: NavDay): string {
  const fields = [NAV_LINK_VERSION, d.date.replaceAll("-", ""), String(d.day), String(d.dayCount), toBase64Url(d.prefix)];
  let prev = { lat: 0, lng: 0 };
  for (const s of d.stops) {
    const lat = toUnits(s.coord.lat);
    const lng = toUnits(s.coord.lng);
    fields.push(toBase64Url(s.name), int36(lat - prev.lat), int36(lng - prev.lng), walkField(s, lat, lng));
    prev = { lat, lng };
  }
  return fields.join(".");
}

/** 사이트 주소(예: https://gil-jabi.vercel.app)와 하루 동선 → 휴대폰 목록 화면 링크 */
export function navLinkUrl(siteOrigin: string, d: NavDay): string {
  return `${siteOrigin.replace(/\/+$/, "")}/go#${encodeNavDay(d)}`;
}

export type DecodeResult = { ok: true; day: NavDay } | { ok: false; reason: "version" | "broken" };

/** 링크의 # 뒤(앞의 '#'은 있어도 된다) → 하루 동선. 읽을 수 없으면 까닭을 돌려준다 */
export function decodeNavDay(hash: string): DecodeResult {
  const fields = hash.replace(/^#/, "").split(".");
  if (fields[0] !== NAV_LINK_VERSION) return { ok: false, reason: /^v\d+$/.test(fields[0] ?? "") ? "version" : "broken" };
  try {
    const [, ymd, dayText, countText, prefixText, ...rest] = fields;
    if (!/^\d{8}$/.test(ymd ?? "") || rest.length === 0 || rest.length % 4 !== 0 || rest.length / 4 > MAX_STOPS) return broken();
    const date = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
    if (!isRealDate(date)) return broken();
    const day = positiveInt(dayText);
    const dayCount = positiveInt(countText);
    if (day === null || dayCount === null || day > dayCount) return broken();
    const prefix = fromBase64Url(prefixText);
    const stops: NavStop[] = [];
    let prev = { lat: 0, lng: 0 };
    for (let i = 0; i < rest.length; i += 4) {
      const name = fromBase64Url(rest[i]);
      const lat = prev.lat + parseInt36(rest[i + 1]);
      const lng = prev.lng + parseInt36(rest[i + 2]);
      const coord = { lat: lat / SCALE, lng: lng / SCALE };
      if (!inKorea(coord)) return broken();
      stops.push({ order: stops.length + 1, name, coord, ...parseWalk(rest[i + 3], lat, lng) });
      prev = { lat, lng };
    }
    return { ok: true, day: { date, day, dayCount, prefix, stops } };
  } catch {
    return broken();
  }
}

/** 내비에 넘길 목적지: 걸어 들어가는 필지는 차 세우는 곳, 모르면 필지 */
export function navTarget(stop: NavStop): { name: string; coord: Coord } {
  const name = stop.name || `${stop.order}번 필지`;
  if (stop.park) return { name: `${name} 차 세우는 곳`, coord: stop.park };
  return { name, coord: stop.coord };
}

/** 네이버 지도 앱이 없을 때 아이폰에서 보낼 앱스토어 주소 (네이버 URL Scheme 문서의 앱 번호) */
export const NAVER_MAP_APP_STORE_URL = "https://apps.apple.com/kr/app/id311867728";

function naverQuery(stop: NavStop, appname: string): string {
  const t = navTarget(stop);
  return [`dlat=${t.coord.lat}`, `dlng=${t.coord.lng}`, `dname=${encodeURIComponent(t.name)}`, `appname=${encodeURIComponent(appname)}`].join("&");
}

/** 네이버 지도 앱 길안내 주소. 출발지를 빼면 지금 위치에서 출발한다. appname은 모바일 웹이면 웹 페이지 주소 (8.3.2) */
export function naverNavigationUrl(stop: NavStop, appname: string): string {
  return `nmap://navigation?${naverQuery(stop, appname)}`;
}

/** 업무용 폰 QR(플랜 25): 필지 하나를 네이버 지도 앱으로 바로 여는 주소. 폰에서 어느 QR을 찍었는지 알게 이름 앞에 번호를 붙인다. 휴대폰 목록(/go)의 이름은 그대로다 */
export function printNaverUrl(stop: NavStop, appname: string): string {
  return naverNavigationUrl({ ...stop, name: `${stop.order}번 ${stop.name || "필지"}` }, appname);
}

/** 안드로이드 모바일 웹용: 같은 길안내를 intent 주소로 감싼다. 앱이 없으면 크롬이 플레이스토어로 보낸다 (네이버 문서의 모바일 웹 방법) */
export function naverAndroidIntentUrl(stop: NavStop, appname: string): string {
  return `intent://navigation?${naverQuery(stop, appname)}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;end`;
}

/** 휴대폰 종류. 아이패드는 맥처럼 보이므로 터치 지점 수로 가른다. PC면 null (내비 앱이 열리지 않는다) */
export function phonePlatform(userAgent: string, maxTouchPoints: number): "ios" | "android" | null {
  if (/Android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  return null;
}

/** 카카오내비 길안내(`Kakao.Navi.start`)에 넘길 값. x는 경도, y는 위도 (8.3.2) */
export function kakaoNaviStartArgs(stop: NavStop): { name: string; x: number; y: number; coordType: "wgs84" } {
  const t = navTarget(stop);
  return { name: t.name, x: t.coord.lng, y: t.coord.lat, coordType: "wgs84" };
}

/** 마지막으로 보낸 필지(0부터, 없으면 null) 다음에 보낼 필지. 다 보냈으면 null */
export function nextStopIndex(lastSent: number | null, count: number): number | null {
  const next = lastSent === null ? 0 : lastSent + 1;
  return next < count ? next : null;
}

/** 목록 제목: "1일차 · 12월 8일(화)" (나누지 않은 동선이면 날짜만) */
export function navDayTitle(d: NavDay): string {
  const [y, m, day] = d.date.split("-").map(Number);
  const weekday = "일월화수목금토"[new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
  const date = `${m}월 ${day}일(${weekday})`;
  return d.dayCount > 1 ? `${d.day}일차 · ${date}` : date;
}

/** 링크의 조사 날짜가 오늘(YYYY-MM-DD)보다 앞이면 true */
export function isPastDay(date: string, today: string): boolean {
  return date < today;
}

// ── 안쪽 도우미 ──

function broken(): DecodeResult {
  return { ok: false, reason: "broken" };
}

function toUnits(v: number): number {
  return Math.round(v * SCALE);
}

function roundCoord(c: Coord): Coord {
  return { lat: toUnits(c.lat) / SCALE, lng: toUnits(c.lng) / SCALE };
}

function int36(n: number): string {
  return n < 0 ? `-${(-n).toString(36)}` : n.toString(36);
}

function parseInt36(text: string | undefined): number {
  if (!text || !/^-?[0-9a-z]+$/.test(text)) throw new Error("숫자가 아니에요");
  return parseInt(text, 36);
}

function positiveInt(text: string | undefined): number | null {
  if (!text || !/^[1-9]\d{0,2}$/.test(text)) return null;
  return Number(text);
}

function walkField(s: NavStop, lat: number, lng: number): string {
  if (!s.walk) return "";
  if (!s.park) return "w";
  const parts = [int36(toUnits(s.park.lat) - lat), int36(toUnits(s.park.lng) - lng)];
  if (s.walkMeters !== undefined || s.rise !== undefined) parts.push(s.walkMeters !== undefined ? int36(Math.round(s.walkMeters)) : "");
  if (s.rise !== undefined) parts.push(int36(s.rise));
  return parts.join("_");
}

function parseWalk(text: string, lat: number, lng: number): Pick<NavStop, "walk" | "park" | "walkMeters" | "rise"> {
  if (text === "") return { walk: false };
  if (text === "w") return { walk: true };
  const parts = text.split("_");
  if (parts.length < 2 || parts.length > 4) throw new Error("걷기 칸이 깨졌어요");
  const park = { lat: (lat + parseInt36(parts[0])) / SCALE, lng: (lng + parseInt36(parts[1])) / SCALE };
  if (!inKorea(park)) throw new Error("차 세우는 곳이 범위 밖이에요");
  const [, , metersText, riseText] = parts;
  // 높이가 붙은 링크에서는 거리 칸이 비어 있을 수 있다
  const walkMeters = metersText === undefined || (metersText === "" && riseText !== undefined) ? undefined : wholeNumber(metersText, 0, "걷는 거리가 깨졌어요");
  const rise = riseText === undefined ? undefined : wholeNumber(riseText, CLIMB_MIN_M, "오른 높이가 깨졌어요");
  return { walk: true, park, ...(walkMeters !== undefined ? { walkMeters } : {}), ...(rise !== undefined ? { rise } : {}) };
}

/** min 이상의 안전한 정수만 (손댄 링크가 "걸어서 약 -1m"처럼 보이지 않게, PR #28 리뷰) */
function wholeNumber(text: string, min: number, message: string): number {
  const value = parseInt36(text);
  if (!Number.isSafeInteger(value) || value < min) throw new Error(message);
  return value;
}

/** 네이버 문서의 좌표 범위(위도 31.43~44.35, 경도 122.37~132.00)를 넘으면 깨진 링크로 본다 */
function inKorea(c: Coord): boolean {
  return c.lat >= 31.43 && c.lat <= 44.35 && c.lng >= 122.37 && c.lng <= 132;
}

function isRealDate(date: string): boolean {
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

function toBase64Url(text: string): string {
  let binary = "";
  for (const b of new TextEncoder().encode(text)) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string | undefined): string {
  if (text === undefined || !/^[A-Za-z0-9_-]*$/.test(text)) throw new Error("주소 칸이 깨졌어요");
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
