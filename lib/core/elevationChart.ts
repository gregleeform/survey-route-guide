// Design Ref: §3.3 지형 보기 (플랜 18) — 고도 그래프의 세로축 눈금과 가로축 번호. 그리기와 무관한 순수 계산.

/** 세로축이 담는 가장 좁은 폭(m). 평평한 곳의 몇 m 차이가 산처럼 보이지 않게 한다 */
const MIN_SPAN_M = 40;
const STEPS = [10, 20, 50, 100, 200, 500, 1000];
/** 가로축 번호끼리 띄우는 최소 간격(px) */
const LABEL_GAP = 18;

/** 값(하나 이상)을 모두 담는 둥근 눈금 */
export function heightScale(values: readonly number[]): { min: number; max: number; ticks: number[] } {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const span = Math.max(high - low, MIN_SPAN_M);
  const step = STEPS.find((s) => span / s <= 3) ?? STEPS[STEPS.length - 1];
  const min = Math.floor(low / step) * step;
  let max = Math.ceil(high / step) * step;
  while (max - min < MIN_SPAN_M) max += step;
  return { min, max, ticks: Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step) };
}

/** 가로축에 번호를 적을 자리(0 = 출발지). spacing은 점 사이 간격(px), focus는 고른 점: 늘 적는다 */
export function orderLabels(count: number, spacing: number, focus: number | null): Set<number> {
  const every = Math.max(1, Math.ceil(LABEL_GAP / spacing));
  const orders = new Set<number>();
  for (let i = 0; i < count; i += every) if (focus === null || Math.abs(i - focus) >= every) orders.add(i);
  if (focus !== null) orders.add(focus);
  return orders;
}
