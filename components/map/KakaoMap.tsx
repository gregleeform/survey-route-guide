"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Script from "next/script";
import type { ReactNode } from "react";
import { useLabelDrag, type PlacedLabel } from "@/components/map/labelDrag";
import { anchorDot, arrowElement, CLIMB_CHIP, climbElement, ORIGIN_SIGN, orderLabel, originMarker, originSignElement, parcelPin, PARKING, parkingElement, PRINT_PARKING_PX, printParkingElement, type MarkerArt } from "@/components/map/markers";
import { dayZone, dimPolygons, type MapViews } from "@/lib/core/mapFocus";
import { labelUnder } from "@/lib/core/mapDrag";
import { labelSize, spreadLabels, type Rect } from "@/lib/core/mapLabels";
import { KEYMAP_BAND_PX, originSign, type PrintKeymap } from "@/lib/core/printKeymap";
import { PAPER_PADDING, paperZoom } from "@/lib/core/printScale";
import { DEFAULT_AREA, markerArea } from "@/lib/core/mapArea";
import { mapScale, routeArrows, type Bounds, type DaysDrawing, type DrawnLine, type MapScale } from "@/lib/core/mapDrawing";
import { laneLines, lineCrossings } from "@/lib/core/mapLanes";
import type { Coord, Parcel } from "@/lib/core/types";

// 카카오 지도 SDK의 필요한 부분만 최소로 선언 (전체 타입 패키지는 쓰지 않음)
type KakaoLatLng = unknown;
type KakaoMapInstance = {
  setBounds: (bounds: unknown, paddingTop?: number, paddingRight?: number, paddingBottom?: number, paddingLeft?: number) => void;
  relayout: () => void;
  setDraggable: (draggable: boolean) => void;
  setZoomable: (zoomable: boolean) => void;
  setCenter: (latlng: KakaoLatLng) => void;
  setLevel: (level: number) => void;
  setMapTypeId: (id: unknown) => void;
  getLevel: () => number;
  getBounds: () => { getSouthWest: () => KakaoPoint; getNorthEast: () => KakaoPoint };
  getProjection: () => {
    coordsFromContainerPoint: (point: unknown) => KakaoPoint;
    containerPointFromCoords: (position: KakaoLatLng) => { x: number; y: number };
  };
};
type KakaoPoint = { getLat: () => number; getLng: () => number };
type KakaoMarkerImage = unknown;
type KakaoMarker = {
  setMap: (map: KakaoMapInstance | null) => void;
  setImage: (image: KakaoMarkerImage) => void;
  setPosition: (position: KakaoLatLng) => void;
  setZIndex: (z: number) => void;
  setOpacity: (opacity: number) => void;
};
type KakaoOverlay = { setMap: (map: KakaoMapInstance | null) => void };
type KakaoPolyline = { setMap: (map: KakaoMapInstance | null) => void };
type KakaoClickHandler = (e: { latLng: { getLat: () => number; getLng: () => number } }) => void;
type KakaoMapsApi = {
  load: (cb: () => void) => void;
  LatLng: new (lat: number, lng: number) => KakaoLatLng;
  Map: new (el: HTMLElement, opts: { center: KakaoLatLng; level: number }) => KakaoMapInstance;
  Marker: new (opts: { position: KakaoLatLng; title?: string; image?: KakaoMarkerImage }) => KakaoMarker;
  MarkerImage: new (src: string, size: unknown, opts?: { offset?: unknown }) => KakaoMarkerImage;
  CustomOverlay: new (opts: { position: KakaoLatLng; content: HTMLElement; xAnchor: number; yAnchor: number; zIndex?: number }) => KakaoOverlay;
  MapTypeId: { ROADMAP: unknown; HYBRID: unknown };
  Size: new (w: number, h: number) => unknown;
  Point: new (x: number, y: number) => unknown;
  LatLngBounds: new () => { extend: (latlng: KakaoLatLng) => void };
  Polygon: new (opts: { path: KakaoLatLng[][]; strokeWeight: number; strokeColor?: string; strokeOpacity?: number; strokeStyle?: string; fillColor: string; fillOpacity: number; zIndex?: number }) => KakaoPolyline;
  Polyline: new (opts: {
    path: KakaoLatLng[];
    strokeWeight: number;
    strokeColor: string;
    strokeOpacity: number;
    strokeStyle: string;
    zIndex?: number;
  }) => KakaoPolyline;
  event: {
    addListener: (target: unknown, type: string, handler: KakaoClickHandler | (() => void)) => void;
    removeListener: (target: unknown, type: string, handler: KakaoClickHandler | (() => void)) => void;
  };
};
declare global {
  interface Window {
    kakao?: { maps: KakaoMapsApi };
  }
}

/** 구간 하나씩 보기에서 지도 아래의 안내 띠가 가리는 높이, 위의 보기 단추를 피해 더 두는 여백 (px) */
const STEP_BAND_PX = 150;
const STEP_TOP_PX = 40;
const bottomOf = (route: DaysDrawing | null) => (route?.fitKey.startsWith("step:") ? STEP_BAND_PX : 0);

/** 주어진 지점이 모두 보이게 지도를 맞춘다. 마커(높이 40px)가 가장자리에 걸리지 않게 여백을 둔다 (처음 화면에는 마커가 없어 여백을 두지 않는다) */
function fitTo(map: KakaoMapInstance, points: readonly Coord[], extraBottom = 0) {
  const maps = window.kakao?.maps;
  if (!maps || points.length === 0) return;
  if (points.length === 1) {
    // 마커가 하나뿐이면 너무 확대되지 않게 중심과 크기를 직접 정한다
    map.setCenter(new maps.LatLng(points[0].lat, points[0].lng));
    map.setLevel(4);
    return;
  }
  const bounds = new maps.LatLngBounds();
  points.forEach((p) => bounds.extend(new maps.LatLng(p.lat, p.lng)));
  const [top, side] = points === DEFAULT_AREA ? [0, 0] : [56, 40];
  map.setBounds(bounds, top + (extraBottom ? STEP_TOP_PX : 0), side, side + extraBottom, side);
}

