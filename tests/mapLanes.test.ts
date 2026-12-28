// 플랜 26: 겹친 경로 풀기 — 오가는 길은 나란히, 엇갈리는 곳은 위아래로 (지도 SDK와 무관한 순수 계산)

import { describe, expect, it } from "vitest";
import { DAY_COLORS, daysDrawing, mapScale, routeArrows, type MapLine } from "@/lib/core/mapDrawing";
import { laneLines, lineCrossings } from "@/lib/core/mapLanes";
import { planRoute, repricePlan, type LegActual, type RoutePlan } from "@/lib/core/route";
import type { Coord, Parcel, RouteSettings, TravelMode } from "@/lib/core/types";

const O = { lat: 35.18, lng: 129.07 };
const M = 111_320;
const MX = M * Math.cos((O.lat * Math.PI) / 180);
/** 화면 자리(px, 오른쪽 · 아래가 +) ↔ 위경도. 1px = mpp m */
const at = (x: number, y: number, mpp = 1): Coord => ({ lat: O.lat - (y * mpp) / M, lng: O.lng + (x * mpp) / MX });
const px = (c: Coord, mpp = 1) => ({ x: ((c.lng - O.lng) * MX) / mpp, y: (-(c.lat - O.lat) * M) / mpp });
const path = (points: [number, number][], mpp = 1) => points.map(([x, y]) => at(x, y, mpp));
const road = (points: [number, number][], over: Partial<MapLine> = {}, mpp = 1): MapLine => ({ kind: "road", onRoad: true, color: "#000", points: path(points, mpp), ...over });
/** 선 위의 x 자리에서의 y (왼쪽 · 오른쪽으로 뻗은 선에서만) */
function yAt(line: MapLine, x: number, mpp = 1): number {
  const p = line.points.map((c) => px(c, mpp));
  for (let i = 1; i < p.length; i++) {
    const [a, b] = [p[i - 1], p[i]];
    if (a.x !== b.x && Math.min(a.x, b.x) <= x && x <= Math.max(a.x, b.x)) return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  throw new Error(`x=${x}를 지나지 않음`);
}
const far = (a: Coord, b: Coord, mpp = 1) => Math.hypot(px(a, mpp).x - px(b, mpp).x, px(a, mpp).y - px(b, mpp).y);

describe("laneLines — 오가는 길을 나란히", () => {
  it("같은 길을 오가면 10px 떨어진 두 줄이 되고, 각자 가는 방향의 오른쪽에 있다", () => {
    const [go, back] = laneLines([road([[0, 0], [200, 0]]), road([[200, 0], [0, 0]])], 1);
    expect(yAt(go, 100)).toBeCloseTo(5, 1); // 동쪽으로 가면 오른쪽은 남쪽(아래)
    expect(yAt(back, 100)).toBeCloseTo(-5, 1);
  });

  it("확대 단계가 달라도 화면에서 같은 간격이다", () => {
    for (const mpp of [0.25, 2, 32]) {
      const [go, back] = laneLines([road([[0, 0], [200, 0]], {}, mpp), road([[200, 0], [0, 0]], {}, mpp)], mpp);
      expect(yAt(go, 100, mpp) - yAt(back, 100, mpp)).toBeCloseTo(10, 1);
    }
  });

  it("구간의 처음과 끝은 원래 자리다: 되돌아 나오는 필지에서 두 선이 이어진다", () => {
    const [go, back] = laneLines([road([[0, 0], [90, 40], [200, 0]]), road([[200, 0], [90, 40], [0, 0]])], 1);
    expect(go.points[0]).toEqual(at(0, 0));
    expect(go.points.at(-1)).toEqual(at(200, 0));
    expect(back.points[0]).toEqual(go.points.at(-1));
  });

  it("도로 좌표가 없는 선은 비키지 않는다 (대중교통 · 도보의 직선, 추정값 · 확인 중 · 걷는 선)", () => {
    const lines: MapLine[] = (["road", "estimated", "pending", "walk"] as const).map((kind) => ({ kind, color: "#000", points: path([[0, 0], [200, 0]]) }));
    expect(laneLines(lines, 1)).toEqual(lines);
  });

  it("직각 · 되돌아 꺾는 모퉁이에서 선이 튀어 나가지 않는다", () => {
    for (const shape of [[[0, 0], [100, 0], [100, 100]], [[0, 0], [100, 0], [100, -100]], [[0, 0], [100, 0], [0, 8]], [[0, 0], [100, 0], [0, 0]]] as [number, number][][]) {
      const [line] = laneLines([road(shape)], 1);
      for (const c of line.points) {
        const nearest = Math.min(...shape.slice(1).map((b, i) => {
          const [a, p] = [shape[i], px(c)];
          const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
          const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy)));
          return Math.hypot(p.x - a[0] - t * dx, p.y - a[1] - t * dy);
        }));
        expect(nearest).toBeLessThan(8);
      }
    }
  });

  /** 선이 제 선을 가로지르는 횟수 */
  const selfCrossings = (line: MapLine) => {
    const p = line.points.map((c) => px(c));
    const side = (a: typeof p[0], b: typeof p[0], c: typeof p[0]) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    let count = 0;
    for (let i = 1; i < p.length; i++) for (let j = i + 2; j < p.length; j++) if (side(p[i - 1], p[i], p[j - 1]) * side(p[i - 1], p[i], p[j]) < 0 && side(p[j - 1], p[j], p[i - 1]) * side(p[j - 1], p[j], p[i]) < 0) count++;
    return count;
  };

  it("오른쪽으로 꺾는 모퉁이의 안쪽에 매듭이 생기지 않는다", () => {
    const turns: [number, number][][] = [
      [[0, 0], [100, 0], [100, 100]], // 직각
      [[0, 0], [100, 0], [30, 70]], // 좁게 꺾어 되돌아옴
      [[0, 0], [100, 0], [100, 12], [0, 12]], // 바로 옆길로 유턴
      [[0, 0], [100, 0], [100, 60], [40, 60], [40, 140]], // 꺾임이 이어짐 (오른쪽 · 오른쪽 · 왼쪽)
    ];
    expect(turns.map((shape) => selfCrossings(laneLines([road(shape)], 1)[0]))).toEqual([0, 0, 0, 0]);
    // 직각의 안쪽 모서리는 두 비킨 선이 만나는 자리다
    const [corner] = laneLines([road(turns[0])], 1);
    expect(corner.points.map((c) => px(c)).some((p) => Math.hypot(p.x - 95, p.y - 5) < 0.1)).toBe(true);
  });

  it("나들목처럼 실제로 도는 큰 고리는 자르지 않는다", () => {
    const [line] = laneLines([road([[0, 0], [100, 0], [100, 50], [50, 50], [50, -100]])], 1);
    expect(selfCrossings(line)).toBe(1);
  });

  it("화면에서 한 점으로 줄어드는 구간 · 같은 점뿐인 구간 · 점 둘뿐인 짧은 구간에서 멈추지 않는다", () => {
    const dot = road([[0, 0], [0.2, 0.1], [0.1, 0.3]]);
    const same = road([[5, 5], [5, 5]]);
    const short = road([[0, 0], [6, 0]]);
    const [a, b, c] = laneLines([dot, same, short], 1);
    for (const line of [a, b, c]) line.points.forEach((p) => expect(Number.isFinite(p.lat) && Number.isFinite(p.lng)).toBe(true));
    expect(b.points).toEqual(same.points);
    expect([c.points[0], c.points.at(-1)]).toEqual([short.points[0], short.points.at(-1)]);
  });

  it("색 · 종류와 선의 차례는 그대로다", () => {
    const lines = [road([[0, 0], [200, 0]], { color: "#111" }), road([[200, 0], [0, 0]], { color: "#222", fade: "next" })];
    expect(laneLines(lines, 1).map(({ kind, color, fade }) => ({ kind, color, fade }))).toEqual(lines.map(({ kind, color, fade }) => ({ kind, color, fade })));
  });
});

