// 플랜 11-3: 링크 → QR 경로 (uqr), 종이 QR 크기

import { describe, expect, it } from "vitest";
import { decodeNavDay, navLinkUrl, paperNavLink, withoutNames, type NavDay, type NavStop } from "@/lib/core/navLink";
import { moduleMm, QR_BORDER, qrPath } from "@/lib/core/qr";

/** 가상의 하루 동선. 읍 · 면 · 리 주소가 가장 길다 */
function day(n: number): NavDay {
  const stops: NavStop[] = Array.from({ length: n }, (_, i) => {
    const coord = { lat: 35.2 + ((i * 977) % 8000) / 1e5 - 0.04, lng: 129.2 + ((i * 1733) % 9000) / 1e5 - 0.045 };
    const walk = i % 5 === 3;
    return {
      order: i + 1,
      name: `${["기장읍", "정관읍", "일광읍", "철마면"][i % 4]} ${["대라리", "용수리", "삼성리", "웅천리", "이곡리"][i % 5]} 산${10 + ((i * 37) % 900)}-${(i % 12) + 1}`,
      coord,
      walk,
      ...(walk ? { park: { lat: coord.lat + 0.0013, lng: coord.lng - 0.0009 }, walkMeters: 150 + i } : {}),
    };
  });
  return { date: "2026-12-08", day: 1, dayCount: 2, prefix: "부산광역시 기장군", stops };
}
const SITE = "https://gil-jabi.vercel.app";

describe("qrPath", () => {
  it("한 변 = 17 + 4 × 형 + 둘레, 왼쪽 위 찾기 무늬의 첫 줄은 7칸 막대", () => {
    const qr = qrPath(`${SITE}/go#v1`);
    expect(qr.size).toBe(17 + 4 * qr.version + 2 * QR_BORDER);
    expect(qr.path.startsWith(`M${QR_BORDER} ${QR_BORDER}h7v1h-7z`)).toBe(true);
    expect(qrPath(`${SITE}/go#v1`)).toEqual(qr);
  });

  it("종이 QR(주소 뺌): 30곳도 22mm에서 한 칸이 0.3mm 이상", () => {
    for (const n of [18, 30]) {
      const qr = qrPath(navLinkUrl(SITE, withoutNames(day(n))));
      expect(moduleMm(qr, 22), `${n}곳 ${qr.version}형`).toBeGreaterThanOrEqual(0.3);
    }
  });

  it("종이 QR은 높이를 담아도 한 칸이 0.3mm 이상일 때만 담는다", () => {
    const climbing = (d: NavDay): NavDay => ({ ...d, stops: d.stops.map((s) => (s.walk ? { ...s, rise: 80 } : s)) });
    const few = paperNavLink(SITE, climbing(day(30)));
    expect(moduleMm(qrPath(few), 22)).toBeGreaterThanOrEqual(0.3);
    expect(few).toBe(navLinkUrl(SITE, withoutNames(climbing(day(30)))));

    // 30곳이 모두 걸어 들어가는 필지면 높이를 빼고 담는다 (높이 때문에 더 촘촘해지지 않게)
    const all: NavDay = { ...day(30), stops: day(30).stops.map((s) => ({ ...s, walk: true, park: { lat: s.coord.lat + 0.0013, lng: s.coord.lng - 0.0009 }, walkMeters: 200 })) };
    const many = paperNavLink(SITE, climbing(all));
    expect(many).toBe(navLinkUrl(SITE, withoutNames(all)));
    const r = decodeNavDay(new URL(many).hash);
    expect(r.ok && r.day.stops.every((s) => s.rise === undefined)).toBe(true);
  });

  it("화면 QR(주소 담음): 가장 긴 30곳도 QR 한 장에 들어간다", () => {
    const qr = qrPath(navLinkUrl(SITE, day(30)));
    expect(qr.version).toBeLessThanOrEqual(30);
  });
});
