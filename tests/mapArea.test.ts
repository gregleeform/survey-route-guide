import { describe, expect, it } from "vitest";
import { DEFAULT_AREA, markerArea } from "@/lib/core/mapArea";

// Design Ref: §7.3 지도 크기 규칙 — 필지가 없으면 특정한 곳을 가까이 비추지 않는다 (미리 넣은 출발지만 있어도, 플랜 22)
const parcel = { lat: 35.2, lng: 129.1 };
const inBusan = { lat: 35.18, lng: 129.07 };
const seoul = { lat: 37.56, lng: 126.98 };

describe("markerArea — 마커에 맞춰 보일 범위", () => {
  it("필지가 있으면 출발지와 필지에 맞춘다", () => {
    expect(markerArea(inBusan, [parcel])).toEqual([inBusan, parcel]);
    expect(markerArea(null, [parcel])).toEqual([parcel]);
  });

  it("아무것도 없으면 지금 보던 그대로 둔다", () => {
    expect(markerArea(null, [])).toEqual([]);
  });

  it("출발지만 있으면 가까이 비추지 않고 부산 전체", () => {
    expect(markerArea(inBusan, [])).toBe(DEFAULT_AREA);
  });

  it("출발지가 부산 밖이면 거기까지 보이게 넓힌다", () => {
    expect(markerArea(seoul, [])).toEqual([...DEFAULT_AREA, seoul]);
  });
});
