"use client";

// Design Ref: §8.8 인쇄 지도 — 큰 지도의 왼쪽 위에 놓는 작은 지도(위치도, 플랜 20): 전체 경로선 · 출발지 · 큰 지도 범위 네모만 그린다.
// 큰 지도가 준비된 뒤에(카카오 SDK를 받은 뒤) 만든다.

import { useEffect, useRef } from "react";
import { whenSettled } from "@/components/map/KakaoMap";
import { originMarker } from "@/components/map/markers";
import type { Bounds, DaysDrawing } from "@/lib/core/mapDrawing";
import type { PrintKeymap as Keymap } from "@/lib/core/printKeymap";
import type { Coord } from "@/lib/core/types";

const ORIGIN_SCALE = 0.5;
/** 경로 · 네모가 가장자리에 붙지 않게 두는 여백 (px). 아래는 카카오 로고가 출발지를 덮지 않게 더 둔다 */
const PADDING = 8;
const LOGO_PADDING = 20;

export default function PrintKeymap({ keymap, drawing, origin, view, onReady }: { keymap: Keymap; drawing: DaysDrawing; origin: Coord; view: Bounds; onReady: () => void }) {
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

    // 걷는 선(P → 필지)도 전체 동선의 일부라 점선으로 함께 그린다
    for (const line of drawing.lines) {
      new kakao.maps.Polyline({ path: line.points.map(latLng), strokeWeight: 2.5, strokeColor: line.color, strokeOpacity: 1, strokeStyle: line.kind === "walk" ? "shortdot" : "solid" }).setMap(map);
    }
    const corners = [
      { lat: view.south, lng: view.west },
      { lat: view.north, lng: view.west },
      { lat: view.north, lng: view.east },
      { lat: view.south, lng: view.east },
    ];
    new kakao.maps.Polygon({ path: [corners.map(latLng)], strokeWeight: 2, strokeColor: "#000000", strokeOpacity: 1, strokeStyle: "solid", fillColor: "#000000", fillOpacity: 0.06 }).setMap(map);
    const art = originMarker(ORIGIN_SCALE);
    const image = new kakao.maps.MarkerImage(art.src, new kakao.maps.Size(art.width, art.height), { offset: new kakao.maps.Point(art.anchorX, art.anchorY) });
    new kakao.maps.Marker({ position: latLng(origin), image }).setMap(map);

    const bounds = new kakao.maps.LatLngBounds();
    [...drawing.points, ...corners].forEach((c) => bounds.extend(latLng(c)));
    map.setBounds(bounds, PADDING, PADDING, LOGO_PADDING, PADDING);
    const stop = whenSettled(map, onReady);
    return () => {
      stop();
      el.remove();
    };
  }, [drawing, origin, view, onReady]);

  const { box, size, labelLines } = keymap;
  return (
    <div data-testid="print-keymap" className="absolute z-20 bg-white outline outline-1 outline-black" style={{ left: `${box.left}mm`, top: `${box.top}mm`, width: `${box.width}mm`, height: `${box.height}mm` }}>
      <p className="overflow-hidden text-center font-bold" style={{ height: `${box.height - size.height}mm`, fontSize: "6.5pt", lineHeight: "3.5mm" }}>
        {labelLines === 1 ? (
          "전체 동선 · 네모 = 큰 지도"
        ) : (
          <>
            전체 동선
            <br />
            네모 = 큰 지도
          </>
        )}
      </p>
      <div ref={ref} data-testid="print-keymap-map" style={{ width: `${size.width}mm`, height: `${size.height}mm` }} />
    </div>
  );
}
