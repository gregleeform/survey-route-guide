// Design Ref: §8.7 끌어 교환 — 번호 라벨을 마우스로 끌거나 손가락으로 꾹 눌러 집어, 다른 라벨에 놓으면 알려 준다.
// 판정과 값은 lib/core/mapDrag에 있다. 여기서는 손짓을 듣고 지도 위에 그림을 겹친다.

import { useEffect, useRef, type RefObject } from "react";
import { orderLabel, type MarkerArt } from "@/components/map/markers";
import { DRAG, dropTarget, labelUnder, type LabelHit } from "@/lib/core/mapDrag";

/** 지도에 놓인 번호 라벨: 자리와 모양 */
export type PlacedLabel = LabelHit & { text: string; color: string; scale: number; elevation?: number };

type Point = { x: number; y: number };
type Press = {
  pointer: number;
  label: PlacedLabel;
  start: Point;
  finger: boolean;
  dragging: boolean;
  hold?: ReturnType<typeof setTimeout>;
  ghost?: HTMLImageElement;
  halo?: HTMLImageElement;
  target: PlacedLabel | null;
};

/** 라벨 그림 하나를 지도 위(가운데가 at)에 겹친다 */
function sprite(layer: HTMLElement, art: MarkerArt, at: Point, style: Partial<CSSStyleDeclaration>): HTMLImageElement {
  const img = document.createElement("img");
  img.src = art.src;
  img.alt = "";
  img.draggable = false;
  Object.assign(img.style, { position: "absolute", left: "0", top: "0", width: `${art.width}px`, height: `${art.height}px`, maxWidth: "none", ...style });
  place(img, at);
  layer.appendChild(img);
  return img;
}
function place(img: HTMLImageElement, at: Point, scale = 1) {
  img.style.transform = `translate(${at.x - parseFloat(img.style.width) / 2}px, ${at.y - parseFloat(img.style.height) / 2}px) scale(${scale})`;
}
const artOf = (l: PlacedLabel) => orderLabel(l.text, l.color, l.scale, l.elevation);

