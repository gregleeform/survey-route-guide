import type { MapViews } from "@/lib/core/mapFocus";

const ITEMS: { key: keyof MapViews; label: string }[] = [{ key: "dim", label: "흐리게" }];

// Design Ref: §7.3 지도 보기 단추 — 결과가 있을 때 지도 왼쪽 위에 겹쳐 띄운다
export default function ViewToggles({ views, onChange }: { views: MapViews; onChange: (views: MapViews) => void }) {
  return (
    <div className="flex flex-col items-start gap-1">
      {ITEMS.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          data-testid={`view-${key}`}
          aria-pressed={views[key]}
          onClick={() => onChange({ ...views, [key]: !views[key] })}
          className={`min-h-9 cursor-pointer rounded-lg border border-line-strong px-3 text-[12px] font-bold shadow ${views[key] ? "bg-ink text-white" : "bg-white"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
