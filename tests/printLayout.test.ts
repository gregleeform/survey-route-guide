// 플랜 10: A4 한 장 인쇄의 틀 계산

import { describe, expect, it } from "vitest";
import { commonPrefix, fitAddress, PAPER, printLayout, PRINT_QR_MM, scaleBar, textUnits, type Orientation, walkTag } from "@/lib/core/printLayout";

// qr: 자차 인쇄물은 머리 오른쪽에 내비 목록 QR을 넣는다 (플랜 11-6)
describe.each<[Orientation, boolean]>([
  ["landscape", false],
  ["portrait", false],
  ["landscape", true],
  ["portrait", true],
])("printLayout — %s, QR %s", (orientation, qr) => {
  it.each([1, 2, 18, 30])("%d곳: 표와 지도가 종이 안에 들어간다", (count) => {
    const l = printLayout(count, orientation, qr);
    const page = PAPER[orientation];
    // 표의 줄: 머리글 + 출발지 + 필지
    const tableHeight = l.headRowMm + (count + 1) * l.rowMm;
    expect(l.headerMm + l.footerMm + l.bodyMm).toBeLessThanOrEqual(page.height);
    if (orientation === "landscape") {
      expect(tableHeight).toBeLessThanOrEqual(l.bodyMm);
      expect(l.map.height).toBeLessThanOrEqual(l.bodyMm);
      expect(l.map.width + l.gapMm + l.tableWidthMm).toBeLessThanOrEqual(page.width);
      expect(l.map.width).toBe(l.map.height); // 지도는 정사각형
    } else {
      expect(l.map.height + l.gapMm + l.legendMm + tableHeight).toBeLessThanOrEqual(l.bodyMm);
      expect(l.map.width).toBe(page.width);
      expect(l.tableWidthMm).toBe(page.width);
      expect(l.map.height).toBeGreaterThanOrEqual(70);
    }
    // 표 글자는 9pt 아래로 내리지 않고, 줄은 글자보다 높다
    expect(l.fontPt).toBeGreaterThanOrEqual(9);
    expect(l.rowMm).toBeGreaterThanOrEqual((l.fontPt * 25.4) / 72 + 1);
  });
});

describe("printLayout — 머리의 QR (플랜 11-6)", () => {
  it("QR이 있으면 머리에 22mm QR과 위아래 여유가 들어가고, 없으면 머리는 그대로 15mm", () => {
    for (const orientation of ["landscape", "portrait"] as const) {
      expect(printLayout(18, orientation, true).headerMm).toBeGreaterThanOrEqual(PRINT_QR_MM + 2);
      expect(printLayout(18, orientation).headerMm).toBe(15);
    }
  });
  it("가로형 지도는 머리가 높아진 만큼만 줄어든다 (150mm 이상)", () => {
    const without = printLayout(18, "landscape");
    const withQr = printLayout(18, "landscape", true);
    expect(without.map.width - withQr.map.width).toBe(withQr.headerMm - without.headerMm);
    expect(withQr.map.width).toBeGreaterThanOrEqual(150);
  });
});

describe("긴 주소", () => {
  const addresses = ["부산광역시 기장군 일광읍 횡계리 산 123-4", "부산광역시 기장군 일광읍 학리 15", "부산광역시 기장군 장안읍 좌천리 산 9-1"];
  it("모든 줄에 같은 앞부분을 찾는다. 동 · 번지는 남긴다", () => {
    expect(commonPrefix(addresses)).toBe("부산광역시 기장군");
    expect(commonPrefix(["부산 사하구 하단동 1", "부산 사하구 하단동 2"])).toBe("부산 사하구");
    expect(commonPrefix(["부산 사하구 하단동 1", "경남 김해시 삼계동 2"])).toBe("");
    expect(commonPrefix(["부산 사하구 하단동 1"])).toBe("");
    // 모두 같은 리여도 읍 · 면 · 동 · 리는 표에 남긴다 (머리로는 시 · 도 · 구 · 군만 올린다)
    expect(commonPrefix(["부산 기장군 일광읍 횡계리 산 1", "부산 기장군 일광읍 횡계리 산 2"])).toBe("부산 기장군");
  });
  it("넘치면 앞쪽을 줄여 끝(동 · 번지)을 남긴다", () => {
    const long = "일광읍 횡계리 산 123-4 국유지 매우 긴 설명이 붙은 곳 1234-56";
    const cut = fitAddress(long, 20);
    expect(cut.startsWith("…")).toBe(true);
    expect(cut.endsWith("1234-56")).toBe(true);
    expect(textUnits(cut)).toBeLessThanOrEqual(20);
    expect(fitAddress("학리 15", 20)).toBe("학리 15");
  });
});