export function useLabelDrag({
  boxRef,
  layerRef,
  labelsRef,
  enabled,
  onDragState,
  onSwap,
  onTap,
}: {
  /** 지도 상자: 손짓을 듣는다 */
  boxRef: RefObject<HTMLDivElement | null>;
  /** 그림을 겹치는 층 (지도 상자와 같은 크기, 손짓을 받지 않음) */
  layerRef: RefObject<HTMLDivElement | null>;
  /** 지금 지도에 놓인 라벨들 */
  labelsRef: RefObject<PlacedLabel[]>;
  enabled: boolean;
  /** 집었을 때 그 필지 id, 놓았을 때 null. 지도는 원래 라벨을 숨기고 지도 끌기를 멈춘다 */
  onDragState: (id: string | null, hide: string[]) => void;
  onSwap: (a: string, b: string) => void;
  /** 번호를 짧게 눌렀다 뗐을 때 그 라벨, 라벨이 아닌 곳을 눌렀을 때 null */
  onTap: (label: PlacedLabel | null) => void;
}) {
  const callbacks = useRef({ onDragState, onSwap, onTap });
  useEffect(() => {
    callbacks.current = { onDragState, onSwap, onTap };
  });

  useEffect(() => {
    const box = boxRef.current;
    const layer = layerRef.current;
    if (!enabled || !box || !layer) return;
    let press: Press | null = null;
    let timers: ReturnType<typeof setTimeout>[] = [];
    /** 뒤집히거나 제자리로 돌아가는 중인 라벨 묶음 */
    const moving = new Set<string[]>();
    /** 지도에 알릴 상태는 늘 지금의 손짓과 움직임에서 다시 계산한다: 앞 움직임의 뒷정리가 새 끌기를 풀지 않게.
     *  마우스는 라벨 위에서 누르면 곧바로, 손가락은 집은 뒤에 지도 끌기를 멈춘다 */
    function sync() {
      const held = press && (press.dragging || !press.finger) ? press.label.id : null;
      callbacks.current.onDragState(held, [...[...moving].flat(), ...(press?.dragging ? [press.label.id] : [])]);
    }
    /** ids를 숨긴 채 ms 동안 움직인 뒤 done */
    function animate(ids: string[], ms: number, done: () => void) {
      moving.add(ids);
      sync();
      timers.push(
        setTimeout(() => {
          done();
          moving.delete(ids);
          sync();
        }, ms),
      );
    }

    const local = (e: PointerEvent): Point => {
      const r = box.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const carried = (p: Press, at: Point): Point => ({ x: at.x, y: at.y - (p.finger ? DRAG.touchLiftPx : 0) });

    function follow(p: Press, at: Point) {
      const to = carried(p, at);
      place(p.ghost!, to, 1.2);
      const id = dropTarget(to, labelsRef.current ?? [], p.label.id);
      if (id === (p.target?.id ?? null)) return;
      p.halo?.remove();
      p.target = (labelsRef.current ?? []).find((l) => l.id === id) ?? null;
      p.halo = p.target
        ? sprite(layer!, artOf(p.target), p.target.center, { borderRadius: "999px", boxShadow: "0 0 0 3px #111827", transition: "transform .12s" })
        : undefined;
      if (p.halo) {
        void p.halo.offsetWidth; // 커지는 움직임이 보이게
        place(p.halo, p.target!.center, 1.35);
        layer!.appendChild(p.ghost!); // 집은 라벨이 맨 위
      }
    }

    function lift(p: Press, at: Point) {
      p.dragging = true;
      if (p.finger) navigator.vibrate?.(25);
      sync();
      p.ghost = sprite(layer!, artOf(p.label), p.label.center, { filter: "drop-shadow(0 5px 5px rgba(0,0,0,.35))" });
      follow(p, at);
    }

    /** 두 라벨의 숫자가 뒤집히듯 바뀐다. 끝날 때까지 지도의 두 라벨은 숨긴다 */
    function flip(a: PlacedLabel, b: PlacedLabel) {
      const sides = [
        { at: a.center, from: a, to: { ...a, text: b.text, color: b.color } },
        { at: b.center, from: b, to: { ...b, text: a.text, color: a.color } },
      ];
      const images = sides.map((side) => {
        const img = sprite(layer!, artOf(side.from), side.at, {});
        const base = img.style.transform;
        const half = { duration: DRAG.flipMs / 2, fill: "forwards" as const, easing: "ease-in-out" };
        img.animate([{ transform: `${base} scale(1,1)` }, { transform: `${base} scale(1.15,0.05)` }], half).onfinish = () => {
          img.src = artOf(side.to).src;
          img.animate([{ transform: `${base} scale(1.15,0.05)` }, { transform: `${base} scale(1,1)` }], half);
        };
        return img;
      });
      animate([a.id, b.id], DRAG.flipMs, () => images.forEach((img) => img.remove()));
    }

    function finish(cancelled: boolean) {
      const p = press;
      press = null;
      if (!p) return;
      clearTimeout(p.hold);
      if (!p.dragging) {
        sync();
        if (!cancelled) callbacks.current.onTap(p.label);
        return;
      }
      p.halo?.remove();
      if (p.target && !cancelled) {
        p.ghost!.remove();
        flip(p.label, p.target);
        callbacks.current.onSwap(p.label.id, p.target.id);
        return;
      }
      // 놓을 곳이 없으면 제자리로 돌아간다
      const ghost = p.ghost!;
      ghost.style.transition = `transform ${DRAG.returnMs}ms ease-out`;
      place(ghost, p.label.center);
      animate([p.label.id], DRAG.returnMs, () => ghost.remove());
    }

    function down(e: PointerEvent) {
      if (press) {
        finish(true); // 두 번째 손가락(확대)이 닿으면 그만둔다
        return;
      }
      if (e.button > 0) return;
      const at = local(e);
      const finger = e.pointerType !== "mouse";
      const label = labelUnder(at, labelsRef.current ?? [], finger);
      if (!label) {
        callbacks.current.onTap(null);
        return;
      }
      callbacks.current.onTap(null);
      const p: Press = { pointer: e.pointerId, label, start: at, finger, dragging: false, target: null };
      press = p;
      // 손가락은 꾹 누르기 전까지 지도를 움직일 수 있다
      if (finger) p.hold = setTimeout(() => lift(p, p.start), DRAG.holdMs);
      sync();
    }
    function move(e: PointerEvent) {
      const p = press;
      if (!p || e.pointerId !== p.pointer) return;
      const at = local(e);
      const moved = Math.hypot(at.x - p.start.x, at.y - p.start.y);
      if (p.dragging) follow(p, at);
      else if (!p.finger && moved > DRAG.startPx) lift(p, at);
      else if (p.finger && moved > DRAG.holdSlopPx) finish(true);
    }
    const up = (e: PointerEvent) => e.pointerId === press?.pointer && finish(false);
    const cancel = (e: PointerEvent) => e.pointerId === press?.pointer && finish(true);
    /** 집은 동안에는 손가락 움직임이 지도 · 페이지로 가지 않게 한다 */
    const hold = (e: TouchEvent) => {
      if (!press?.dragging) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const noMenu = (e: Event) => press && e.preventDefault();

    box.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    box.addEventListener("touchmove", hold, { capture: true, passive: false });
    box.addEventListener("contextmenu", noMenu, true);
    return () => {
      finish(true);
      timers.forEach(clearTimeout);
      timers = [];
      moving.clear();
      layer.replaceChildren();
      sync();
      box.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      box.removeEventListener("touchmove", hold, true);
      box.removeEventListener("contextmenu", noMenu, true);
    };
  }, [enabled, boxRef, layerRef, labelsRef]);
}
