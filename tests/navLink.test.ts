// 플랜 11-2: 하루 동선을 링크에 담고 풀기, 앱별 길안내 (DESIGN 3.4)

import { describe, expect, it } from "vitest";
import {
  decodeNavDay,
  encodeNavDay,
  isPastDay,
  kakaoNaviStartArgs,
  navDayFromPlan,
  navLinkUrl,
  naverNavigationUrl,
  paperNavLink,
  navTarget,
  naverAndroidIntentUrl,
  phonePlatform,
  navDayTitle,
  nextStopIndex,
  withoutNames,
  type NavStop,
} from "@/lib/core/navLink";
import { offsetCoord } from "@/lib/core/roadEnd";
import { planRoute } from "@/lib/core/route";
import { heightKey } from "@/lib/core/terrain";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";

const O = { lat: 35.16312, lng: 129.16357 };
const at = (e: number, n: number) => offsetCoord(offsetCoord(O, e, 90), n, 0);
const settings: RouteSettings = { origin: { address: "부산광역시 해운대구 출발", coord: O }, date: "2026-12-08", departTime: "09:00", endMode: "return", mode: "car", inspectMinutes: 10 };
const DONGS = ["우동", "중동", "좌동", "송정동"];

/** 가상의 지번 주소 n개 (좌표는 출발지 둘레 10km 안에 흩어 놓는다) */
function parcels(n: number, prefix = "부산광역시 해운대구"): Parcel[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p-${i}`,
    address: `${prefix} ${DONGS[i % 4]} ${i % 5 === 3 ? "산" : ""}${100 + ((i * 37) % 900)}-${(i % 12) + 1}`,
    rowNumbers: [i + 1],
    coord: at(((i * 1733) % 9000) - 4500, ((i * 977) % 8000) - 4000),
    needsCheck: false,
  }));
}

/** 계획을 만들고, 두 번째 필지는 차 세우는 곳을 아는 걷는 필지, 세 번째는 모르는 걷는 필지로 만든다 */
function walkPlan(ps: Parcel[]) {
  const plan = planRoute(settings, ps);
  const second = ps.find((p) => p.id === plan.orderIds[1]) as Parcel & { coord: Coord };
  const road = offsetCoord(second.coord, 140, 200);
  plan.legs[1] = { ...plan.legs[1], roadEndWalk: true, roadEndCoord: road, roadEndMeters: 139.6 };
  plan.legs[2] = { ...plan.legs[2], roadEndWalk: true, roadEndMeters: 300 };
  return { plan, road };
}

const near = (a: Coord, b: Coord) => {
  expect(a.lat).toBeCloseTo(b.lat, 5);
  expect(a.lng).toBeCloseTo(b.lng, 5);
};

describe("navDayFromPlan — 하루 계획에서 담을 것", () => {
  it("순번 · 짧은 주소 · 좌표 · 차 세우는 곳을 담고, 출발지는 담지 않는다", () => {
    const ps = parcels(4);
    const { plan, road } = walkPlan(ps);
    const d = navDayFromPlan(settings, plan, ps, null);
    expect(d).toMatchObject({ date: "2026-12-08", day: 1, dayCount: 1, prefix: "부산광역시 해운대구" });
    expect(d.stops.map((s) => s.order)).toEqual([1, 2, 3, 4]);
    const byId = new Map(ps.map((p) => [p.id, p]));
    d.stops.forEach((s, i) => {
      const p = byId.get(plan.orderIds[i]) as Parcel & { coord: Coord };
      expect(s.name).toBe(p.address.replace("부산광역시 해운대구 ", ""));
      near(s.coord, p.coord);
    });
    expect(d.stops[0]).toMatchObject({ walk: false });
    expect(d.stops[0].park).toBeUndefined();
    expect(d.stops[1]).toMatchObject({ walk: true, walkMeters: 140 });
    near(d.stops[1].park as Coord, road);
    expect(d.stops[2]).toMatchObject({ walk: true });
    expect(d.stops[2].park).toBeUndefined();
    expect(d.stops[2].walkMeters).toBeUndefined();
    expect(d.stops.some((s) => Math.abs(s.coord.lat - O.lat) < 1e-6 && Math.abs(s.coord.lng - O.lng) < 1e-6)).toBe(false);
  });

  it("나눈 동선이면 몇째 날인지 담는다", () => {
    const ps = parcels(3);
    const d = navDayFromPlan(settings, planRoute(settings, ps), ps, { index: 1, count: 2 });
    expect([d.day, d.dayCount]).toEqual([2, 2]);
  });

  it("주소가 하나면 앞부분 없이 주소 그대로", () => {
    const ps = parcels(1);
    const d = navDayFromPlan(settings, planRoute(settings, ps), ps, null);
    expect(d.prefix).toBe("");
    expect(d.stops[0].name).toBe(ps[0].address);
  });
});

describe("encodeNavDay · decodeNavDay — 링크에 담고 풀기", () => {
  it.each([1, 4, 18, 30])("%i곳: 담고 풀면 같다", (n) => {
    const ps = parcels(n);
    const { plan } = n >= 3 ? walkPlan(ps) : { plan: planRoute(settings, ps) };
    const d = navDayFromPlan(settings, plan, ps, { index: 0, count: 2 });
    const r = decodeNavDay(encodeNavDay(d));
    expect(r).toEqual({ ok: true, day: d });
  });

  it("링크에는 영문 · 숫자 · '-' · '_' · '.'만 쓴다 (QR · 메신저 자동 링크에서 끊기지 않게)", () => {
    const ps = parcels(18);
    const d = navDayFromPlan(settings, walkPlan(ps).plan, ps, null);
    expect(encodeNavDay(d)).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(navLinkUrl("https://gil-jabi.vercel.app/", d)).toMatch(/^https:\/\/gil-jabi\.vercel\.app\/go#v1\./);
  });

  it("앞의 '#'이 있어도 읽는다", () => {
    const ps = parcels(2);
    const d = navDayFromPlan(settings, planRoute(settings, ps), ps, null);
    expect(decodeNavDay(`#${encodeNavDay(d)}`)).toEqual({ ok: true, day: d });
  });

  it("다른 형식 번호는 version, 알아볼 수 없으면 broken", () => {
    const ps = parcels(2);
    const good = encodeNavDay(navDayFromPlan(settings, planRoute(settings, ps), ps, null));
    expect(decodeNavDay(good.replace(/^v1/, "v2"))).toEqual({ ok: false, reason: "version" });
    for (const bad of ["", "#", "hello", "v1", "v1.2026", good.slice(0, -3), `${good}.x`]) {
      expect(decodeNavDay(bad), bad).toEqual({ ok: false, reason: "broken" });
    }
  });

  it.each<[string, (f: string[]) => void]>([
    ["없는 날짜", (f) => { f[1] = "20261340"; }],
    ["몇째 날이 날 수보다 큼", (f) => { f[2] = "3"; f[3] = "2"; }],
    ["몇째 날이 0", (f) => { f[2] = "0"; }],
    ["UTF-8이 아닌 주소", (f) => { f[5] = "_w"; }],
    ["좌표가 숫자가 아님", (f) => { f[6] = "1+2"; }],
    ["한국 밖 좌표", (f) => { f[6] = "zzzzz"; }],
    ["걷기 칸이 깨짐", (f) => { f[8] = "1_2_3_4"; }],
  ])("%s → broken", (_, tamper) => {
    const ps = parcels(2);
    const fields = encodeNavDay(navDayFromPlan(settings, planRoute(settings, ps), ps, null)).split(".");
    tamper(fields);
    expect(decodeNavDay(fields.join("."))).toEqual({ ok: false, reason: "broken" });
  });

  // PR #28 리뷰: 걷는 거리가 음수이거나 안전한 정수를 넘으면 "걸어서 약 -1m"처럼 보였다
  it.each([
    ["음수", "-1"],
    ["안전한 정수보다 큼", "zzzzzzzzzzzz"],
  ])("걷는 거리가 %s → broken", (_, meters) => {
    const ps = parcels(3);
    const fields = encodeNavDay(navDayFromPlan(settings, walkPlan(ps).plan, ps, null)).split(".");
    const walk = fields[5 + 4 * 1 + 3].split("_"); // 2번 필지(차 세우는 곳 · 걷는 거리를 앎)의 걷기 칸
    expect(walk).toHaveLength(3);
    walk[2] = meters;
    fields[5 + 4 * 1 + 3] = walk.join("_");
    expect(decodeNavDay(fields.join("."))).toEqual({ ok: false, reason: "broken" });
  });

  it("종이 QR용: 주소를 빼고 담아도 풀리고, 30곳도 400자 안이다 (25mm 미만 QR로 읽히게)", () => {
    const ps = parcels(30);
    const d = withoutNames(navDayFromPlan(settings, walkPlan(ps).plan, ps, null));
    expect(d.prefix).toBe("");
    expect(d.stops.every((s) => s.name === "")).toBe(true);
    expect(decodeNavDay(encodeNavDay(d))).toEqual({ ok: true, day: d });
    expect(navLinkUrl("https://gil-jabi.vercel.app", d).length).toBeLessThanOrEqual(400);
  });

  it("30곳이 넘으면 broken", () => {
    const ps = parcels(30);
    const fields = encodeNavDay(navDayFromPlan(settings, planRoute(settings, ps), ps, null)).split(".");
    const extra = fields.slice(-4);
    expect(decodeNavDay([...fields, ...extra].join("."))).toEqual({ ok: false, reason: "broken" });
  });
});