describe("lineCrossings — 엇갈리는 곳", () => {
  const eastward = road([[0, 0], [200, 0]]);
  const southward = road([[100, -100], [100, 100]]);

  it("엇갈리면 뒤에 그리는 선(나중에 가는 구간)이 위다", () => {
    const [c, ...more] = lineCrossings([eastward, southward], 1);
    expect(more).toEqual([]);
    expect(c.over).toBe(southward);
    expect(c.under).toBe(eastward);
    expect(far(c.at, at(100, 0))).toBeLessThan(0.1);
    expect(lineCrossings([southward, eastward], 1)[0].over).toBe(eastward);
  });

  it("토막은 색선 > 흰 테두리 > 그림자 차례로 길다: 둥근 끝(테두리 굵기의 반)까지 색선이 덮어, 위로 가는 선이 끊겨 보이지 않는다", () => {
    const [{ pieces }] = lineCrossings([eastward, southward], 1);
    const reach = (piece: Coord[]) => far(piece[0], piece.at(-1)!) / 2;
    expect([reach(pieces.shadow), reach(pieces.casing), reach(pieces.line)].map(Math.round)).toEqual([10, 13, 20]);
    for (const mpp of [0.25, 4, 16, 64]) {
      const { casing } = mapScale(mpp);
      expect(reach(pieces.line)).toBeGreaterThanOrEqual(reach(pieces.casing) + casing / 2);
      expect(reach(pieces.shadow) + (casing + 5) / 2).toBeLessThanOrEqual(reach(pieces.casing) + casing / 2);
    }
  });

  it("대중교통 · 도보의 직선끼리도 엇갈림이다", () => {
    const straight = [eastward, southward].map((l) => ({ ...l, onRoad: undefined }));
    expect(lineCrossings(straight, 1)).toHaveLength(1);
  });

  it("추정값 · 확인 중 · 걷는 점선이 끼면 만들지 않는다", () => {
    for (const kind of ["estimated", "pending", "walk"] as const) {
      expect(lineCrossings([eastward, { ...southward, kind }], 1)).toEqual([]);
      expect(lineCrossings([{ ...eastward, kind }, southward], 1)).toEqual([]);
    }
  });

  it("나란한 선 · 비스듬히 스치는 선 · 스스로 엇갈리는 선에서는 만들지 않는다", () => {
    expect(lineCrossings(laneLines([eastward, road([[200, 0], [0, 0]])], 1), 1)).toEqual([]);
    expect(lineCrossings([eastward, road([[0, -20], [200, 20]])], 1)).toEqual([]);
    expect(lineCrossings([road([[0, 0], [100, 0], [100, 50], [50, 50], [50, -50]])], 1)).toEqual([]);
  });

  it("두 선이 함께 쓰는 끝점 둘레에서는 만들지 않는다: 이어지는 필지, 첫 구간과 돌아오는 구간의 출발지", () => {
    const go = road([[0, 0], [150, 0]]);
    const next = road([[150, 0], [140, -10], [140, 80]]); // 필지에서 나오며 들어온 길을 바로 가로지른다
    expect(lineCrossings([go, next], 1)).toEqual([]);
    const home = road([[10, 200], [10, -8], [0, 0]]); // 출발지 바로 옆에서 첫 구간을 가로지른다
    expect(lineCrossings([go, road([[150, 0], [150, 200], [10, 200]]), home], 1).filter((c) => c.under === go)).toEqual([]);
  });

  it("함께 쓰는 끝점에서 멀리 떨어진 엇갈림은 만든다", () => {
    const next = road([[200, 0], [200, -60], [100, -60], [100, 60]]);
    expect(lineCrossings([eastward, next], 1)).toHaveLength(1);
  });

  it("구간 하나씩 보기(흐린 선이 있음)에서는 만들지 않는다", () => {
    expect(lineCrossings([{ ...eastward, fade: "next" }, southward], 1)).toEqual([]);
  });

  it("한 자리에서 셋이 엇갈리면 맨 나중 선이 맨 위다", () => {
    const diagonal = road([[40, -60], [160, 60]]);
    const found = lineCrossings([eastward, southward, diagonal], 1);
    expect(found.at(-1)!.over).toBe(diagonal);
    expect(found.findLastIndex((c) => c.over === southward)).toBeLessThan(found.findIndex((c) => c.over === diagonal));
  });
});

