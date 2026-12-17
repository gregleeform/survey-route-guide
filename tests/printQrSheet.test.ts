// 플랜 25-1: 업무용 폰 QR 둘째 장 — 칸 · QR 크기와 QR에 담는 주소 (DESIGN 3.3 · 3.4 · 8.8)

import { describe, expect, it } from "vitest";
import { naverNavigationUrl, printNaverUrl, type NavStop } from "@/lib/core/navLink";
import { PAPER } from "@/lib/core/printLayout";
import { QR_CELL_TEXT_MM, QR_GAP_MM, qrSheetLayout, qrWalkLabel } from "@/lib/core/printQrSheet";
import { moduleMm, qrPath } from "@/lib/core/qr";

const SITE = "https://gil-jabi.vercel.app";
const ORIENTATIONS = ["landscape", "portrait"] as const;
const counts = Array.from({ length: 30 }, (_, i) => i + 1);

describe("qrSheetLayout — 한 장에 모두 들어가는 칸과 QR 크기", () => {
  it("1~30곳, 가로 · 세로: 모든 칸이 한 장에 들어가고, QR은 22~32mm, 옆 QR과 12mm 이상", () => {
    for (const orientation of ORIENTATIONS) {
      for (const n of counts) {
        const l = qrSheetLayout(n, orientation);
        expect(l.cols * l.rows).toBeGreaterThanOrEqual(n);
        expect(l.headerMm + l.gridMm.height + l.footerMm).toBeLessThanOrEqual(PAPER[orientation].height);
        expect(l.gridMm.width).toBeLessThanOrEqual(PAPER[orientation].width);
        expect(l.cellMm.width * l.cols).toBeLessThanOrEqual(l.gridMm.width + 0.01);
        expect(l.cellMm.height * l.rows).toBeLessThanOrEqual(l.gridMm.height + 0.01);
        expect([32, 27, 22]).toContain(l.qrMm);
        expect(l.cellMm.width - l.qrMm).toBeGreaterThanOrEqual(QR_GAP_MM);
        expect(l.cellMm.height - l.qrMm).toBeGreaterThanOrEqual(QR_CELL_TEXT_MM);
        expect(l.textMm).toBeGreaterThanOrEqual(l.qrMm);
        expect(l.textMm).toBeLessThanOrEqual(l.cellMm.width);
      }
    }
  });

  it("플랜의 표: 12곳 가로 4×3(32mm), 30곳 가로 8×4 · 세로 5×6(22mm)", () => {
    expect(qrSheetLayout(12, "landscape")).toMatchObject({ cols: 4, rows: 3, qrMm: 32 });
    expect(qrSheetLayout(30, "landscape")).toMatchObject({ cols: 8, rows: 4, qrMm: 22 });
    expect(qrSheetLayout(30, "portrait")).toMatchObject({ cols: 5, rows: 6, qrMm: 22 });
  });
});

const stop = (extra: Partial<NavStop> = {}): NavStop => ({ order: 3, name: "예시1동 786-3", coord: { lat: 35.12345, lng: 129.04567 }, walk: false, ...extra });
const read = (url: string) => new URL(url.replace("nmap://", "https://x/")).searchParams;

describe("printNaverUrl — 업무용 폰 QR에 담는 주소", () => {
  it("네이버 지도 앱 주소이고, 이름 앞에 방문 번호가 붙는다", () => {
    const url = printNaverUrl(stop(), SITE);
    expect(url.startsWith("nmap://navigation?")).toBe(true);
    const q = read(url);
    expect(q.get("dname")).toBe("3번 예시1동 786-3");
    expect([q.get("dlat"), q.get("dlng")]).toEqual(["35.12345", "129.04567"]);
    expect(q.get("appname")).toBe(SITE);
  });

  it("걸어 들어가는 필지는 차 세우는 곳으로, 모르면 필지로 안내한다", () => {
    const park = { lat: 35.12, lng: 129.04 };
    const q = read(printNaverUrl(stop({ walk: true, park }), SITE));
    expect([q.get("dlat"), q.get("dlng")]).toEqual(["35.12", "129.04"]);
    expect(q.get("dname")).toBe("3번 예시1동 786-3 차 세우는 곳");
    const lost = read(printNaverUrl(stop({ walk: true }), SITE));
    expect(lost.get("dname")).toBe("3번 예시1동 786-3");
    expect(lost.get("dlat")).toBe("35.12345");
  });

  it("담는 것은 목적지 · 이름 · appname뿐이다 (출발지 · 날짜 · 코드 · 키 없음)", () => {
    expect([...read(printNaverUrl(stop(), SITE)).keys()].sort()).toEqual(["appname", "dlat", "dlng", "dname"]);
  });

  it("휴대폰 목록(/go)이 넘기는 이름은 그대로다", () => {
    expect(read(naverNavigationUrl(stop(), SITE)).get("dname")).toBe("예시1동 786-3");
  });

  it("읍 · 리 · 산 번지가 다 붙은 긴 이름에 걸어 들어가는 필지여도, 22mm QR의 한 칸이 0.3mm 이상이다", () => {
    const long = stop({ order: 30, name: "정관읍 두명리 산 1234-567", walk: true, park: { lat: 35.12, lng: 129.04 } });
    expect(moduleMm(qrPath(printNaverUrl(long, SITE)), 22)).toBeGreaterThanOrEqual(0.3);
  });
});

describe("qrWalkLabel — 칸의 번호 옆 'P' 표시", () => {
  it("걸어 들어가지 않으면 없고, 거리를 알면 'P 도보 130m'", () => {
    expect(qrWalkLabel(stop())).toBe("");
    expect(qrWalkLabel(stop({ walk: true, park: { lat: 35.12, lng: 129.04 }, walkMeters: 130 }))).toBe("P 도보 130m");
  });

  it("거리를 모르면 'P', 차 세우는 곳을 모르면 'P 모름'", () => {
    expect(qrWalkLabel(stop({ walk: true, park: { lat: 35.12, lng: 129.04 } }))).toBe("P");
    expect(qrWalkLabel(stop({ walk: true }))).toBe("P 모름");
  });
});
