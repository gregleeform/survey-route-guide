// 플랜 24-1: 인쇄 지도를 종이에 꽉 차게 확대 — 카카오 확대 단계와 줄이는 비율 (DESIGN 8.8 '꽉 차게 확대')

import { describe, expect, it } from "vitest";
import { MIN_SPAN_M, PAPER_PADDING, paperZoom, type Padding, type Size } from "@/lib/core/printScale";
import { offsetCoord } from "@/lib/core/roadEnd";
import type { Coord } from "@/lib/core/types";

const HOME: Coord = { lat: 35.2, lng: 129.1 };
const at = (e: number, n: number) => offsetCoord(offsetCoord(HOME, e, 90), n, 0);
const M = 111_320;

/** 종이 지도(px) 위에서 점이 놓이는 자리 */
function onPaper(p: Coord, zoom: ReturnType<typeof paperZoom>, view: Size) {
  const scaleX = M * Math.cos((zoom.center.lat * Math.PI) / 180);
  return { x: view.width / 2 + ((p.lng - zoom.center.lng) * scaleX) / zoom.mpp, y: view.height / 2 - ((p.lat - zoom.center.lat) * M) / zoom.mpp };
}

// 1 · 18 · 30곳, 가로(정사각 지도) · 세로(낮고 넓은 지도), 좁게 모임 · 넓게 퍼짐
const spread = (n: number, step: number) => Array.from({ length: n }, (_, i) => at((i % 6) * step, Math.floor(i / 6) * step * 1.7 + (i % 3) * 37));
const VIEWS: Size[] = [{ width: 586, height: 582 }, { width: 733, height: 265 }, { width: 733, height: 563 }];
const LEFT_KEYMAP: Padding = { ...PAPER_PADDING, left: 180 };
const TOP_KEYMAP: Padding = { ...PAPER_PADDING, top: 200 };
const cases = [1, 18, 30].flatMap((n) => [40, 180, 900].flatMap((step) => VIEWS.flatMap((view) => [PAPER_PADDING, LEFT_KEYMAP, TOP_KEYMAP].map((padding) => ({ points: spread(n, step), view, padding, n, step })))));

describe("paperZoom — 종이에 꽉 차게", () => {
  it("비율은 1 이상 2 미만이고, 종이의 1px은 그 단계의 값 × 비율이다", () => {
    for (const c of cases) {
      const z = paperZoom(c.points, c.view, c.padding);
      expect(z.ratio).toBeGreaterThanOrEqual(1);
      expect(z.ratio).toBeLessThan(2);
      expect(Number.isInteger(z.level) && z.level >= 1).toBe(true);
      expect(z.mpp).toBeCloseTo(0.25 * 2 ** (z.level - 1) * z.ratio, 9);
    }
  });

  it("맞출 점이 모두 여백 안에 들어간다 (필지와 필지 사이의 길이 잘리지 않게)", () => {
    for (const c of cases) {
      const z = paperZoom(c.points, c.view, c.padding);
      for (const p of c.points) {
        const { x, y } = onPaper(p, z, c.view);
        expect(x).toBeGreaterThanOrEqual(c.padding.left - 0.5);
        expect(x).toBeLessThanOrEqual(c.view.width - c.padding.right + 0.5);
        expect(y).toBeGreaterThanOrEqual(c.padding.top - 0.5);
        expect(y).toBeLessThanOrEqual(c.view.height - c.padding.bottom + 0.5);
      }
    }
  });

  it("남는 곳 없이 가로나 세로 한쪽은 여백까지 꽉 찬다 (다음 단계에 넘친다고 한 단계 멀리서 멈추지 않는다)", () => {
    for (const c of cases.filter((x) => x.n > 1 && x.step >= 180)) {
      const z = paperZoom(c.points, c.view, c.padding);
      const spots = c.points.map((p) => onPaper(p, z, c.view));
      const used = (k: "x" | "y") => Math.max(...spots.map((s) => s[k])) - Math.min(...spots.map((s) => s[k]));
      const fillX = used("x") / (c.view.width - c.padding.left - c.padding.right);
      const fillY = used("y") / (c.view.height - c.padding.top - c.padding.bottom);
      expect(Math.max(fillX, fillY)).toBeGreaterThan(0.98);
    }
  });

  it("한 곳뿐이면 지금의 400m 범위를 지킨다", () => {
    const view = VIEWS[0];
    const z = paperZoom([at(0, 0)], view, PAPER_PADDING);
    const usable = Math.min(view.width - PAPER_PADDING.left - PAPER_PADDING.right, view.height - PAPER_PADDING.top - PAPER_PADDING.bottom);
    expect(usable * z.mpp).toBeCloseTo(MIN_SPAN_M, 0);
    const p = onPaper(at(0, 0), z, view);
    expect(p.x).toBeCloseTo((PAPER_PADDING.left + view.width - PAPER_PADDING.right) / 2, 0);
    expect(p.y).toBeCloseTo((PAPER_PADDING.top + view.height - PAPER_PADDING.bottom) / 2, 0);
  });
});
