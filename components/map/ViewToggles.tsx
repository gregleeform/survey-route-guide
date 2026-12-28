import type { MapViews } from "@/lib/core/mapFocus";

// Design Ref: §7.3 지도 보기 단추 — 결과가 있을 때 지도 왼쪽 위에 겹쳐 띄운다
export default function ViewToggles({
  views,
  onViews,
  split,
  car,
  stepping,
  onStepping,
}: {
  views: MapViews;
  onViews: (views: MapViews) => void;
  /** 여러 날로 나눴는지 (날짜 구역은 나눴을 때만) */
  split: boolean;
  /** 자차인지 (차 세우는 곳은 자차만) */
  car: boolean;
  /** 구간 하나씩 보는 중인지 */
  stepping: boolean;
  onStepping: (on: boolean) => void;
}) {
  const items = [
    { id: "dim", label: "흐리게", on: views.dim, toggle: () => onViews({ ...views, dim: !views.dim }) },
    ...(split ? [{ id: "zones", label: "날짜 구역", on: views.zones, toggle: () => onViews({ ...views, zones: !views.zones }) }] : []),
    ...(car ? [{ id: "parking", label: "차 세우는 곳", on: views.parking, toggle: () => onViews({ ...views, parking: !views.parking }) }] : []),
    { id: "step", label: "구간 보기", on: stepping, toggle: () => onStepping(!stepping) },
  ];
  // PC는 가로 한 줄(좁으면 줄을 바꾼다). 휴대폰 폭의 지도는 화면 절반이라, 두 줄 두 칸으로 놓아 덜 가린다
  return (
    <div className="grid grid-cols-2 items-start gap-1 md:flex md:flex-wrap">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          data-testid={`view-${item.id}`}
          aria-pressed={item.on}
          onClick={item.toggle}
          className={`min-h-(--tap-map) cursor-pointer rounded-lg border border-line px-3 text-xs font-semibold shadow ${item.on ? "bg-ink text-white" : "bg-white"}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