describe("앱별 길안내", () => {
  const stop = (over: Partial<NavStop> = {}): NavStop => ({ order: 1, name: "우동 산123-4", coord: { lat: 35.16, lng: 129.16 }, walk: false, ...over });
  const park = { lat: 35.161, lng: 129.159 };

  it("차로 가는 필지는 필지로, 걷는 필지는 차 세우는 곳으로, 모르면 필지로", () => {
    expect(navTarget(stop())).toEqual({ name: "우동 산123-4", coord: { lat: 35.16, lng: 129.16 } });
    expect(navTarget(stop({ walk: true, park, walkMeters: 120 }))).toEqual({ name: "우동 산123-4 차 세우는 곳", coord: park });
    expect(navTarget(stop({ walk: true }))).toEqual({ name: "우동 산123-4", coord: { lat: 35.16, lng: 129.16 } });
  });

  it("주소가 없는 필지(종이 QR)는 '○번 필지'로 보낸다", () => {
    expect(navTarget(stop({ order: 3, name: "" })).name).toBe("3번 필지");
    expect(navTarget(stop({ order: 3, name: "", walk: true, park })).name).toBe("3번 필지 차 세우는 곳");
  });

  it("네이버 지도: nmap://navigation에 도착지만 넣고(출발은 지금 위치) 이름 · appname은 퍼센트 인코딩", () => {
    const url = naverNavigationUrl(stop({ walk: true, park }), "https://gil-jabi.vercel.app");
    expect(url).toBe(`nmap://navigation?dlat=35.161&dlng=129.159&dname=${encodeURIComponent("우동 산123-4 차 세우는 곳")}&appname=${encodeURIComponent("https://gil-jabi.vercel.app")}`);
    expect(url).not.toMatch(/slat|v1lat/);
  });

  it("네이버 지도(안드로이드): 같은 값을 intent 주소로 감싸 앱이 없으면 플레이스토어로 간다", () => {
    const url = naverAndroidIntentUrl(stop(), "https://gil-jabi.vercel.app");
    expect(url).toBe(`intent://navigation?dlat=35.16&dlng=129.16&dname=${encodeURIComponent("우동 산123-4")}&appname=${encodeURIComponent("https://gil-jabi.vercel.app")}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;end`);
  });

  it("카카오내비: x는 경도, y는 위도, 좌표 형식은 wgs84", () => {
    expect(kakaoNaviStartArgs(stop())).toEqual({ name: "우동 산123-4", x: 129.16, y: 35.16, coordType: "wgs84" });
  });
});