describe("routeArrows — 엇갈리는 곳의 화살표", () => {
  it("아래 선의 화살표만 빠지고 위 선의 화살표는 그대로다", () => {
    const under = road([[0, 0], [400, 0]]); // 화살표: 45 · 135 · 225 · 315px
    const over = road([[135, -135], [135, 135]]); // 화살표: 45 · 135 · 225px → 135가 엇갈리는 자리
    const count = (color: string, list: { color: string }[]) => list.filter((a) => a.color === color).length;
    const named = [{ ...under, color: "#u" }, { ...over, color: "#o" }];
    const before = routeArrows(named, 1);
    const after = routeArrows(named, 1, undefined, lineCrossings(named, 1));
    expect([count("#u", before), count("#o", before)]).toEqual([4, 3]);
    expect([count("#u", after), count("#o", after)]).toEqual([3, 3]);
    after.filter((a) => a.color === "#u").forEach((a) => expect(far(a.point, at(135, 0))).toBeGreaterThan(18));
  });

  it("하나뿐인 화살표가 걸리면 빼지 않고 가까운 빈 자리로 옮긴다", () => {
    const under = road([[0, 0], [80, 0]], { color: "#u" }); // 화살표 하나: 40px
    const lines = [under, road([[40, -100], [40, 100]], { color: "#o" })];
    const [arrow, ...more] = routeArrows(lines, 1, undefined, lineCrossings(lines, 1)).filter((a) => a.color === "#u");
    expect(more).toEqual([]);
    const moved = far(arrow.point, at(40, 0));
    expect(moved).toBeGreaterThanOrEqual(18);
    expect(moved).toBeLessThan(26);
    expect(arrow.angle).toBeCloseTo(0, 0);
  });

  it("온통 엇갈려 빈 자리가 없어도 화살표 하나는 남는다", () => {
    const under = road([[0, 0], [60, 0]], { color: "#u" });
    const lines = [under, ...[24, 41].map((x) => road([[x, -100], [x, 100]], { color: "#o" }))];
    expect(routeArrows(lines, 1, undefined, lineCrossings(lines, 1)).filter((a) => a.color === "#u")).toHaveLength(1);
  });
});