/**
 * 인쇄용 지도: 칸 안의 타일 그림이 모두 받아진 채 잠깐 그대로면 준비됐다고 알린다. 타일 알림(tilesloaded)에 기대지 않는 것은,
 * 새 타일이 필요 없으면 오지 않고, 늦은 사진 타일은 다 받기 전에 시간이 지날 수 있어서다. 30초가 지나도 덜 받았으면 missing=true로 알린다.
 * 돌려주는 함수로 멈춘다.
 */
export function whenSettled(container: HTMLElement, report: (missing: boolean) => void): () => void {
  const started = Date.now();
  let since: number | null = null;
  const timer = setInterval(() => {
    const tiles = [...container.querySelectorAll("img")].filter((i) => i.src && !i.src.startsWith("data:"));
    const now = Date.now();
    since = tiles.length > 0 && tiles.every((i) => i.complete && i.naturalWidth > 0) ? (since ?? now) : null;
    const settled = since !== null && now - since >= PAPER_QUIET_MS;
    if (!settled && now - started < PAPER_WAIT_MS) return;
    clearInterval(timer);
    report(!settled);
  }, PAPER_POLL_MS);
  return () => clearInterval(timer);
}

/** 인쇄용 지도의 오른쪽 위 북쪽 표시 (종이 px). '출발지' 표시가 비켜 간다 */
const NORTH_BADGE = { width: 40, height: 48 };
/** 왼쪽 아래의 카카오 축척 · 로고(사진 지도는 출처 "국토지리정보원"까지)가 차지하는 크기 (그려진 지도 px, 함께 줄어든다). 번호 · '출발지' 표시가 덮지 않는다 */
const MAP_LOGO = { width: 130, skyWidth: 210, height: 24 };
const PX_PER_MM = 96 / 25.4;
/** 인쇄 지도의 길 선 · 방향 화살표를 확대 수준에 맞춘 크기의 몇 배로 그릴지 (DESIGN 3.3 '인쇄 지도의 표시는 작게') */
const PAPER_LINE = 0.7;
const PAPER_ARROW = 0.8;
/** 스카이뷰 인쇄에 덮는 흰 막: 우리나라를 덮는 네모와 진하기 (DESIGN 3.3) */
const PAPER_WASH_AREA: Coord[] = [{ lat: 33, lng: 124 }, { lat: 33, lng: 132 }, { lat: 39, lng: 132 }, { lat: 39, lng: 124 }];
const PAPER_WASH_OPACITY = 0.5;
/** 인쇄 지도에서 번호를 잇는 선 · 필지 위치의 점: 길과 같은 색이면 길과 헷갈려 검게 그린다 (px: 흰 테두리, 검은 선) */
const PAPER_LEADER = { casing: 3, line: 1.1, color: "#111827", dot: 0.8 };

/** 선 종류별 모양. 길찾기 구간은 흰 테두리를 두른 굵은 선(테두리를 먼저, 그 위에 색선), 추정값은 긴 점선, 확인 중은 흐린 점선, 걷는 길은 점선. 굵기는 확대 단계에 맞춘다 */
function lineStyles(kind: DrawnLine["kind"], color: string, scale: MapScale) {
  if (kind === "estimated") return [{ strokeWeight: scale.line, strokeColor: color, strokeOpacity: 0.6, strokeStyle: "shortdash", zIndex: 2 }];
  if (kind === "pending") return [{ strokeWeight: scale.line, strokeColor: color, strokeOpacity: 0.55, strokeStyle: "dot", zIndex: 2 }];
  if (kind === "walk") return [{ strokeWeight: scale.walk, strokeColor: color, strokeOpacity: 0.95, strokeStyle: "shortdot", zIndex: 3 }];
  return [
    { strokeWeight: scale.casing, strokeColor: "#ffffff", strokeOpacity: 0.95, strokeStyle: "solid", zIndex: 1 },
    { strokeWeight: scale.line, strokeColor: color, strokeOpacity: 0.95, strokeStyle: "solid", zIndex: 2 },
  ];
}

/**
 * 엇갈리는 곳에서 위로 가는 선의 토막: 그림자 두 겹(옅고 넓게, 진하고 좁게) → 흰 테두리 → 색선. 카카오 선에는 그림자 옵션이 없어 반투명한 선으로 그린다.
 * 토막의 색선은 덮는 것이라 비치지 않게 진하기가 1이다(화면 확인이 이 값으로 구간의 선과 가른다)
 */
const SHADOW_COLOR = "#0b1b3a";
const crossingStyles = (color: string, scale: MapScale, shadowScale: number) => [
  { part: "shadow", strokeWeight: scale.casing + 5 * shadowScale, strokeColor: SHADOW_COLOR, strokeOpacity: 0.14 },
  { part: "shadow", strokeWeight: scale.casing + 2 * shadowScale, strokeColor: SHADOW_COLOR, strokeOpacity: 0.32 },
  { part: "casing", strokeWeight: scale.casing, strokeColor: "#ffffff", strokeOpacity: 1 },
  { part: "line", strokeWeight: scale.line, strokeColor: color, strokeOpacity: 1 },
] as const;
/** 선의 층: 날(색)마다 한 층을 통째로 쓴다. 엇갈리는 토막은 그 층의 선들 위, 번호를 잇는 선은 모든 층의 위 */
const DAY_LAYER = 1000;
const CROSSING_LAYER = 10;
const LEADER_LAYER = 100_000;

/** 따로 칩으로 그릴 오르막: 자차의 것은 P가 보이면 P의 글에 적는다 */
const chipsOf = (route: DaysDrawing | null, parking: boolean) => (route?.climbs ?? []).filter((c) => !(c.atParking && parking));
/** 인쇄용 지도: 타일이 다 받아진 채 이만큼 그대로면 준비됨, 덜 받아도 이만큼 뒤에는 알리고 끝냄, 살피는 간격 (ms) */
const PAPER_QUIET_MS = 900;
const PAPER_WAIT_MS = 30_000;
const PAPER_POLL_MS = 150;
/** 날짜 구역 면의 진하기(아주 연하게), 구간 보기에서 지금 구간이 아닌 번호의 진하기 */
const ZONE_OPACITY = 0.07;
const FADED_LABEL = 0.4;

/** 흐리게 덮는 흰 면의 진하기: 도로 이름은 읽힐 만큼 */
const DIM_OPACITY = 0.58;

