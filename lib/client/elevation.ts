// Design Ref: §3.3 지형 보기 — 지점의 해발을 서버(/api/elevation)에서 받는다. 좌표만 보낸다.
// 높이는 있으면 보이는 정보라, 어떤 실패에도 던지지 않고 모두 null로 돌려준다(동선은 그대로).

import type { Coord } from "@/lib/core/types";

export async function requestHeights(points: readonly Coord[], fetchImpl: typeof fetch = fetch): Promise<(number | null)[]> {
  if (points.length === 0) return [];
  const none = () => points.map(() => null);
  try {
    const res = await fetchImpl("/api/elevation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ points }),
    });
    if (!res.ok) return none();
    const heights = (await res.json())?.heights;
    if (!Array.isArray(heights) || heights.length !== points.length) return none();
    return heights.map((h) => (typeof h === "number" && Number.isFinite(h) ? h : null));
  } catch {
    return none();
  }
}