describe("daysDrawing과 함께", () => {
  const parcel = (n: number, x: number, y: number): Parcel => ({ id: `p-${n}`, address: `주소${n}`, rowNumbers: [n], coord: at(x, y), needsCheck: false });
  const settings = (mode: TravelMode): RouteSettings => ({ origin: { address: "출발", coord: O }, date: "2026-12-28", departTime: "09:00", endMode: "return", mode, inspectMinutes: 10 });
  const parcels = [parcel(1, 300, 0), parcel(2, 300, 300)];

  it("길 좌표를 받은 구간에만 onRoad가 붙는다", () => {
    const s = settings("car");
    const plan = planRoute(s, parcels);
    const actual = plan.legs.map((_, i): LegActual => (i === 0 ? { ok: true, minutes: 5, km: 1, path: [at(0, 0), at(150, 20), at(300, 0)] } : i === 1 ? { ok: true, minutes: 5, km: 1 } : { ok: false }));
    const lines = daysDrawing(s, [repricePlan(s, plan, actual)], parcels, { color: "#000", topDay: 0, hiddenDays: [] }).lines;
    expect(lines.filter((l) => l.kind !== "walk").map((l) => [l.kind, !!l.onRoad])).toEqual([["road", true], ["road", false], ["estimated", false]]);
  });

  it("다른 날끼리 엇갈리면 고른 날이 위다. 두 날이 만나는 출발지에는 만들지 않는다", () => {
    const s = settings("walk");
    const many = [parcel(1, 300, -100), parcel(2, 300, 100), parcel(3, 500, 0), parcel(4, 480, 60)];
    const found = (plan: RoutePlan) => repricePlan(s, plan, plan.legs.map((): LegActual => ({ ok: true, minutes: 5, km: 1 })));
    // 2일차의 첫 구간(출발지 → 500, 0)이 1일차의 두 필지 사이를 가로지른다
    const days = [many.slice(0, 2), many.slice(2)].map((day) => found(planRoute(s, day)));
    for (const topDay of [0, 1]) {
      const { lines } = daysDrawing(s, days, many, { color: "#000", topDay, hiddenDays: [] });
      const between = lineCrossings(lines, 1).filter((c) => c.over.color !== c.under.color);
      expect(between.length).toBeGreaterThan(0);
      between.forEach((c) => expect(c.over.color).toBe(DAY_COLORS[topDay]));
      lineCrossings(lines, 1).forEach((c) => expect(far(c.at, O)).toBeGreaterThan(20));
    }
  });
});
