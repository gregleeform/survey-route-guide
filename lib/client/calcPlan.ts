// Design Ref: §8.1 · 7.3 — 한 묶음의 필지로 한 이동 수단의 동선을 계산한다 (길찾기 호출 포함).
// Workspace에서 옮겨 왔다(플랜 23-1): 단계 알림을 가짜 fetch로 시험하려고.

import { legPoints, planRoute, repricePlan, roadEndOverrides, routePoints, type RoutePlan, type Timetable } from "@/lib/core/route";
import { heightKey } from "@/lib/core/terrain";
import type { StageId } from "@/lib/core/routeStages";
import type { Coord, Parcel, RouteSettings } from "@/lib/core/types";
import { requestHeights } from "./elevation";
import { fetchCarMatrix, MatrixRequestError } from "./matrix";
import { fetchCarLegs, LEG_FETCHERS, RouteLegsError } from "./routeLegs";

export type CalcHooks = {
  /**
   * 단계가 바뀔 때마다 알린다 ([동선 만들기]의 '만드는 중 표시'용, DESIGN 7.3).
   * 넘기면 순서 정하기 직전에 한 번 화면이 그려지게 양보한다(순서 계산은 길어도 1.5초 동안 화면을 붙잡으므로).
   * 비교 탭의 계산은 넘기지 않는다.
   */
  onStage?: (stage: StageId) => void;
  /** 높은 곳 먼저로 새로 받은 해발 (heightKey → 미터) */
  onHeights?: (entries: [string, number][]) => void;
};

/** 지금까지 바뀐 화면이 그려진 뒤까지 기다린다. 탭이 가려져 그리기가 멈춰도 80ms 뒤에는 계속 간다 */
function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") return void setTimeout(resolve, 0);
    const fallback = setTimeout(resolve, 80);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(fallback);
        resolve();
      }, 0),
    );
  });
}

export type CalcResult = { plan: RoutePlan; notice: string; roadEnds: Map<string, Coord> };

/**
 * 길찾기 값을 받지 못한 구간은 직선거리로 대신하고 "추정값"으로 표시한다. 접속 시간이 지난 오류(unauthorized)는 그대로 던진다.
 * - 자차: 서버에서 실제 길찾기 시간표를 받아 순서를 계산한다.
 * - 대중교통 · 도보: 직선거리로 순서를 정한 뒤, 확정된 구간의 실제 시간을 받아 다시 계산한다. 대중교통은 구간마다 환승 횟수를 받고, 대중교통 경로가 없는 구간은 걷는 시간으로 대신한다("도보 구간").
 */
export async function calcPlan(settings: RouteSettings, chosen: Parcel[], hooks: CalcHooks = {}): Promise<CalcResult> {
  const { onStage, onHeights } = hooks;
  /** 순서 정하기 단계를 알리고, 그 글이 화면에 그려질 때까지 기다린다 (바로 계산에 들어가면 그 동안 앞 단계 글이 그대로 떠 있다) */
  const startOrder = async () => {
    if (!onStage) return;
    onStage("order");
    await afterPaint();
  };

  let plan: RoutePlan;
  let notice = "";
  let roadEnds = new Map<string, Coord>(); // 시간표 단계에서 알아낸 도로 끝 (자차)
  if (settings.mode === "car") {
    let timetable: Timetable | undefined;
    onStage?.("times");
    try {
      timetable = await fetchCarMatrix(routePoints(settings, chosen));
    } catch (e) {
      if (e instanceof MatrixRequestError && e.unauthorized) throw e;
      notice = "길찾기 서비스에서 시간을 받지 못했어요. 잠시 뒤 다시 만들어 보세요.";
    }
    await startOrder();
    plan = planRoute(settings, chosen, timetable);
    // 순서가 정해진 뒤, 각 구간이 도로 끝에서 얼마나 떨어져 끝나는지 확인한다 (산 번지·임야 등).
    // 확인하지 못해도 시간표의 값은 그대로 쓸 수 있으므로 오류로 보지 않는다.
    if (timetable) {
      onStage?.("draw");
      try {
        roadEnds = roadEndOverrides(settings, chosen, timetable);
        const points = legPoints(settings, plan, chosen, roadEnds);
        plan = repricePlan(settings, plan, await fetchCarLegs(points));
      } catch (e) {
        if (e instanceof RouteLegsError && e.unauthorized) throw e;
      }
    }
  } else {
    // 대중교통 · 도보: 직선거리로 순서를 정한 뒤, 확정된 구간의 실제 값을 받는다 (대중교통은 환승 횟수와 도보 구간도)
    // 높은 곳 먼저는 순서를 정하기 전에 해발이 있어야 한다. 받지 못하면 planRoute가 옵션 없이 만들고 그렇게 남긴다
    let known: Map<string, number> | undefined;
    if (settings.highFirst) {
      onStage?.("heights");
      const points = routePoints(settings, chosen);
      const values = await requestHeights(points);
      const got = points.flatMap((p, i) => (values[i] === null ? [] : [[heightKey(p), values[i]] as const]));
      known = new Map(got);
      if (got.length > 0) onHeights?.(got.map(([key, value]) => [key, value]));
    }
    await startOrder();
    plan = planRoute(settings, chosen, undefined, known);
    onStage?.("draw");
    try {
      plan = repricePlan(settings, plan, await LEG_FETCHERS[settings.mode](legPoints(settings, plan, chosen)));
    } catch (e) {
      if (e instanceof RouteLegsError && e.unauthorized) throw e;
      notice = `길찾기 서비스에서 ${settings.mode === "walk" ? "걷는" : "대중교통"} 시간을 받지 못했어요. 잠시 뒤 다시 만들어 보세요.`;
    }
  }
  return { plan, notice, roadEnds };
}