describe("목록 화면의 작은 계산", () => {
  it("다음에 보낼 필지: 처음은 1번, 보낸 다음, 다 보냈으면 없음", () => {
    expect(nextStopIndex(null, 3)).toBe(0);
    expect(nextStopIndex(0, 3)).toBe(1);
    expect(nextStopIndex(2, 3)).toBeNull();
    expect(nextStopIndex(null, 0)).toBeNull();
  });

  it.each<[string, string, number, "ios" | "android" | null]>([
    ["아이폰", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", 5, "ios"],
    ["아이패드(맥처럼 보임)", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15", 5, "ios"],
    ["안드로이드", "Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", 5, "android"],
    ["맥 PC", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15", 0, null],
    ["윈도 PC", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0", 0, null],
  ])("휴대폰 종류: %s", (_, ua, touch, expected) => {
    expect(phonePlatform(ua, touch)).toBe(expected);
  });

  it("목록 제목: 나눈 동선이면 몇째 날, 날짜와 요일", () => {
    const d = { date: "2026-12-08", day: 1, dayCount: 2, prefix: "", stops: [] };
    expect(navDayTitle(d)).toBe("1일차 · 12월 8일(화)");
    expect(navDayTitle({ ...d, date: "2027-01-03", dayCount: 1 })).toBe("1월 3일(일)");
  });

  it("조사 날짜가 지났는지", () => {
    expect(isPastDay("2026-12-05", "2026-12-06")).toBe(true);
    expect(isPastDay("2026-12-06", "2026-12-06")).toBe(false);
    expect(isPastDay("2026-12-08", "2026-12-06")).toBe(false);
  });
});

describe("오르막 — 차 세우는 곳에서 필지까지 걸어 오르는 높이 (플랜 18-4)", () => {
  /** 2번 필지(P를 앎)에 오르는 높이를 주는 해발. 걷기 칸: 위도차_경도차_거리_높이 */
  const climbing = (rise: number) => {
    const ps = parcels(3);
    const { plan, road } = walkPlan(ps);
    const second = ps.find((p) => p.id === plan.orderIds[1]) as Parcel & { coord: Coord };
    const heights = new Map([[heightKey(road), 40], [heightKey(second.coord), 40 + rise]]);
    return { ps, plan, day: navDayFromPlan(settings, plan, ps, null, heights) };
  };
  const walkOf = (link: string, i: number) => link.split(".")[5 + 4 * i + 3].split("_");

  it("10m 이상 오르는 필지에만 담고, 담고 풀면 같다", () => {
    const { day } = climbing(60);
    expect(day.stops.map((s) => s.rise)).toEqual([undefined, 60, undefined]);
    expect(decodeNavDay(encodeNavDay(day))).toEqual({ ok: true, day });
  });

  it.each([9, -30, 0])("%im는 담지 않는다", (rise) => {
    expect(climbing(rise).day.stops[1].rise).toBeUndefined();
  });

  it("해발을 모르면 옛 링크와 같은 글자다 (옛 링크도 그대로 읽힌다)", () => {
    const { ps, plan } = climbing(60);
    const old = encodeNavDay(navDayFromPlan(settings, plan, ps, null));
    expect(walkOf(old, 1)).toHaveLength(3);
    const r = decodeNavDay(old);
    expect(r.ok && r.day.stops.some((s) => s.rise !== undefined)).toBe(false);
  });

  it("걷는 거리를 몰라도 높이는 담는다", () => {
    const { day } = climbing(25);
    delete day.stops[1].walkMeters;
    expect(walkOf(encodeNavDay(day), 1)).toHaveLength(4);
    expect(decodeNavDay(encodeNavDay(day))).toEqual({ ok: true, day });
  });

  it.each(["-12", "5", "x y", "zzzzzzzzzzzz"])("손댄 높이 %s → broken", (bad) => {
    const fields = encodeNavDay(climbing(60).day).split(".");
    const walk = fields[5 + 4 + 3].split("_");
    walk[3] = bad;
    fields[5 + 4 + 3] = walk.join("_");
    expect(decodeNavDay(fields.join("."))).toEqual({ ok: false, reason: "broken" });
  });

  it("종이 링크에도 주소 없이 높이를 담는다", () => {
    const link = paperNavLink("https://gil-jabi.vercel.app", climbing(60).day);
    const r = decodeNavDay(new URL(link).hash);
    expect(r.ok && r.day.stops[1]).toMatchObject({ name: "", rise: 60 });
  });
});
