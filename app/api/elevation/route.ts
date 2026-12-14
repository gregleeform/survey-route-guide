import { fetchElevations } from "@/lib/server/elevation";
import { isInKorea } from "@/lib/core/parcels";
import type { Coord } from "@/lib/core/types";

// Design Ref: §9 — POST /api/elevation: 지점의 해발 높이. 좌표만 받고, 받은 값은 저장하지 않는다.
// (접속 코드를 통과하지 않은 요청은 proxy.ts가 먼저 401로 막는다)
// 출발지 1 + 필지 30 + 차 세우는 곳 30
const MAX_POINTS = 61;

function isCoord(v: unknown): v is Coord {
  return typeof v === "object" && v !== null && typeof (v as Coord).lat === "number" && typeof (v as Coord).lng === "number" && isInKorea(v as Coord);
}

export async function POST(request: Request) {
  const body: { points?: unknown } | null = await request.json().catch(() => null);
  const points = body?.points;
  if (!Array.isArray(points) || points.length < 1 || points.length > MAX_POINTS || !points.every(isCoord)) {
    return Response.json({ error: { code: "INVALID_INPUT", message: `지점은 대한민국 안의 좌표 1~${MAX_POINTS}개로 보내 주세요.` } }, { status: 400 });
  }
  return Response.json({ heights: await fetchElevations(points as Coord[]) });
}