describe("scaleBar — 축척 막대", () => {
  it.each([
    [1, 100, "100m"],
    [4, 400, "200m"],
    [16, 1600, "1km"],
    [64, 6400, "5km"],
  ])("1px = %dm 이면 120px 안에서 가장 긴 1 · 2 · 5 단위", (mpp, _max, label) => {
    const bar = scaleBar(mpp);
    expect(bar.label).toBe(label);
    expect(bar.px).toBeLessThanOrEqual(120);
    expect(bar.px).toBeGreaterThan(40);
  });
});

// 플랜 18-5: 종이 아래의 고도 띠 (1~2cm)
describe("printLayout — 고도 띠", () => {
  const cases = (["landscape", "portrait"] as const).flatMap((o) => [false, true].flatMap((qr) => [1, 2, 18, 19, 20, 30].map((count) => [o, qr, count] as const)));

  it.each(cases)("%s · QR %s · %d곳: 띠를 넣어도 한 장, 표 글자는 9pt", (orientation, qr, count) => {
    const l = printLayout(count, orientation, qr, true);
    const tableHeight = l.headRowMm + (count + 1) * l.rowMm;
    expect(l.stripMm).toBeGreaterThanOrEqual(10);
    expect(l.stripMm).toBeLessThanOrEqual(20);
    expect(l.headerMm + l.bodyMm + l.stripMm + l.footerMm).toBeLessThanOrEqual(PAPER[orientation].height + 0.001);
    if (orientation === "landscape") {
      expect(tableHeight).toBeLessThanOrEqual(l.bodyMm);
      expect(l.map.height + l.legendMm).toBeLessThanOrEqual(l.bodyMm + 0.001);
    } else {
      expect(l.map.height + l.gapMm + l.legendMm + tableHeight).toBeLessThanOrEqual(l.bodyMm + 0.001);
      expect(l.map.height).toBeGreaterThanOrEqual(70);
    }
    expect(l.fontPt).toBe(9);
    expect(l.rowMm).toBeGreaterThanOrEqual((l.fontPt * 25.4) / 72 + 1);
  });

  it("띠가 없으면 지금까지와 같다", () => {
    for (const orientation of ["landscape", "portrait"] as const) {
      expect(printLayout(30, orientation, true)).toEqual(printLayout(30, orientation, true, false));
      expect(printLayout(30, orientation, true).stripMm).toBe(0);
    }
  });
});

describe("walkTag — 순서표 주소 칸의 '도보' 표시 (플랜 24: 거리 · 오르막을 지도 대신 여기에)", () => {
  it("도로 끝에서의 거리와, 10m 이상 오르면 높이를 적는다", () => {
    expect(walkTag(130, 12)).toBe("도보 130m ▲12m");
    expect(walkTag(130, 10)).toBe("도보 130m ▲10m");
  });

  it("오르막이 10m 미만이거나 내리막이거나 모르면 거리만 적는다", () => {
    for (const rise of [9, 0, -40, null, undefined]) expect(walkTag(130, rise)).toBe("도보 130m");
  });

  it("거리를 모르면 '도보'만 적는다 (오르막을 알아도)", () => {
    expect(walkTag(undefined, null)).toBe("도보");
    expect(walkTag(undefined, 25)).toBe("도보");
  });
});
