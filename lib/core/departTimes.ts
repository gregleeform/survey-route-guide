// Design Ref: §3.3 최근 출발 시각 — 시:분만, 마지막에 쓴 것이 맨 앞, 3개까지 (플랜 22)

import { isDepartTime } from "./settings";

export const MAX_DEPART_TIMES = 3;

/** 쓴 시각을 넣는다. 같은 시각은 하나로 합쳐 맨 앞으로 올리고, 3개를 넘으면 오래된 것부터 버린다. */
export function addDepartTime(times: readonly string[], time: string): string[] {
  if (!isDepartTime(time)) return [...times];
  return [time, ...times.filter((t) => t !== time)].slice(0, MAX_DEPART_TIMES);
}

/** 저장소에서 읽은 글자를 검사해 쓸 수 있는 시각만 돌려준다. 깨졌으면 빈 목록. */
export function parseStoredDepartTimes(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const times = data.filter((t): t is string => typeof t === "string" && isDepartTime(t));
    return [...new Set(times)].slice(0, MAX_DEPART_TIMES);
  } catch {
    return [];
  }
}
