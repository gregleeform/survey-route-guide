// Design Ref: §7.3 지도 크기 규칙 — 마커에 맞춰 지도에 보일 범위 (순수 계산)

import type { Coord } from "./types";

/** 필지 · 출발지가 없을 때 보여 줄 범위: 부산 전체(남서쪽 끝, 북동쪽 끝). 특정한 곳을 가리키지 않게 넓게 비춘다 */
export const DEFAULT_AREA: readonly Coord[] = [
  { lat: 34.99, lng: 128.79 },
  { lat: 35.39, lng: 129.31 },
];

/**
 * 마커에 맞출 점들. 필지가 없고 출발지만 있으면(최근 출발지를 미리 넣은 첫 화면) 그곳을 가까이 비추지 않고
 * 부산 전체를 보이며, 출발지가 밖이면 거기까지 넓힌다. 아무것도 없으면 빈 목록(지금 보던 그대로).
 */
export function markerArea(origin: Coord | null, parcels: readonly Coord[]): readonly Coord[] {
  if (parcels.length > 0) return origin ? [origin, ...parcels] : parcels;
  if (!origin) return [];
  const [southWest, northEast] = DEFAULT_AREA;
  const inside = origin.lat >= southWest.lat && origin.lat <= northEast.lat && origin.lng >= southWest.lng && origin.lng <= northEast.lng;
  return inside ? DEFAULT_AREA : [...DEFAULT_AREA, origin];
}