/** 작은 창을 라벨의 아래 · 위 가운데 자리가 넓은 쪽에 놓고, 실제 크기를 재서 지도 상자를 벗어나지 않게 당긴다. 상자보다 크면 안에서 스크롤한다 */
function placeMenu(el: HTMLElement | null, box: HTMLElement | null, at: { x: number; y: number }) {
  if (!el || !box) return;
  const [edge, gap] = [6, 20];
  el.style.maxHeight = `${box.clientHeight - edge * 2}px`;
  const { offsetWidth: width, offsetHeight: height } = el;
  const top = at.y < box.clientHeight / 2 ? at.y + gap : at.y - gap - height;
  el.style.left = `${Math.max(edge, Math.min(at.x - width / 2, box.clientWidth - width - edge))}px`;
  el.style.top = `${Math.max(edge, Math.min(top, box.clientHeight - height - edge))}px`;
}

/** 카카오 지도의 확대 단계 1은 화면 1px이 약 0.25m이고, 한 단계 멀어질 때마다 두 배가 된다 */
const metersPerPixel = (level: number) => 0.25 * 2 ** (level - 1);

/** 지금 지도의 확대 수준과 보이는 범위 */
type View = { mpp: number; bounds: Bounds };

// Design Ref: §7.3 지도 — 위치를 찾은 필지를 마커로 표시한다. 마커를 누르면 선택·해제, 찍기 모드에서는 지도 클릭 위치를 알려 준다.
// 동선 결과가 있으면 번호 마커 · 경로선 · 방향 화살표(lib/core/mapDrawing의 계산)를 그린다. 크기는 확대 단계에 맞춘다.
export default function KakaoMap({
  parcels,
  origin,
  route,
  showArrows,
  selectedIds,
  onToggle,
  picking,
  onPick,
  onSwap,
  renderMenu,
  focusId = null,
  onFocus,
  views,
  toggles,
  paper,
}: {
  parcels: Parcel[];
  /** 출발지 위치 (정해졌을 때만 검은 네모 마커로 표시) */
  origin: Coord | null;
  /** 동선 결과 (있으면 번호 마커와 경로선을 그린다) */
  route: DaysDrawing | null;
  /** 경로선 위에 가는 방향 화살표를 그릴지 */
  showArrows: boolean;
  selectedIds: string[];
  /** 마커를 눌렀을 때 (동선에 넣을 필지 선택·해제) */
  onToggle: (id: string) => void;
  /** true이면 지도를 클릭한 위치를 onPick으로 알려 준다 ("확인 필요" 필지의 위치 직접 찍기) */
  picking: boolean;
  onPick: (coord: Coord) => void;
  /** 번호 라벨을 끌어 다른 라벨에 놓았을 때 (두 필지의 순서를 맞바꾼다) */
  onSwap: (a: string, b: string) => void;
  /** 번호를 짧게 눌렀을 때 그 옆에 띄울 작은 창 */
  renderMenu: (id: string, close: () => void) => ReactNode;
  /** 고도 그래프와 함께 진하게 그릴 번호 (필지 id) */
  focusId?: string | null;
  /** 번호를 누르면 그 필지 id, 작은 창을 닫거나 지도의 빈 곳을 누르면 null */
  onFocus?: (id: string | null) => void;
  /** 지도 보기(흐리게 등)의 켜고 끈 상태 */
  views: MapViews;
  /** 지도 왼쪽 위에 띄울 지도 보기 단추 (결과가 있을 때) */
  toggles: ReactNode;
  /** 인쇄용 지도: 단추 · 손짓 없이 그리기만 하고, 지도를 다 받으면 확대 수준과 보이는 범위를 알린다.
   * keymap을 주면(플랜 20) 필지에 맞추고, 작은 지도 자리를 비우며, 첫 구간(firstLeg: 1번 → 출발지)이 나가는 곳에 '출발지' 표시를 붙인다.
   * sky면 사진 지도에 흰 막을 고르게 덮는다(플랜 24). cell은 지도 칸의 크기(mm): 바뀌면 다시 맞추고, 그때 onStale로 지난 준비를 물린다 */
  paper?: {
    onReady: (metersPerPixel: number, bounds: Bounds, missing: boolean) => void;
    onStale: () => void;
    cell: { width: number; height: number };
    labelScale: number;
    keymap: PrintKeymap | null;
    firstLeg: readonly Coord[];
    sky: boolean;
  };
}) {
  const jsKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KakaoMapInstance | null>(null);
  const markersRef = useRef<Map<string, KakaoMarker>>(new Map());
  const originMarkerRef = useRef<KakaoMarker | null>(null);
  const linesRef = useRef<KakaoPolyline[]>([]);
  const arrowsRef = useRef<KakaoOverlay[]>([]);
  /** 지도 위의 지도/스카이뷰 단추: 번호 라벨이 이 밑에 들어가지 않게 한다 */
  const mapTypeRef = useRef<HTMLDivElement>(null);
  /** 지도 보기 단추: 번호 라벨이 이 밑에 들어가지 않게 한다 */
  const togglesRef = useRef<HTMLDivElement>(null);
  /** 라벨과 실제 위치를 잇는 선 · 점 */
  const leadersRef = useRef<{ setMap: (map: KakaoMapInstance | null) => void }[]>([]);
  const imagesRef = useRef<Map<string, KakaoMarkerImage>>(new Map());
  /** 지금 지도에 놓인 번호 라벨의 자리 (끌어 교환의 판정에 쓴다) */
  const placedRef = useRef<PlacedLabel[]>([]);
  const dragLayerRef = useRef<HTMLDivElement>(null);
  /** 집었거나 뒤집히는 중이라 숨겨 둘 라벨 */
  const hiddenRef = useRef<Set<string>>(new Set());
  const routeRef = useRef(route);
  const [sdkLoaded, setSdkLoaded] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [view, setView] = useState<View | null>(null);
  /** 작은 창: 누른 번호와 그 자리(지도 상자 안의 px), 연 때의 번호 배치 · 보던 범위 (지도를 움직이거나 번호가 바뀌면 닫힌다) */
  const [menu, setMenu] = useState<{ id: string; shape: string; view: View | null; at: { x: number; y: number } } | null>(null);
  const [error, setError] = useState("");
  const [skyview, setSkyview] = useState(false);
  const isPaper = !!paper;
  /** 사진 지도(스카이뷰)인지: 화면은 지도 위 단추로, 인쇄는 미리보기에서 고른다(서로 잇지 않는다) */
  const sky = paper ? paper.sky : skyview;
  /** 인쇄용 지도를 지도 칸의 몇 배 크기로 그려 줄였는지 (화면 지도는 늘 1). 표시는 이만큼 크게 그려야 종이에서 정한 크기로 보인다 */
  const [ratio, setRatio] = useState(1);
  const ratioRef = useRef(1);
  /** 종이(화면 지도면 화면)의 1px이 몇 m인지: 크기 · 간격은 이 값으로 정한다 */
  const paperMpp = (view?.mpp ?? metersPerPixel(10)) * ratio;
  const base = mapScale(paperMpp);
  const scale = useMemo(
    () => (isPaper ? { ...base, line: base.line * PAPER_LINE * ratio, casing: base.casing * PAPER_LINE * ratio, walk: base.walk * PAPER_LINE * ratio, arrow: base.arrow * PAPER_ARROW * ratio } : base),
    [isPaper, base, ratio],
  );

  // 겹친 경로 풀기(플랜 26): 오가는 길은 나란히, 엇갈리는 곳은 위아래로. 간격이 화면에서 늘 같게 확대 단계마다 다시 계산한다.
  // 인쇄 지도는 선 굵기처럼 비킴 · 토막 · 그림자도 70%
  const laneMpp = isPaper ? paperMpp * PAPER_LINE : paperMpp;
  const lines = useMemo(() => (route ? laneLines(route.lines, laneMpp) : []), [route, laneMpp]);
  const crossings = useMemo(() => lineCrossings(lines, laneMpp), [lines, laneMpp]);
  const shadowScale = isPaper ? PAPER_LINE * ratio : 1;

  // 작은 창은 연 때의 번호 배치(어느 필지가 몇 번으로 보이는지) · 보던 범위가 그대로일 때만 보인다. 다른 필지의 순서나 날짜 표시가 바뀌어도
  // 라벨 자리가 달라질 수 있어 닫는다. 한 번 어긋나면 잊어, 나중에 같은 모양이 되어도 다시 뜨지 않는다
  const labelShape = useMemo(() => (route ? [...Object.entries(route.labels).map(([id, l]) => `${id}=${l.text}`), ...route.hiddenIds].sort().join() : ""), [route]);
  const menuShown = !!menu && menu.view === view && !picking && menu.shape === labelShape;
  if (menu && !menuShown) setMenu(null);

  // 일반 지도 ↔ 스카이뷰(위성 사진 + 지명) 전환
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map) return;
    map.setMapTypeId(sky ? kakao.maps.MapTypeId.HYBRID : kakao.maps.MapTypeId.ROADMAP);
  }, [mapReady, sky]);

  // 최신 값을 이벤트 처리 함수에서 쓰기 위한 보관함
  const onPickRef = useRef(onPick);
  const onToggleRef = useRef(onToggle);
  const onFocusRef = useRef(onFocus);
  useEffect(() => {
    onFocusRef.current = onFocus;
    onPickRef.current = onPick;
    onToggleRef.current = onToggle;
    routeRef.current = route;
  }, [onPick, onToggle, onFocus, route]);

  // 번호 라벨 끌어 교환하기 (결과가 있고 위치를 찍는 중이 아닐 때)
  useLabelDrag({
    boxRef: ref,
    layerRef: dragLayerRef,
    labelsRef: placedRef,
    enabled: mapReady && !!route && !picking && !paper,
    onDragState: (id, hide) => {
      const map = mapRef.current;
      if (!map) return;
      map.setDraggable(!id);
      const next = new Set(hide);
      new Set([...hiddenRef.current, ...next]).forEach((p) => markersRef.current.get(p)?.setMap(next.has(p) || routeRef.current?.hiddenIds.includes(p) ? null : map));
      hiddenRef.current = next;
    },
    onSwap,
    onTap: (label) => {
      if (label) onFocus?.(label.id);
      setMenu(label ? { id: label.id, shape: labelShape, view, at: label.center } : null);
    },
  });

  // 지도 만들기. 움직임이 멈출 때마다 확대 수준과 보이는 범위를 기억한다
  useEffect(() => {
    if (!sdkLoaded || !ref.current || !window.kakao) return;
    window.kakao.maps.load(() => {
      const { kakao } = window;
      if (!kakao || !ref.current || mapRef.current) return;
      const map = new kakao.maps.Map(ref.current, {
        center: new kakao.maps.LatLng((DEFAULT_AREA[0].lat + DEFAULT_AREA[1].lat) / 2, (DEFAULT_AREA[0].lng + DEFAULT_AREA[1].lng) / 2),
        level: 10,
      });
      mapRef.current = map;
      const remember = () => {
        const bounds = map.getBounds();
        const [sw, ne] = [bounds.getSouthWest(), bounds.getNorthEast()];
        setView({ mpp: metersPerPixel(map.getLevel()), bounds: { south: sw.getLat(), west: sw.getLng(), north: ne.getLat(), east: ne.getLng() } });
      };
      kakao.maps.event.addListener(map, "idle", remember);
      // 빈 곳을 누르면 진하게 그린 번호를 푼다. 마커를 눌러도 지도 클릭이 오므로 번호 위인지 가려 본다 (끌어서 옮길 때는 오지 않는다)
      kakao.maps.event.addListener(map, "click", (e: { latLng: KakaoPoint }) => {
        const at = map.getProjection().containerPointFromCoords(e.latLng);
        if (!labelUnder(at, placedRef.current, true)) onFocusRef.current?.(null);
      });
      fitTo(map, DEFAULT_AREA);
      remember();
      setMapReady(true);
    });
  }, [sdkLoaded]);

  /** 마커 그림은 같은 것을 한 번만 만든다 */
  function markerImage(key: string, make: () => MarkerArt): KakaoMarkerImage {
    const maps = window.kakao!.maps;
    let image = imagesRef.current.get(key);
    if (!image) {
      const art = make();
      image = new maps.MarkerImage(art.src, new maps.Size(art.width, art.height), { offset: new maps.Point(art.anchorX, art.anchorY) });
      imagesRef.current.set(key, image);
    }
    return image;
  }

  // 인쇄용 지도의 준비 알림: 아래의 '맞추기'가 맞춤이 바뀔 때마다 다시 잰다
  const onPaperReady = paper?.onReady;
  const onPaperStale = paper?.onStale;
  const cellWidth = paper?.cell.width;
  const cellHeight = paper?.cell.height;
  const keymap = paper?.keymap ?? null;
  const paperFitRef = useRef("");
  const stopSettleRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stopSettleRef.current?.();
      paperFitRef.current = "";
    },
    [],
  );

  // 필지·출발지가 바뀔 때마다 마커를 다시 만들고, 모든 마커가 한눈에 보이게 지도를 맞춘다 (그림은 아래에서 입힌다)
  const [markerVersion, setMarkerVersion] = useState(0);
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map) return;

    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = new Map();
    originMarkerRef.current?.setMap(null);
    originMarkerRef.current = null;

    const located = parcels.filter((p) => p.coord);

    if (origin) {
      const marker = new kakao.maps.Marker({ position: new kakao.maps.LatLng(origin.lat, origin.lng), title: "출발지" });
      marker.setMap(map);
      originMarkerRef.current = marker;
    }
    for (const p of located) {
      const marker = new kakao.maps.Marker({ position: new kakao.maps.LatLng(p.coord!.lat, p.coord!.lng), title: p.address });
      marker.setMap(map);
      // 결과의 번호 라벨은 눌러도 선택을 바꾸지 않는다 (끌어 교환하다가 결과가 사라지지 않게)
      kakao.maps.event.addListener(marker, "click", () => !routeRef.current?.labels[p.id] && onToggleRef.current(p.id));
      markersRef.current.set(p.id, marker);
    }
    setMarkerVersion((v) => v + 1);
    if (!isPaper) fitTo(map, markerArea(origin, located.map((p) => p.coord!))); // 인쇄 지도는 아래의 '맞추기'가 정한다
  }, [mapReady, parcels, origin, isPaper]);

  // 경로선: 동선이나 확대 단계가 바뀌면 다시 그린다
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map) return;
    linesRef.current.forEach((l) => l.setMap(null));
    linesRef.current = [];
    const draw = (points: readonly Coord[], style: Omit<ConstructorParameters<typeof kakao.maps.Polyline>[0], "path">) => {
      const line = new kakao.maps.Polyline({ path: points.map((p) => new kakao.maps.LatLng(p.lat, p.lng)), ...style });
      line.setMap(map);
      linesRef.current.push(line);
    };
    // 색(날짜)이 같은 선끼리는 테두리를 모두 아래에 둔다. 뒤에 오는 날(고른 날)은 테두리까지 통째로 위에 온다
    const colors = [...new Set(lines.map((l) => l.color))];
    lines.forEach((seg) => {
      for (const style of lineStyles(seg.kind, seg.color, scale)) {
        // 구간 하나씩 보기: 지난 구간은 회색으로, 남은 구간은 그날 색 그대로 흐리게. 지금 구간은 맨 위
        const faded = seg.fade === "done" ? { strokeColor: style.strokeColor === "#ffffff" ? "#ffffff" : "#6b7280", strokeOpacity: 0.45 } : seg.fade === "next" ? { strokeOpacity: 0.28 } : {};
        draw(seg.points, { ...style, ...faded, zIndex: (seg.fade ? 0 : 20) + colors.indexOf(seg.color) * DAY_LAYER + style.zIndex + 1 });
      }
    });
    // 엇갈리는 곳: 위로 가는 선의 토막을 그림자와 함께 덧그린다. 한 자리에서 셋이 만나면 나중 것이 위에 온다
    crossings.forEach((c, k) => {
      crossingStyles(c.over.color, scale, shadowScale).forEach(({ part, ...style }, layer) => {
        draw(c.pieces[part], { ...style, strokeStyle: "solid", zIndex: 20 + colors.indexOf(c.over.color) * DAY_LAYER + CROSSING_LAYER + k * 4 + layer });
      });
    });
  }, [mapReady, lines, crossings, scale, shadowScale]);

  // 흐리게: 우리나라를 덮는 흰 면에서 경로 주변과 필지 · 출발지 둘레만 뚫는다. 확대 단계나 동선이 바뀔 때만 다시 만든다.
  // 스카이뷰(지형을 보려고 켠다)와 위치를 찍는 동안에는 걷는다
  const dimOn = views.dim && !!route && !sky && !picking;
  const mpp = view ? view.mpp * ratio : undefined;
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map || !dimOn || !route || !mpp) return;
    const shown = parcels.flatMap((p) => (p.coord && route.labels[p.id] ? [p.coord] : []));
    const polygons = dimPolygons(route.lines.map((l) => l.points), [...shown, ...(origin ? [origin] : [])], mpp).map((rings) => {
      const polygon = new kakao.maps.Polygon({ path: rings.map((ring) => ring.map((c) => new kakao.maps.LatLng(c.lat, c.lng))), strokeWeight: 0, fillColor: "#ffffff", fillOpacity: DIM_OPACITY, zIndex: 0 });
      polygon.setMap(map);
      return polygon;
    });
    return () => polygons.forEach((p) => p.setMap(null));
  }, [mapReady, dimOn, route, parcels, origin, mpp]);

  // 스카이뷰 인쇄: 지도 전체에 흰 막을 고르게 덮어 잉크를 아끼고 경로가 보이게 한다 (선 · 번호는 막 위에)
  const washOn = isPaper && sky;
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map || !washOn) return;
    const wash = new kakao.maps.Polygon({ path: [PAPER_WASH_AREA.map((c) => new kakao.maps.LatLng(c.lat, c.lng))], strokeWeight: 0, fillColor: "#ffffff", fillOpacity: PAPER_WASH_OPACITY, zIndex: 0 });
    wash.setMap(map);
    return () => wash.setMap(null);
  }, [mapReady, washOn]);

  // 날짜 구역: 날마다 그날 필지를 감싸는 아주 연한 면과 얇은 점선
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map || !views.zones || !route || !mpp) return;
    const polygons = route.zones.filter((z) => z.points.length > 0).map((zone) => {
      const path = [dayZone(zone.points, mpp).map((c) => new kakao.maps.LatLng(c.lat, c.lng))];
      const polygon = new kakao.maps.Polygon({ path, strokeWeight: 1, strokeColor: zone.color, strokeOpacity: 0.7, strokeStyle: "shortdash", fillColor: zone.color, fillOpacity: ZONE_OPACITY, zIndex: 1 });
      polygon.setMap(map);
      return polygon;
    });
    return () => polygons.forEach((p) => p.setMap(null));
  }, [mapReady, views.zones, route, mpp]);

  // 차 세우는 곳: 도로 끝에 'P'와 걷는 거리
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map || !views.parking || !route) return;
    const overlays = route.parking.map((spot) => {
      // 인쇄는 작은 P만 둔다(걷는 거리는 순서표에). P의 가운데가 도로 끝에 온다
      const content = isPaper ? printParkingElement(ratio) : parkingElement(spot.meters, spot.rise);
      const overlay = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(spot.coord.lat, spot.coord.lng), content, xAnchor: 0.5, yAnchor: isPaper ? 0.5 : PARKING.box / 2 / (PARKING.box + PARKING.gap + PARKING.tag), zIndex: 3 });
      overlay.setMap(map);
      return overlay;
    });
    return () => overlays.forEach((o) => o.setMap(null));
  }, [mapReady, views.parking, route, isPaper, ratio]);

  // 걸어서 오르는 구간의 높이 칩
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map || !route) return;
    const overlays = chipsOf(route, views.parking).map((chip) => {
      const overlay = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(chip.point.lat, chip.point.lng), content: climbElement(chip.rise, chip.color), xAnchor: 0.5, yAnchor: 0.5, zIndex: 4 });
      overlay.setMap(map);
      return overlay;
    });
    return () => overlays.forEach((o) => o.setMap(null));
  }, [mapReady, route, views.parking]);

  // 방향 화살표: 화면 안의 것만, 확대 단계에 맞춘 크기로
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map) return;
    arrowsRef.current.forEach((a) => a.setMap(null));
    arrowsRef.current = [];
    if (!route || !showArrows || !view) return;
    for (const arrow of routeArrows(lines.filter((l) => !l.fade), view.mpp * ratio, view.bounds, crossings)) {
      const overlay = new kakao.maps.CustomOverlay({
        position: new kakao.maps.LatLng(arrow.point.lat, arrow.point.lng),
        content: arrowElement(scale.arrow, arrow.angle, arrow.color, arrow.climb),
        xAnchor: 0.5,
        yAnchor: 0.5,
        zIndex: 1,
      });
      overlay.setMap(map);
      arrowsRef.current.push(overlay);
    }
  }, [mapReady, route, lines, crossings, showArrows, view, scale.arrow, ratio]);

  // 지도를 맞춘다: 동선의 범위가 바뀔 때만 (고른 날만 바꿀 때는 보던 위치를 지킨다)
  const fittedRef = useRef("");
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !kakao || !map) return;
    // 인쇄 지도: 종이에 꽉 차게(플랜 24). 지도를 칸의 ratio배로 키워 한 단계 가까이 그린 뒤 CSS로 줄인다.
    // 작은 지도가 있으면 필지에 맞추고 작은 지도 자리를 비운다
    if (isPaper) {
      const el = ref.current!;
      const host = el.parentElement!;
      const points = keymap ? keymap.fit : (route?.points ?? []);
      if (points.length === 0) return;
      const size = { width: host.clientWidth, height: host.clientHeight };
      const zoom = paperZoom(points, size, keymap?.padding ?? PAPER_PADDING);
      // 맞춤이 그대로면 타일도 준비 알림도 그대로 둔다
      const shape = [size.width, size.height, zoom.level, zoom.ratio, zoom.center.lat, zoom.center.lng].join();
      if (shape === paperFitRef.current) return;
      paperFitRef.current = shape;
      map.setDraggable(false);
      map.setZoomable(false);
      el.style.width = `${size.width * zoom.ratio}px`;
      el.style.height = `${size.height * zoom.ratio}px`;
      el.style.transformOrigin = "0 0";
      el.style.transform = `scale(${1 / zoom.ratio})`;
      ratioRef.current = zoom.ratio;
      setRatio(zoom.ratio);
      map.relayout();
      map.setLevel(zoom.level);
      map.setCenter(new kakao.maps.LatLng(zoom.center.lat, zoom.center.lng));
      // 지난 축척 · 범위로 인쇄되지 않게 물리고, 타일을 다 받은 뒤 새 값을 알린다
      onPaperStale?.();
      stopSettleRef.current?.();
      stopSettleRef.current = whenSettled(el, (missing) => {
        const bounds = map.getBounds();
        const [sw, ne] = [bounds.getSouthWest(), bounds.getNorthEast()];
        onPaperReady?.(metersPerPixel(map.getLevel()) * zoom.ratio, { south: sw.getLat(), west: sw.getLng(), north: ne.getLat(), east: ne.getLng() }, missing);
      });
      return;
    }
    // 날을 모두 꺼서 선이 없어도 남은 지점(출발지)에는 맞춘다
    if (!route || route.points.length === 0) {
      fittedRef.current = "";
      return;
    }
    if (fittedRef.current === route.fitKey) return;
    fittedRef.current = route.fitKey;
    fitTo(map, route.points, bottomOf(route));
  }, [mapReady, route, keymap, isPaper, cellWidth, cellHeight, onPaperReady, onPaperStale]);

  // 마커 그림과 자리: 동선에 들어 있으면 방문 순번 라벨(나눴으면 일차-순번), 아니면 선택 여부에 따른 핀. 꺼 둔 날의 필지는 숨긴다.
  // 라벨이 겹치면 라벨만 빈 자리로 옮기고 실제 위치의 점까지 선을 늘인다. 지도를 맞춘 뒤의 범위로 정해야 하므로 위의 '맞추기'보다 뒤에 둔다
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    if (!mapReady || !map || !kakao) return;
    // 자리 계산은 모두 종이(화면 지도면 화면)의 px로 하고, 지도에 놓고 그릴 때만 ratio를 곱한다
    const r = ratioRef.current;
    const size = mapScale(metersPerPixel(map.getLevel()) * r).marker * (paper?.labelScale ?? 1);
    const drawn = size * r;
    const latLng = (c: Coord) => new kakao.maps.LatLng(c.lat, c.lng);
    const selected = new Set(selectedIds);
    const hidden = new Set(route?.hiddenIds);
    leadersRef.current.forEach((l) => l.setMap(null));
    leadersRef.current = [];
    originMarkerRef.current?.setImage(markerImage(`origin@${drawn}`, () => originMarker(drawn)));
    originMarkerRef.current?.setZIndex(20);

    const items = parcels.flatMap((p) => (p.coord && route?.labels[p.id] ? [{ id: p.id, point: p.coord, text: route.labels[p.id].text, elevation: route.labels[p.id].elevation }] : []));
    // 라벨 자리는 지도의 화면 좌표(px)로 정한다. 카카오 지도는 위경도에 대해 조금 기울어 있어 위경도로 어림하면 가장자리가 어긋난다
    const projection = map.getProjection();
    const box = { width: ref.current!.clientWidth / r, height: ref.current!.clientHeight / r };
    const screen = (c: Coord) => {
      const at = projection.containerPointFromCoords(latLng(c));
      return { x: at.x / r, y: at.y / r };
    };
    const mapAt = (x: number, y: number) => projection.coordsFromContainerPoint(new kakao.maps.Point(x * r, y * r));
    const boxes = items.map((item) => ({ id: item.id, ...screen(item.point), ...labelSize(item.text, size, item.elevation) }));
    const fixed = [];
    if (origin) {
      const { x, y } = screen(origin);
      const half = (28 * size) / 2;
      fixed.push({ left: x - half, top: y - half, right: x + half, bottom: y + half });
    }
    for (const button of [mapTypeRef.current, togglesRef.current]) {
      if (button && !isPaper) fixed.push({ left: button.offsetLeft, top: button.offsetTop, right: button.offsetLeft + button.offsetWidth, bottom: button.offsetTop + button.offsetHeight });
    }
    // 차 세우는 곳 표시도 라벨이 덮지 않게 비워 둔다
    for (const spot of views.parking ? (route?.parking ?? []) : []) {
      const { x, y } = screen(spot.coord);
      if (isPaper) {
        const half = PRINT_PARKING_PX / 2;
        fixed.push({ left: x - half, top: y - half, right: x + half, bottom: y + half });
        continue;
      }
      const [half, tag] = [PARKING.box / 2, spot.rise === undefined ? PARKING.tagWidth : PARKING.riseWidth];
      fixed.push({ left: x - half, top: y - half, right: x + half, bottom: y + half }, { left: x - tag / 2, top: y + half, right: x + tag / 2, bottom: y + half + PARKING.gap + PARKING.tag });
    }
    // 오르막 칩도 라벨이 덮지 않게 비워 둔다
    for (const chip of chipsOf(route, views.parking)) {
      const { x, y } = screen(chip.point);
      fixed.push({ left: x - CLIMB_CHIP.width / 2, top: y - CLIMB_CHIP.height / 2, right: x + CLIMB_CHIP.width / 2, bottom: y + CLIMB_CHIP.height / 2 });
    }
    // 인쇄의 작은 지도는 라벨이 덮지 않는다. 첫 구간이 지도를 나가는 곳에 '출발지' 표시를 붙이고 라벨이 피하게 한다
    const blocked: Rect[] = [];
    if (isPaper) {
      // 카카오 로고 · 사진 출처 자리 (지도 안에 있어 함께 줄어든다)
      blocked.push({ left: 0, top: box.height - MAP_LOGO.height / r, right: (sky ? MAP_LOGO.skyWidth : MAP_LOGO.width) / r, bottom: box.height });
    }
    if (keymap) {
      const { left, top, width, height } = keymap.box;
      const band = KEYMAP_BAND_PX + 1; // 둘레의 검은 테와 흰 띠
      blocked.push({ left: left * PX_PER_MM - band, top: top * PX_PER_MM - band, right: (left + width) * PX_PER_MM + band, bottom: (top + height) * PX_PER_MM + band });
      const north: Rect = { left: box.width - NORTH_BADGE.width, top: 0, right: box.width, bottom: NORTH_BADGE.height };
      const sign = originSign((paper?.firstLeg ?? []).map(screen), box, ORIGIN_SIGN, [...blocked, north]);
      if (sign) {
        const at = mapAt(sign.x, sign.y);
        const overlay = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(at.getLat(), at.getLng()), content: originSignElement(sign.angle, r), xAnchor: 0.5, yAnchor: 0.5, zIndex: 110 });
        overlay.setMap(map);
        leadersRef.current.push(overlay);
        fixed.push({ left: sign.x - ORIGIN_SIGN.width / 2, top: sign.y - ORIGIN_SIGN.height / 2, right: sign.x + ORIGIN_SIGN.width / 2, bottom: sign.y + ORIGIN_SIGN.height / 2 });
      }
    }
    const centers = spreadLabels(boxes, { fixed, blocked, view: { left: 0, top: 0, right: box.width, bottom: box.height } });
    const placed = new Map(
      items.map((item) => {
        const { x, y } = centers.get(item.id)!;
        const at = mapAt(x, y);
        return [item.id, { point: item.point, at: { lat: at.getLat(), lng: at.getLng() } }] as const;
      }),
    );
    placedRef.current = boxes.map((b) => ({
      id: b.id,
      point: { x: b.x, y: b.y },
      center: centers.get(b.id)!,
      width: b.width,
      height: b.height,
      text: route!.labels[b.id].text,
      color: route!.labels[b.id].color,
      elevation: route!.labels[b.id].elevation,
      scale: size,
    }));
    const coords = new Map(parcels.flatMap((p) => (p.coord ? [[p.id, p.coord] as const] : [])));
    const addresses = new Map(parcels.map((p) => [p.id, p.address]));

    markersRef.current.forEach((marker, id) => {
      const label = route?.labels[id];
      const spot = placed.get(id);
      marker.setPosition(latLng(spot?.at ?? coords.get(id)!));
      marker.setImage(
        label
          ? markerImage(`${label.text}:${label.color}:${label.elevation}:${id === focusId}@${drawn}`, () => orderLabel(label.text, label.color, drawn, label.elevation, id === focusId))
          : selected.has(id)
            ? markerImage(`on@${drawn}`, () => parcelPin("#16a34a", true, drawn))
            : markerImage(`off@${drawn}`, () => parcelPin("#2563eb", false, drawn)),
      );
      marker.setZIndex(label ? (id === focusId ? 30 : label.faded ? 6 : 10) : 0);
      marker.setOpacity(label?.faded ? FADED_LABEL : 1);
      marker.setMap(hidden.has(id) || hiddenRef.current.has(id) ? null : map);
      if (!label || !spot) return;
      const path = [latLng(spot.point), latLng(spot.at)];
      const [casing, core, dotColor, dotSize] = isPaper
        ? [PAPER_LEADER.casing * r, PAPER_LEADER.line * r, PAPER_LEADER.color, drawn * PAPER_LEADER.dot]
        : [4, 2, label.color, drawn];
      for (const [strokeWeight, strokeColor, zIndex] of [[casing, "#ffffff", LEADER_LAYER], [core, isPaper ? dotColor : label.color, LEADER_LAYER + 1]] as const) {
        const line = new kakao.maps.Polyline({ path, strokeWeight, strokeColor, strokeOpacity: label.faded ? FADED_LABEL : 1, strokeStyle: "solid", zIndex });
        line.setMap(map);
        leadersRef.current.push(line);
      }
      const dot = new kakao.maps.Marker({ position: latLng(spot.point), title: addresses.get(id), image: markerImage(`dot:${dotColor}@${dotSize}`, () => anchorDot(dotColor, dotSize)) });
      dot.setZIndex(5);
      dot.setMap(map);
      leadersRef.current.push(dot);
    });
  }, [mapReady, markerVersion, selectedIds, route, parcels, origin, view, views.parking, paper?.labelScale, paper?.firstLeg, keymap, focusId, isPaper, ratio, sky]); // 확대 단계뿐 아니라 끌어서 보이는 범위가 바뀌어도 라벨 자리를 다시 정한다

  // 지도 상자 크기는 창 크기로만 바뀐다. 바뀌면 지도에 알리고 경로(없으면 모든 마커)가 다시 다 보이게 맞춘다
  const shownRef = useRef<readonly Coord[]>([]);
  const bottomRef = useRef(0);
  useEffect(() => {
    bottomRef.current = bottomOf(route);
    const markers = markerArea(origin, parcels.flatMap((p) => (p.coord ? [p.coord] : [])));
    shownRef.current = route?.points.length ? route.points : markers.length ? markers : DEFAULT_AREA;
  }, [route, parcels, origin]);
  useEffect(() => {
    const el = ref.current;
    if (!mapReady || !el || isPaper) return;
    let last = `${el.clientWidth}×${el.clientHeight}`;
    const observer = new ResizeObserver(() => {
      const map = mapRef.current;
      if (!map || el.clientWidth === 0 || el.clientHeight === 0) return; // 인쇄할 때는 지도를 숨긴다
      const size = `${el.clientWidth}×${el.clientHeight}`;
      if (size === last) return;
      last = size;
      map.relayout();
      fitTo(map, shownRef.current, bottomRef.current);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [mapReady, isPaper]);

  // 찍기 모드: 지도를 클릭한 위치를 알려 준다
  useEffect(() => {
    const kakao = window.kakao;
    const map = mapRef.current;
    const el = ref.current;
    if (!mapReady || !picking || !kakao || !map || !el) return;

    const handler: KakaoClickHandler = (e) => onPickRef.current({ lat: e.latLng.getLat(), lng: e.latLng.getLng() });
    kakao.maps.event.addListener(map, "click", handler);
    el.style.cursor = "crosshair";
    return () => {
      kakao.maps.event.removeListener(map, "click", handler);
      el.style.cursor = "";
    };
  }, [mapReady, picking]);

  if (!jsKey) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-zinc-500">
        지도 표시용 키(NEXT_PUBLIC_KAKAO_JS_KEY)가 아직 설정되지 않았어요.
        <br />
        .env에 키를 넣고 개발 서버를 다시 시작해 주세요.
      </div>
    );
  }

  return (
    <>
      <Script
        src={`https://dapi.kakao.com/v2/maps/sdk.js?appkey=${jsKey}&autoload=false`}
        strategy="afterInteractive"
        // 인쇄 미리보기처럼 지도를 하나 더 만들 때도 불린다 (onLoad는 처음 한 번뿐)
        onReady={() => setSdkLoaded(true)}
        onError={() => setError("지도를 불러오지 못했어요. 인터넷 연결과 카카오 사이트 주소 설정을 확인해 주세요.")}
      />
      {error ? (
        <div data-testid="map-error" role="alert" className="flex h-full items-center justify-center p-6 text-sm text-red-700">{error}</div>
      ) : (
        <div className={`relative h-full w-full ${paper ? "overflow-hidden" : ""}`}>
          <div ref={ref} data-testid={paper ? "print-map" : "map-box"} className="h-full w-full select-none [-webkit-touch-callout:none]" aria-label="지도" />
          <div ref={dragLayerRef} data-testid="drag-layer" aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />
          {menu && menuShown && (
            <div className="no-print absolute z-30 flex overflow-y-auto" ref={(el) => placeMenu(el, ref.current, menu.at)}>
              {renderMenu(menu.id, () => {
                setMenu(null);
                onFocus?.(null);
              })}
            </div>
          )}
          {route && (
            <div ref={togglesRef} data-testid="view-toggles" className="no-print absolute left-3 top-3 z-10 md:max-w-[calc(100%-160px)]">
              {toggles}
            </div>
          )}
          <div ref={mapTypeRef} data-testid={paper ? undefined : "map-type"} className={`${paper ? "hidden " : "flex "}absolute right-3 top-3 z-10 overflow-hidden rounded-lg border border-line-strong bg-white text-xs shadow`}>
            {([false, true] as const).map((isSky) => (
              <button
                key={String(isSky)}
                type="button"
                onClick={() => setSkyview(isSky)}
                aria-pressed={skyview === isSky}
                className={`min-h-(--tap-map) px-3 ${skyview === isSky ? "bg-ink text-white" : "text-gray-700"}`}
              >
                {isSky ? "스카이뷰" : "지도"}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
