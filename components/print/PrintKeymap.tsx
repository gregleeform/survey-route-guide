"use client";

// Design Ref: §8.8 인쇄 지도 — 큰 지도의 왼쪽 위에 놓는 작은 지도(위치도, 플랜 20 · 24): 전체 경로선 · 출발지 · 큰 지도 범위 네모와 그 이름표.
// 바탕은 흰 막으로 흐리게 해서 길과 네모가 먼저 보이게 한다. 큰 지도가 준비된 뒤에(카카오 SDK를 받은 뒤) 만든다.

import { useEffect, useRef } from "react";
import { whenSettled } from "@/components/map/KakaoMap";
import { originMarker } from "@/components/map/markers";
import type { Bounds, DaysDrawing } from "@/lib/core/mapDrawing";
import type { Rect } from "@/lib/core/mapLabels";
import { KEYMAP_BAND_PX, tagSpot, type PrintKeymap as Keymap, type TagSide } from "@/lib/core/printKeymap";
import type { Coord } from "@/lib/core/types";

const ORIGIN_SCALE = 0.5;
/** 경로 · 네모가 가장자리에 붙지 않게 두는 여백 (px). 아래는 카카오 로고가 출발지를 덮지 않게 더 둔다 */
const PADDING = 8;
const LOGO_PADDING = 20;
/** 바탕 지도에 덮는 흰 막의 진하기 */
const WASH_OPACITY = 0.62;
const WASH_AREA: Coord[] = [{ lat: 33, lng: 124 }, { lat: 33, lng: 132 }, { lat: 39, lng: 132 }, { lat: 39, lng: 124 }];
/** 큰 지도 범위 네모의 색 (globals.css의 --day-2). 흑백으로 뽑아도 "큰 지도" 이름표로 안다 */
const FRAME_COLOR = "#c2410c";
/** 카카오 로고가 왼쪽 아래에서 차지하는 자리 (px) */
const LOGO = { width: 40, height: 18 };

/** 작은 지도 위의 이름표. 크기를 재고 자리를 정한다 */
function makeTag(host: HTMLElement, text: string, background: string): HTMLElement {
  const tag = document.createElement("span");
  tag.dataset.testid = "keymap-tag";
  tag.textContent = text;
  tag.style.cssText = `position:absolute;z-index:200;left:0;top:0;box-sizing:border-box;padding:1px 3px;border-radius:3px;background:${background};color:#fff;font:700 8px/11px sans-serif;white-space:nowrap`;
  host.appendChild(tag);
  return tag;
}

export default function PrintKeymap({ keymap, drawing, origin, view, onReady }: { keymap: Keymap; drawing: DaysDrawing; origin: Coord; view: Bounds; onReady: (missing: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const kakao = window.kakao;
    const host = ref.current;
    if (!kakao || !host) return;
    const el = host.appendChild(document.createElement("div"));
    el.style.cssText = "width:100%;height:100%";
    const latLng = (c: Coord) => new kakao.maps.LatLng(c.lat, c.lng);
    const map = new kakao.maps.Map(el, { center: latLng(origin), level: 8 });
    map.setDraggable(false);
    map.setZoomable(false);

    // 아래부터: 흰 막 → 길의 흰 테두리 → 길 → 큰 지도 네모
    new kakao.maps.Polygon({ path: [WASH_AREA.map(latLng)], strokeWeight: 0, fillColor: "#ffffff", fillOpacity: WASH_OPACITY, zIndex: 1 }).setMap(map);
    // 걷는 선(P → 필지)도 전체 동선의 일부라 점선으로 함께 그린다
    for (const [weight, color, zIndex] of [[5, "#ffffff", 2], [2.5, null, 3]] as const) {
      for (const line of drawing.lines) {
        new kakao.maps.Polyline({ path: line.points.map(latLng), strokeWeight: weight, strokeColor: color ?? line.color, strokeOpacity: 1, strokeStyle: line.kind === "walk" && !color ? "shortdot" : "solid", zIndex }).setMap(map);
      }
    }
    const corners = [
      { lat: view.south, lng: view.west },
      { lat: view.north, lng: view.west },
      { lat: view.north, lng: view.east },
      { lat: view.south, lng: view.east },
    ];
    new kakao.maps.Polygon({ path: [corners.map(latLng)], strokeWeight: 2, strokeColor: FRAME_COLOR, strokeOpacity: 1, strokeStyle: "solid", fillColor: FRAME_COLOR, fillOpacity: 0.08, zIndex: 4 }).setMap(map);
    const art = originMarker(ORIGIN_SCALE);
    const image = new kakao.maps.MarkerImage(art.src, new kakao.maps.Size(art.width, art.height), { offset: new kakao.maps.Point(art.anchorX, art.anchorY) });
    new kakao.maps.Marker({ position: latLng(origin), image }).setMap(map);

    const bounds = new kakao.maps.LatLngBounds();
    [...drawing.points, ...corners].forEach((c) => bounds.extend(latLng(c)));
    map.setBounds(bounds, PADDING, PADDING, LOGO_PADDING, PADDING);

    // 이름표: 네모 · 출발지 · 카카오 로고와 겹치지 않는 쪽에 둔다
    const projection = map.getProjection();
    const at = (c: Coord) => projection.containerPointFromCoords(latLng(c));
    const [sw, ne, from] = [at(corners[0]), at(corners[2]), at(origin)];
    const box = { width: el.clientWidth, height: el.clientHeight };
    const frameRect: Rect = { left: sw.x, top: ne.y, right: ne.x, bottom: sw.y };
    const originRect: Rect = { left: from.x - art.width / 2, top: from.y - art.height / 2, right: from.x + art.width / 2, bottom: from.y + art.height / 2 };
    const logoRect: Rect = { left: 0, top: box.height - LOGO.height, right: LOGO.width, bottom: box.height };
    const put = (text: string, background: string, anchor: Rect, obstacles: Rect[], sides: TagSide[]) => {
      const tag = makeTag(el, text, background);
      const spot = tagSpot(anchor, { width: tag.offsetWidth, height: tag.offsetHeight }, box, obstacles, sides);
      tag.style.left = `${spot.left}px`;
      tag.style.top = `${spot.top}px`;
      return spot;
    };
    const big = put("큰 지도", FRAME_COLOR, frameRect, [originRect, logoRect], ["below", "above", "right", "left"]);
    put("출발지", "#111827", originRect, [frameRect, logoRect, big], ["above", "below", "right", "left"]);

    const stop = whenSettled(el, onReady);
    return () => {
      stop();
      el.remove();
    };
  }, [drawing, origin, view, onReady]);

  const { box, size } = keymap;
  return (
    <div
      data-testid="print-keymap"
      className="absolute z-20 overflow-hidden rounded bg-white"
      // 검은 테 둘레에 흰 띠를 둘러 큰 지도와 나눈다
      style={{ left: `${box.left}mm`, top: `${box.top}mm`, width: `${box.width}mm`, height: `${box.height}mm`, boxShadow: `0 0 0 1px #000, 0 0 0 ${KEYMAP_BAND_PX + 1}px #fff` }}
    >
      <p className="overflow-hidden text-center font-bold" style={{ height: `${box.height - size.height}mm`, fontSize: "6.5pt", lineHeight: "3.5mm" }}>
        전체 동선
      </p>
      <div ref={ref} data-testid="print-keymap-map" style={{ width: `${size.width}mm`, height: `${size.height}mm` }} />
    </div>
  );
}
